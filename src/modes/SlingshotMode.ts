import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { getPalette, type ThemeId } from '../data/palettes';
import {
  SLINGSHOT_BLOCKS,
  type ModeId,
} from '../data/studioData';
import { soundEngine } from '../audio/soundEngine';
import {
  createLabelTexture,
  createRoundedBox,
  createTactileMaterial,
  getPlinthGridTexture,
} from '../engine/materials';
import type { SceneManager, TactileMode } from '../engine/SceneManager';

interface TargetBlock {
  mesh: THREE.Mesh;
  body: CANNON.Body;
  homePos: THREE.Vector3;
  isCore: boolean;
  eliminated: boolean;
  color: string;
}

const LAUNCH_ORIGIN = new THREE.Vector3(0, 0.52, 5.1);
const GRAVITY = -22;
const LAUNCH_POWER_SCALE = 8.4;
const MAX_PULL = 2.6;

export class SlingshotMode implements TactileMode {
  public readonly id: ModeId = 'slingshot';

  private group = new THREE.Group();
  private world!: CANNON.World;
  private physMat!: CANNON.Material;
  private plinthTopMat!: THREE.MeshStandardMaterial;
  private plinthSideMat!: THREE.MeshStandardMaterial;
  private accentLineMat!: THREE.MeshBasicMaterial;
  private dockRingMat!: THREE.MeshBasicMaterial;
  private capMat!: THREE.MeshPhysicalMaterial;
  private bandMat!: THREE.MeshStandardMaterial;
  private currentTheme: ThemeId = 'fieldwork';

  // Slingshot striker & elastic visuals
  private strikerMesh!: THREE.Mesh;
  private strikerBody: CANNON.Body | null = null;
  private leftBand!: THREE.Mesh;
  private rightBand!: THREE.Mesh;
  private trajectoryDots: THREE.Mesh[] = [];
  private leftPostPos = new THREE.Vector3(-1.05, 0.72, 5.1);
  private rightPostPos = new THREE.Vector3(1.05, 0.72, 5.1);

  // Gameplay state
  private targets: TargetBlock[] = [];
  private spentBalls: { mesh: THREE.Mesh; body: CANNON.Body }[] = [];
  private stage = 1;
  private score = 0;
  private shotsLeft = 4;
  private state: 'ready' | 'aiming' | 'flying' | 'stage_clear' | 'failed' = 'ready';
  private flightTimer = 0;
  private pullVector = new THREE.Vector3();
  private lastTickBucket = 0;
  private aimPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -LAUNCH_ORIGIN.y);
  private stageClearDelay = 0;

  public getCameraPreset(aspect: number): { pos: THREE.Vector3; lookAt: THREE.Vector3 } {
    const narrow = aspect < 0.9 ? 1.48 : aspect < 1.25 ? 1.18 : 1.0;
    return {
      pos: new THREE.Vector3(0.35, 6.2 * narrow, 12.6 * narrow),
      lookAt: new THREE.Vector3(0, 1.05, -0.5),
    };
  }

  public enter(sceneManager: SceneManager): void {
    this.group = new THREE.Group();
    this.stage = 1;
    this.score = 0;
    this.currentTheme = sceneManager.getTheme();
    sceneManager.setShadowCenterY(0.5);

    this.initPhysics();
    this.buildArena(sceneManager);
    this.buildLauncher(sceneManager);
    this.loadStage(1, sceneManager);

    sceneManager.scene.add(this.group);
    this.emitHud(sceneManager);
  }

  public exit(sceneManager: SceneManager): void {
    sceneManager.scene.remove(this.group);
    this.disposeGroup(this.group);
    this.targets = [];
    this.spentBalls = [];
    this.trajectoryDots = [];
    this.strikerBody = null;
  }

  public onThemeChange(theme: ThemeId, sceneManager: SceneManager): void {
    this.currentTheme = theme;
    const pal = getPalette(theme);
    if (this.plinthTopMat) {
      this.plinthTopMat.map = getPlinthGridTexture(theme, sceneManager.getMaxAnisotropy());
      this.plinthTopMat.needsUpdate = true;
    }
    if (this.plinthSideMat) this.plinthSideMat.color.set(pal.plinthSide);
    if (this.accentLineMat) this.accentLineMat.color.set(pal.accent);
    if (this.dockRingMat) this.dockRingMat.color.set(pal.accent);
    if (this.capMat) this.capMat.color.set(pal.accent);
    if (this.bandMat) this.bandMat.color.set(pal.accent);
    this.trajectoryDots.forEach((dot, i) => {
      (dot.material as THREE.MeshBasicMaterial).color.set(i < 11 ? pal.accent : pal.ink);
    });
  }

  private initPhysics(): void {
    this.world = new CANNON.World();
    this.world.gravity.set(0, GRAVITY, 0);
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = false;

    this.physMat = new CANNON.Material('sling');
    const contactMat = new CANNON.ContactMaterial(this.physMat, this.physMat, {
      friction: 0.45,
      restitution: 0.34,
    });
    this.world.addContactMaterial(contactMat);
    this.world.defaultContactMaterial = contactMat;

    // Ground slab sized to the arena so knocked-off blocks tumble cleanly off the edges!
    const groundBody = new CANNON.Body({ mass: 0, material: this.physMat });
    groundBody.addShape(new CANNON.Box(new CANNON.Vec3(4.6, 0.3, 7.2)));
    groundBody.position.set(0, -0.3, 0.5);
    this.world.addBody(groundBody);
  }

  private buildArena(sceneManager: SceneManager): void {
    const theme = sceneManager.getTheme();
    const pal = getPalette(theme);

    this.plinthTopMat = new THREE.MeshStandardMaterial({
      map: getPlinthGridTexture(theme, sceneManager.getMaxAnisotropy()),
      roughness: 0.78,
      metalness: 0.04,
    });
    this.plinthSideMat = new THREE.MeshStandardMaterial({
      color: pal.plinthSide,
      roughness: 0.48,
      metalness: 0.14,
    });

    const deck = new THREE.Mesh(createRoundedBox(9.2, 0.56, 14.4, 0.14, 4), this.plinthSideMat);
    deck.position.set(0, -0.29, 0.5);
    deck.receiveShadow = true;
    deck.castShadow = true;
    this.group.add(deck);

    const surface = new THREE.Mesh(new THREE.PlaneGeometry(8.9, 14.1), this.plinthTopMat);
    surface.rotation.x = -Math.PI / 2;
    surface.position.set(0, 0.004, 0.5);
    surface.receiveShadow = true;
    this.group.add(surface);

    this.accentLineMat = new THREE.MeshBasicMaterial({ color: pal.accent, transparent: true, opacity: 0.55 });
    const lineGeo = new THREE.PlaneGeometry(6.8, 0.06);
    const frontLine = new THREE.Mesh(lineGeo, this.accentLineMat);
    frontLine.rotation.x = -Math.PI / 2;
    frontLine.position.set(0, 0.008, -0.8);
    this.group.add(frontLine);

    this.dockRingMat = new THREE.MeshBasicMaterial({ color: pal.accent, side: THREE.DoubleSide, transparent: true, opacity: 0.75 });
    const dockRing = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 0.82, 40),
      this.dockRingMat,
    );
    dockRing.rotation.x = -Math.PI / 2;
    dockRing.position.set(LAUNCH_ORIGIN.x, 0.01, LAUNCH_ORIGIN.z);
    this.group.add(dockRing);
  }

  private buildLauncher(sceneManager: SceneManager): void {
    const pal = getPalette(sceneManager.getTheme());
    const postMat = createTactileMaterial({ color: pal.bezel, roughness: 0.3, metalness: 0.65 });
    this.capMat = createTactileMaterial({ color: pal.accent, roughness: 0.35, metalness: 0.15 });

    for (const pos of [this.leftPostPos, this.rightPostPos]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.85, 20), postMat);
      post.position.set(pos.x, 0.425, pos.z);
      post.castShadow = true;
      this.group.add(post);

      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 14), this.capMat);
      cap.position.set(pos.x, 0.85, pos.z);
      cap.castShadow = true;
      this.group.add(cap);
    }

    const bandGeo = new THREE.CylinderGeometry(0.045, 0.045, 1, 10);
    this.bandMat = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.4, metalness: 0.1 });
    this.leftBand = new THREE.Mesh(bandGeo, this.bandMat);
    this.rightBand = new THREE.Mesh(bandGeo, this.bandMat);
    this.leftBand.castShadow = true;
    this.rightBand.castShadow = true;
    this.group.add(this.leftBand, this.rightBand);

    const strikerMat = createTactileMaterial({
      color: pal.hardwareMetal,
      roughness: 0.16,
      metalness: 0.86,
      clearcoat: 0.25,
      bumpScale: 0.003,
    });
    this.strikerMesh = new THREE.Mesh(new THREE.SphereGeometry(0.45, 32, 24), strikerMat);
    this.strikerMesh.castShadow = true;
    this.strikerMesh.receiveShadow = true;
    this.group.add(this.strikerMesh);

    const dotGeo = new THREE.SphereGeometry(0.085, 12, 10);
    this.trajectoryDots = [];
    for (let i = 0; i < 16; i++) {
      const dotMat = new THREE.MeshBasicMaterial({
        color: i < 11 ? pal.accent : pal.ink,
        transparent: true,
        opacity: Math.max(0.18, 0.9 - i * 0.05),
      });
      const dot = new THREE.Mesh(dotGeo, dotMat);
      dot.visible = false;
      this.group.add(dot);
      this.trajectoryDots.push(dot);
    }

    this.resetStrikerToDock();
  }

  private clearStageObjects(): void {
    for (const t of this.targets) {
      this.group.remove(t.mesh);
      this.world.removeBody(t.body);
      t.mesh.geometry.dispose();
      const mats = Array.isArray(t.mesh.material) ? t.mesh.material : [t.mesh.material];
      for (const m of mats) m.dispose();
    }
    this.targets = [];

    for (const b of this.spentBalls) {
      this.group.remove(b.mesh);
      this.world.removeBody(b.body);
      b.mesh.geometry.dispose();
      (b.mesh.material as THREE.Material).dispose();
    }
    this.spentBalls = [];

    if (this.strikerBody) {
      this.world.removeBody(this.strikerBody);
      this.strikerBody = null;
    }
  }

  private loadStage(stageNum: number, sceneManager: SceneManager): void {
    this.clearStageObjects();
    this.stage = stageNum;
    this.shotsLeft = 4;
    this.state = 'ready';
    this.stageClearDelay = 0;
    this.flightTimer = 0;
    this.resetStrikerToDock();

    const pattern = (stageNum - 1) % 3;
    const zBase = -3.1;

    if (pattern === 0) {
      // Stage 1: Architectural Gate ("THE SAFE ARCH")
      this.spawnTargetBlock(-1.6, 0.55, zBase, 1.15, 1.1, 1.1, false, 0);
      this.spawnTargetBlock(1.6, 0.55, zBase, 1.15, 1.1, 1.1, false, 1);
      this.spawnTargetBlock(-1.6, 1.66, zBase, 1.15, 1.1, 1.1, false, 2);
      this.spawnTargetBlock(1.6, 1.66, zBase, 1.15, 1.1, 1.1, false, 3);
      // Top beam
      this.spawnTargetBlock(0, 2.58, zBase, 4.4, 0.72, 1.05, false, 4);
      // Central Vermilion Core target
      this.spawnTargetBlock(0, 0.58, zBase, 1.15, 1.15, 1.15, true, 5);
    } else if (pattern === 1) {
      // Stage 2: Staggered Committee Tower
      const rows = 4;
      let idx = 0;
      for (let r = 0; r < rows; r++) {
        const y = 0.5 + r * 1.02;
        if (r % 2 === 0) {
          this.spawnTargetBlock(-1.35, y, zBase, 1.2, 1.0, 1.05, false, idx++);
          this.spawnTargetBlock(0, y, zBase, 1.2, 1.0, 1.05, r === 2, idx++);
          this.spawnTargetBlock(1.35, y, zBase, 1.2, 1.0, 1.05, false, idx++);
        } else {
          this.spawnTargetBlock(-0.72, y, zBase, 1.25, 1.0, 1.05, false, idx++);
          this.spawnTargetBlock(0.72, y, zBase, 1.25, 1.0, 1.05, false, idx++);
        }
      }
      // Crown core
      this.spawnTargetBlock(0, 0.5 + rows * 1.02, zBase, 1.1, 1.0, 1.1, true, idx++);
    } else {
      // Stage 3: Twin Monolith Fortress
      let idx = 0;
      for (const side of [-2.05, 2.05]) {
        this.spawnTargetBlock(side, 0.55, zBase, 1.1, 1.1, 1.1, false, idx++);
        this.spawnTargetBlock(side, 1.66, zBase, 1.1, 1.1, 1.1, false, idx++);
        this.spawnTargetBlock(side, 2.77, zBase, 1.1, 1.1, 1.1, true, idx++);
      }
      // Center barricade + bridge
      this.spawnTargetBlock(0, 0.55, zBase + 1.05, 2.1, 1.05, 0.9, false, idx++);
      this.spawnTargetBlock(0, 1.55, zBase + 1.05, 1.15, 0.95, 0.95, false, idx++);
      this.spawnTargetBlock(0, 0.55, zBase - 0.6, 1.15, 1.1, 1.1, true, idx++);
    }

    this.emitHud(sceneManager);
  }

  private spawnTargetBlock(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    isCore: boolean,
    labelIdx: number,
  ): void {
    const pal = getPalette(this.currentTheme);
    const labelSpec = SLINGSHOT_BLOCKS[(labelIdx + this.stage * 2) % SLINGSHOT_BLOCKS.length];
    const colorSpec = pal.blockPalette[(labelIdx + this.stage) % pal.blockPalette.length];
    const bg = isCore ? pal.accent : colorSpec.bg;
    const fg = isCore ? pal.accentInk : colorSpec.fg;
    const label = isCore ? 'CORE\nTARGET' : labelSpec.label;

    const frontTex = createLabelTexture({
      title: label,
      code: isCore ? '★' : undefined,
      bg,
      fg,
      width: 384,
      height: 384,
      stripe: isCore,
    });

    const sideMat = createTactileMaterial({
      color: bg,
      roughness: isCore ? 0.28 : 0.52,
      metalness: isCore ? 0.14 : 0.04,
      clearcoat: isCore ? 0.35 : 0.1,
    });
    const faceMat = createTactileMaterial({
      color: '#FFFFFF',
      map: frontTex,
      roughness: isCore ? 0.28 : 0.48,
      clearcoat: isCore ? 0.3 : 0.1,
    });

    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat]);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const body = new CANNON.Body({
      mass: isCore ? 1.5 : 1.15,
      material: this.physMat,
      linearDamping: 0.14,
      angularDamping: 0.18,
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(w / 2, h / 2, d / 2)));
    body.position.set(x, y, z);

    body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation }) => {
      const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impact > 2.0) {
        soundEngine.clack(Math.min(1, (impact - 1.5) / 14), isCore ? 'metal' : 'ceramic');
      }
    });

    this.world.addBody(body);

    this.targets.push({
      mesh,
      body,
      homePos: new THREE.Vector3(x, y, z),
      isCore,
      eliminated: false,
      color: bg,
    });
  }

  private resetStrikerToDock(): void {
    this.strikerMesh.visible = true;
    this.strikerMesh.position.copy(LAUNCH_ORIGIN);
    this.pullVector.set(0, 0, 0);
    this.updateBands(LAUNCH_ORIGIN, true);
    this.hideTrajectory();
  }

  private updateBands(ballPos: THREE.Vector3, visible: boolean): void {
    this.leftBand.visible = visible;
    this.rightBand.visible = visible;
    if (!visible) return;

    const orientBand = (band: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) => {
      const diff = new THREE.Vector3().subVectors(to, from);
      const len = diff.length();
      band.position.copy(from).addScaledVector(diff, 0.5);
      band.scale.set(1, Math.max(0.05, len), 1);
      band.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), diff.normalize());
    };

    orientBand(this.leftBand, this.leftPostPos, ballPos);
    orientBand(this.rightBand, this.rightPostPos, ballPos);
  }

  private getLaunchVelocity(): THREE.Vector3 {
    const pullLen = this.pullVector.length();
    // Forward direction is opposite of pull vector, with crisp upward loft proportional to pull
    const vx = -this.pullVector.x * LAUNCH_POWER_SCALE;
    const vz = -this.pullVector.z * LAUNCH_POWER_SCALE;
    const vy = Math.min(11.5, 2.2 + pullLen * 3.15);
    return new THREE.Vector3(vx, vy, vz);
  }

  private updateTrajectory(): void {
    const vel = this.getLaunchVelocity();
    const start = this.strikerMesh.position;
    for (let i = 0; i < this.trajectoryDots.length; i++) {
      const t = (i + 1) * 0.055;
      const x = start.x + vel.x * t;
      const y = start.y + vel.y * t + 0.5 * GRAVITY * t * t;
      const z = start.z + vel.z * t;
      const dot = this.trajectoryDots[i];
      if (y < 0.05) {
        dot.visible = false;
      } else {
        dot.visible = true;
        dot.position.set(x, y, z);
      }
    }
  }

  private hideTrajectory(): void {
    for (const d of this.trajectoryDots) d.visible = false;
  }

  private fireStriker(sceneManager: SceneManager): void {
    const pullLen = this.pullVector.length();
    if (pullLen < 0.35) {
      this.state = 'ready';
      this.resetStrikerToDock();
      return;
    }

    const vel = this.getLaunchVelocity();
    const startPos = this.strikerMesh.position.clone();

    // Create physics body for striker
    const body = new CANNON.Body({
      mass: 6.2,
      material: this.physMat,
      linearDamping: 0.06,
      angularDamping: 0.08,
    });
    body.addShape(new CANNON.Sphere(0.45));
    body.position.set(startPos.x, startPos.y, startPos.z);
    body.velocity.set(vel.x, vel.y, vel.z);

    let firstBigHit = false;
    body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation }) => {
      const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impact > 5.5 && !firstBigHit) {
        firstBigHit = true;
        sceneManager.addShake(Math.min(0.32, impact * 0.018));
        sceneManager.triggerHitStop(0.055, 0.25);
        sceneManager.spawnBurst(
          new THREE.Vector3(body.position.x, body.position.y, body.position.z),
          getPalette(this.currentTheme).accent,
          14,
          6.0,
        );
      }
      if (impact > 2.0) {
        soundEngine.clack(Math.min(1, impact / 15), 'metal');
      }
    });

    this.world.addBody(body);
    this.strikerBody = body;

    this.shotsLeft = Math.max(0, this.shotsLeft - 1);
    this.state = 'flying';
    this.flightTimer = 0;

    this.updateBands(LAUNCH_ORIGIN, false);
    this.hideTrajectory();
    soundEngine.launch(pullLen / MAX_PULL);
    sceneManager.spawnShockRing(LAUNCH_ORIGIN, getPalette(this.currentTheme).accent, 2.0);
    this.emitHud(sceneManager);
  }

  private archiveActiveStrikerAndReload(sceneManager: SceneManager): void {
    if (this.strikerBody) {
      // Leave a static/rolling clone behind as a spent steel marble
      const cloneMat = (this.strikerMesh.material as THREE.Material).clone();
      const cloneMesh = new THREE.Mesh(new THREE.SphereGeometry(0.45, 24, 18), cloneMat);
      cloneMesh.position.copy(this.strikerMesh.position);
      cloneMesh.castShadow = true;
      this.group.add(cloneMesh);
      this.spentBalls.push({ mesh: cloneMesh, body: this.strikerBody });
      this.strikerBody = null;
    }

    const remaining = this.targets.filter((t) => !t.eliminated).length;
    if (remaining === 0) {
      this.handleStageClear(sceneManager);
      return;
    }

    if (this.shotsLeft <= 0) {
      this.state = 'failed';
      soundEngine.fail();
      this.strikerMesh.visible = false;
      this.updateBands(LAUNCH_ORIGIN, false);
      this.emitHud(sceneManager);
      return;
    }

    this.state = 'ready';
    this.resetStrikerToDock();
    soundEngine.thock(1.1);
    this.emitHud(sceneManager);
  }

  private handleStageClear(sceneManager: SceneManager): void {
    if (this.state === 'stage_clear') return;
    this.state = 'stage_clear';
    const bonus = this.shotsLeft * 150;
    this.score += bonus;
    this.stageClearDelay = 1.65;
    soundEngine.stageClear();
    sceneManager.spawnShockRing(new THREE.Vector3(0, 0.1, -3.0), getPalette(this.currentTheme).success, 5.5);
    const notes = [
      'Stage clear!',
      'Clean sweep.',
      'Nice shot—next stage.',
    ];
    sceneManager.callbacks.onToast(
      `${notes[(this.stage - 1) % notes.length]}${bonus > 0 ? ` (+${bonus} BONUS)` : ''}`,
      'accent',
    );
    this.emitHud(sceneManager);
  }

  public onAction(action: string, sceneManager: SceneManager): void {
    if (action === 'retry') {
      this.loadStage(this.stage, sceneManager);
      soundEngine.thock(1.0);
    } else if (action === 'next_shot' && this.state === 'flying') {
      this.archiveActiveStrikerAndReload(sceneManager);
    } else if (action === 'reset_all') {
      this.score = 0;
      this.loadStage(1, sceneManager);
      soundEngine.thock(1.0);
    }
  }

  public onPointerDown(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    if (this.state === 'flying' && this.flightTimer > 0.75) {
      this.archiveActiveStrikerAndReload(sceneManager);
      return;
    }
    if (this.state !== 'ready') return;

    // Allow grabbing anywhere near the striker or lower half of screen for effortless mobile play
    sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);
    const hitPt = new THREE.Vector3();
    if (sceneManager.raycaster.ray.intersectPlane(this.aimPlane, hitPt)) {
      if (hitPt.distanceTo(LAUNCH_ORIGIN) < 4.5 || ndc.y < 0.15) {
        this.state = 'aiming';
        this.lastTickBucket = 0;
        soundEngine.thock(0.95);
        sceneManager.setCursor('grabbing');
        this.updatePullFromPoint(hitPt);
      }
    }
  }

  public onPointerMove(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    if (this.state === 'ready') {
      sceneManager.setCursor(ndc.y < 0.25 ? 'grab' : 'default');
      return;
    }
    if (this.state !== 'aiming') return;

    sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);
    const hitPt = new THREE.Vector3();
    if (sceneManager.raycaster.ray.intersectPlane(this.aimPlane, hitPt)) {
      this.updatePullFromPoint(hitPt);
    }
  }

  private updatePullFromPoint(hitPt: THREE.Vector3): void {
    // Pull vector must be behind the launch line (z >= 0) so striker fires forward (-Z)
    const pull = new THREE.Vector3(hitPt.x - LAUNCH_ORIGIN.x, 0, Math.max(0.15, hitPt.z - LAUNCH_ORIGIN.z));
    if (pull.length() > MAX_PULL) {
      pull.setLength(MAX_PULL);
    }
    this.pullVector.copy(pull);

    const bucket = Math.floor((pull.length() / MAX_PULL) * 7);
    if (bucket !== this.lastTickBucket && bucket > 0) {
      this.lastTickBucket = bucket;
      soundEngine.tick(0.85 + bucket * 0.08);
    }

    const ballPos = LAUNCH_ORIGIN.clone().add(this.pullVector);
    ballPos.y = LAUNCH_ORIGIN.y - Math.min(0.12, pull.length() * 0.04);
    this.strikerMesh.position.copy(ballPos);
    this.updateBands(ballPos, true);
    this.updateTrajectory();
  }

  public onPointerUp(_e: PointerEvent, _ndc: THREE.Vector2, sceneManager: SceneManager): void {
    if (this.state !== 'aiming') return;
    sceneManager.setCursor('default');
    this.fireStriker(sceneManager);
  }

  public onKeyDown(e: KeyboardEvent, sceneManager: SceneManager): void {
    if (e.key.toLowerCase() === 'r') {
      this.loadStage(this.stage, sceneManager);
    } else if (e.code === 'Space' && this.state === 'flying') {
      e.preventDefault();
      this.archiveActiveStrikerAndReload(sceneManager);
    }
  }

  public update(dt: number, _elapsed: number, sceneManager: SceneManager): void {
    this.world.step(1 / 60, dt, 3);

    // Sync active striker
    if (this.strikerBody) {
      this.strikerMesh.position.set(
        this.strikerBody.position.x,
        this.strikerBody.position.y,
        this.strikerBody.position.z,
      );
      this.strikerMesh.quaternion.set(
        this.strikerBody.quaternion.x,
        this.strikerBody.quaternion.y,
        this.strikerBody.quaternion.z,
        this.strikerBody.quaternion.w,
      );
    }

    // Sync spent marbles
    for (const b of this.spentBalls) {
      b.mesh.position.set(b.body.position.x, b.body.position.y, b.body.position.z);
      b.mesh.quaternion.set(b.body.quaternion.x, b.body.quaternion.y, b.body.quaternion.z, b.body.quaternion.w);
    }

    // Sync targets & detect eliminations (fell off plinth or knocked decisively off its mark)
    let newlyEliminated = 0;
    for (const t of this.targets) {
      t.mesh.position.set(t.body.position.x, t.body.position.y, t.body.position.z);
      t.mesh.quaternion.set(t.body.quaternion.x, t.body.quaternion.y, t.body.quaternion.z, t.body.quaternion.w);

      if (!t.eliminated) {
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(t.mesh.quaternion);
        const displaced = t.mesh.position.distanceTo(t.homePos);
        const fellOff = t.mesh.position.y < -0.5;
        const toppled = up.y < 0.45 && displaced > 0.65;
        const blasted = displaced > 2.35;

        if (fellOff || toppled || blasted) {
          t.eliminated = true;
          newlyEliminated++;
          this.score += t.isCore ? 250 : 100;
          sceneManager.spawnBurst(
            t.mesh.position.clone().clamp(new THREE.Vector3(-5, 0.2, -7), new THREE.Vector3(5, 4, 6)),
            t.color,
            t.isCore ? 16 : 8,
            5.0,
          );
          if (t.isCore) {
            sceneManager.spawnShockRing(
              new THREE.Vector3(t.mesh.position.x, 0.08, t.mesh.position.z),
              getPalette(this.currentTheme).accent,
              2.6,
            );
          }
        }
      }
    }

    if (newlyEliminated > 0) {
      this.emitHud(sceneManager);
      const remaining = this.targets.filter((t) => !t.eliminated).length;
      if (remaining === 0 && this.state !== 'stage_clear') {
        this.handleStageClear(sceneManager);
      }
    }

    // Handle flying striker auto-reload
    if (this.state === 'flying' && this.strikerBody) {
      this.flightTimer += dt;
      const spd = this.strikerBody.velocity.length();
      const offDeck = this.strikerBody.position.y < -2.2 || this.strikerBody.position.z < -11;
      if (offDeck || (this.flightTimer > 1.3 && spd < 0.75) || this.flightTimer > 4.2) {
        this.archiveActiveStrikerAndReload(sceneManager);
      }
    }

    // Handle smooth transition to next stage
    if (this.state === 'stage_clear') {
      this.stageClearDelay -= dt;
      if (this.stageClearDelay <= 0) {
        this.loadStage(this.stage + 1, sceneManager);
      }
    }
  }

  private emitHud(sceneManager: SceneManager): void {
    const remaining = this.targets.filter((t) => !t.eliminated).length;
    sceneManager.callbacks.onHudUpdate({
      mode: 'slingshot',
      badge: `02 / SLINGSHOT — STAGE ${String(this.stage).padStart(2, '0')}`,
      hint:
        this.state === 'flying'
          ? 'CLICK OR SPACE TO LOAD NEXT BALL EARLY'
          : 'PULL BACK ON THE ORB TO AIM · KNOCK DOWN EVERY BLOCK',
      metrics: [
        { label: 'SCORE', value: String(this.score) },
        { label: 'TARGETS', value: `${this.targets.length - remaining}/${this.targets.length}`, accent: remaining === 0 },
        { label: 'BALLS', value: '●'.repeat(this.shotsLeft) + '○'.repeat(Math.max(0, 4 - this.shotsLeft)) },
      ],
      actions: [
        ...(this.state === 'flying' ? [{ id: 'next_shot', label: 'NEXT BALL' }] : []),
        { id: 'retry', label: 'RETRY STAGE' },
      ],
      overlay:
        this.state === 'failed'
          ? {
              title: 'OUT OF SHOTS',
              grade: `STG ${this.stage}`,
              subtitle: `SCORE: ${this.score}`,
              body: 'A few blocks are still standing. Give the rack another shot.',
              ctaLabel: 'RETRY STAGE',
              ctaAction: 'retry',
            }
          : null,
    });
  }

  private disposeGroup(obj: THREE.Object3D): void {
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}
