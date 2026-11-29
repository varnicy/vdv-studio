import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { getPalette, type ThemeId } from '../data/palettes';
import {
  getStackGrade,
  STACK_PERFECT_NOTES,
  type ModeId,
} from '../data/studioData';
import { soundEngine } from '../audio/soundEngine';
import {
  createRoundedBox,
  createTactileMaterial,
  getPlinthGridTexture,
} from '../engine/materials';
import type { SceneManager, TactileMode } from '../engine/SceneManager';

interface PlacedSlab {
  mesh: THREE.Mesh;
  x: number;
  z: number;
  w: number;
  d: number;
  y: number;
  squash: number;
}

interface FallingCut {
  mesh: THREE.Mesh;
  body: CANNON.Body;
  age: number;
}

const SLAB_HEIGHT = 0.52;
const INITIAL_SIZE = 3.1;
const PERFECT_EPS = 0.145;
const STORAGE_KEY = 'vdv_stack_best_v1';

export class StackMode implements TactileMode {
  public readonly id: ModeId = 'stack';

  private group = new THREE.Group();
  private world!: CANNON.World;
  private physMat!: CANNON.Material;
  private floorMat!: THREE.MeshStandardMaterial;
  private currentTheme: ThemeId = 'concrete';

  private tower: PlacedSlab[] = [];
  private fallingCuts: FallingCut[] = [];
  private activeMesh: THREE.Mesh | null = null;
  private activeAxis: 'x' | 'z' = 'x';
  private activeWidth = INITIAL_SIZE;
  private activeDepth = INITIAL_SIZE;
  private activePos = 0;
  private activeDir = 1;
  private activeSpeed = 3.2;
  private activeColor = '#1FD458';

  private score = 0;
  private bestScore = 0;
  private streak = 0;
  private gameOver = false;
  private cameraBaseY = 0;

  constructor() {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) this.bestScore = parseInt(saved, 10) || 0;
    } catch {
      this.bestScore = 0;
    }
  }

  public getCameraPreset(aspect: number): { pos: THREE.Vector3; lookAt: THREE.Vector3 } {
    const narrow = aspect < 0.9 ? 1.44 : aspect < 1.25 ? 1.16 : 1.0;
    const zoomOut = this.gameOver ? 1.32 : 1.0;
    // Track the live top slab 1:1 with generous upper headroom so the top nav bar NEVER occludes the tower!
    const topSlabY = this.cameraBaseY;
    const lookY = this.gameOver ? Math.max(1.2, topSlabY - 0.6) : topSlabY + 0.95;
    return {
      pos: new THREE.Vector3(
        6.5 * narrow * zoomOut,
        lookY + 4.7 * narrow + (zoomOut - 1) * 1.8,
        6.9 * narrow * zoomOut,
      ),
      lookAt: new THREE.Vector3(0, lookY, 0),
    };
  }

  public enter(sceneManager: SceneManager): void {
    this.group = new THREE.Group();
    this.currentTheme = sceneManager.getTheme();
    this.initPhysics();
    this.buildStageFloor(sceneManager);
    sceneManager.scene.add(this.group);

    this.restart(sceneManager);
  }

  public exit(sceneManager: SceneManager): void {
    sceneManager.scene.remove(this.group);
    this.disposeGroup(this.group);
    this.tower = [];
    this.fallingCuts = [];
    this.activeMesh = null;
  }

  public onThemeChange(theme: ThemeId, sceneManager: SceneManager): void {
    this.currentTheme = theme;
    const pal = getPalette(theme);
    if (this.floorMat) {
      this.floorMat.map = getPlinthGridTexture(theme, sceneManager.getMaxAnisotropy());
      this.floorMat.needsUpdate = true;
    }
    this.tower.forEach((slab, idx) => {
      const mat = slab.mesh.material as THREE.MeshPhysicalMaterial;
      if (idx === 0) {
        mat.color.set(pal.bezel);
      } else {
        mat.color.set(pal.stackPalette[(idx - 1) % pal.stackPalette.length]);
      }
    });
    if (this.activeMesh) {
      this.activeColor = pal.stackPalette[(this.tower.length - 1) % pal.stackPalette.length];
      (this.activeMesh.material as THREE.MeshPhysicalMaterial).color.set(this.activeColor);
    }
  }

  private initPhysics(): void {
    this.world = new CANNON.World();
    this.world.gravity.set(0, -24, 0);
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.physMat = new CANNON.Material('stack');
    const contactMat = new CANNON.ContactMaterial(this.physMat, this.physMat, {
      friction: 0.4,
      restitution: 0.32,
    });
    this.world.addContactMaterial(contactMat);
    this.world.defaultContactMaterial = contactMat;

    const floor = new CANNON.Body({ mass: 0, material: this.physMat });
    floor.addShape(new CANNON.Plane());
    floor.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(floor);
  }

  private buildStageFloor(sceneManager: SceneManager): void {
    this.floorMat = new THREE.MeshStandardMaterial({
      map: getPlinthGridTexture(sceneManager.getTheme(), sceneManager.getMaxAnisotropy()),
      roughness: 0.8,
      metalness: 0.04,
    });

    const plinth = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), this.floorMat);
    plinth.rotation.x = -Math.PI / 2;
    plinth.position.y = 0;
    plinth.receiveShadow = true;
    this.group.add(plinth);
  }

  private clearTower(): void {
    for (const s of this.tower) {
      this.group.remove(s.mesh);
      s.mesh.geometry.dispose();
      (s.mesh.material as THREE.Material).dispose();
    }
    this.tower = [];

    if (this.activeMesh) {
      this.group.remove(this.activeMesh);
      this.activeMesh.geometry.dispose();
      (this.activeMesh.material as THREE.Material).dispose();
      this.activeMesh = null;
    }

    for (const fc of this.fallingCuts) {
      this.group.remove(fc.mesh);
      this.world.removeBody(fc.body);
      fc.mesh.geometry.dispose();
      (fc.mesh.material as THREE.Material).dispose();
    }
    this.fallingCuts = [];
  }

  private restart(sceneManager: SceneManager): void {
    this.clearTower();
    this.score = 0;
    this.streak = 0;
    this.gameOver = false;
    this.cameraBaseY = 0.72 + SLAB_HEIGHT / 2;
    this.activeSpeed = 3.35;

    const pal = getPalette(this.currentTheme);
    const baseHeight = 0.72;
    const baseGeo = createRoundedBox(INITIAL_SIZE, baseHeight, INITIAL_SIZE, 0.08, 4);
    const baseMat = createTactileMaterial({
      color: pal.bezel,
      roughness: 0.36,
      metalness: 0.14,
      clearcoat: 0.2,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.set(0, baseHeight / 2, 0);
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    this.group.add(baseMesh);

    this.tower.push({
      mesh: baseMesh,
      x: 0,
      z: 0,
      w: INITIAL_SIZE,
      d: INITIAL_SIZE,
      y: baseHeight / 2,
      squash: 0,
    });

    this.spawnNextSlab();
    sceneManager.setShadowCenterY(0);
    const preset = this.getCameraPreset(sceneManager.getAspect());
    sceneManager.setCameraGoal(preset.pos, preset.lookAt);
    this.emitHud(sceneManager);
  }

  private spawnNextSlab(): void {
    const pal = getPalette(this.currentTheme);
    const prev = this.tower[this.tower.length - 1];
    this.activeAxis = this.tower.length % 2 === 1 ? 'x' : 'z';
    this.activeWidth = prev.w;
    this.activeDepth = prev.d;
    this.activeColor = pal.stackPalette[(this.tower.length - 1) % pal.stackPalette.length];

    const y = prev.y + (this.tower.length === 1 ? 0.36 + SLAB_HEIGHT / 2 : SLAB_HEIGHT);
    const spawnOffset = 3.85;
    this.activeDir = this.tower.length % 2 === 1 ? 1 : -1;
    this.activePos = -spawnOffset * this.activeDir;

    const geo = createRoundedBox(this.activeWidth, SLAB_HEIGHT, this.activeDepth, 0.065, 3);
    const mat = createTactileMaterial({
      color: this.activeColor,
      roughness: 0.32,
      metalness: 0.08,
      clearcoat: 0.28,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.set(
      this.activeAxis === 'x' ? this.activePos : prev.x,
      y,
      this.activeAxis === 'z' ? this.activePos : prev.z,
    );
    this.group.add(mesh);
    this.activeMesh = mesh;
  }

  private dropCurrentSlab(sceneManager: SceneManager): void {
    if (this.gameOver || !this.activeMesh) return;

    const prev = this.tower[this.tower.length - 1];
    const currY = this.activeMesh.position.y;
    const isX = this.activeAxis === 'x';

    const prevCenter = isX ? prev.x : prev.z;
    const currCenter = isX ? this.activeMesh.position.x : this.activeMesh.position.z;
    const size = isX ? this.activeWidth : this.activeDepth;
    const delta = currCenter - prevCenter;
    const absDelta = Math.abs(delta);

    // Complete miss!
    if (absDelta >= size - 0.04) {
      this.spawnFallingBody(
        this.activeMesh.position.clone(),
        this.activeWidth,
        SLAB_HEIGHT,
        this.activeDepth,
        this.activeColor,
        isX ? Math.sign(delta) * 2.5 : 0,
        isX ? 0 : Math.sign(delta) * 2.5,
      );
      this.group.remove(this.activeMesh);
      this.activeMesh.geometry.dispose();
      (this.activeMesh.material as THREE.Material).dispose();
      this.activeMesh = null;

      this.gameOver = true;
      soundEngine.fail();
      sceneManager.addShake(0.24);
      const preset = this.getCameraPreset(sceneManager.getAspect());
      sceneManager.setCameraGoal(preset.pos, preset.lookAt);
      this.emitHud(sceneManager);
      return;
    }

    // Remove sliding mesh and replace with exact locked slab (+ optional physical sliced offcut)
    this.group.remove(this.activeMesh);
    this.activeMesh.geometry.dispose();
    (this.activeMesh.material as THREE.Material).dispose();
    this.activeMesh = null;

    let newX = prev.x;
    let newZ = prev.z;
    let newW = this.activeWidth;
    let newD = this.activeDepth;
    let isPerfect = false;

    if (absDelta <= PERFECT_EPS) {
      // PERFECT ALIGNMENT!
      isPerfect = true;
      this.streak++;

      // Reward high streaks (5+) by expanding slightly back toward INITIAL_SIZE
      if (this.streak >= 5) {
        newW = Math.min(INITIAL_SIZE, newW + 0.14);
        newD = Math.min(INITIAL_SIZE, newD + 0.14);
      }

      soundEngine.stackDrop(true, this.streak);
      sceneManager.spawnShockRing(new THREE.Vector3(newX, currY - SLAB_HEIGHT * 0.45, newZ), this.activeColor, 3.4);
      sceneManager.spawnBurst(new THREE.Vector3(newX, currY, newZ), '#FFFFFF', 10, 3.8);
      sceneManager.addShake(0.06);

      if (this.streak === 1 || this.streak % 2 === 0 || this.streak >= 5) {
        const note = STACK_PERFECT_NOTES[Math.min(STACK_PERFECT_NOTES.length - 1, this.streak - 1)];
        sceneManager.callbacks.onToast(
          this.streak >= 5 ? `${note} (${this.streak}× STREAK — +WIDTH)` : `${note} (${this.streak}×)`,
          'accent',
        );
      }
    } else {
      // SLICED! Compute overlap and shear off overhang into real physics
      this.streak = 0;
      const overlap = size - absDelta;
      const cutSize = absDelta;
      const dir = Math.sign(delta);
      const lockedCenter = prevCenter + delta / 2;
      const cutCenter = lockedCenter + dir * (overlap / 2 + cutSize / 2);

      if (isX) {
        newX = lockedCenter;
        newW = overlap;
        this.spawnFallingBody(
          new THREE.Vector3(cutCenter, currY, prev.z),
          cutSize,
          SLAB_HEIGHT,
          this.activeDepth,
          this.activeColor,
          dir * 2.2,
          0,
        );
      } else {
        newZ = lockedCenter;
        newD = overlap;
        this.spawnFallingBody(
          new THREE.Vector3(prev.x, currY, cutCenter),
          this.activeWidth,
          SLAB_HEIGHT,
          cutSize,
          this.activeColor,
          0,
          dir * 2.2,
        );
      }

      soundEngine.stackDrop(false, 0);
      sceneManager.addShake(0.09);
    }

    // Create crisp locked slab with tactile landing squash
    const slabColor = isPerfect && this.streak >= 5 ? getPalette(this.currentTheme).accent : this.activeColor;
    const lockedGeo = createRoundedBox(newW, SLAB_HEIGHT, newD, 0.065, 3);
    const lockedMat = createTactileMaterial({
      color: slabColor,
      roughness: isPerfect && this.streak >= 5 ? 0.2 : 0.34,
      metalness: isPerfect && this.streak >= 5 ? 0.65 : 0.08,
      clearcoat: 0.25,
    });
    const lockedMesh = new THREE.Mesh(lockedGeo, lockedMat);
    lockedMesh.position.set(newX, currY, newZ);
    lockedMesh.castShadow = true;
    lockedMesh.receiveShadow = true;
    this.group.add(lockedMesh);

    this.tower.push({
      mesh: lockedMesh,
      x: newX,
      z: newZ,
      w: newW,
      d: newD,
      y: currY,
      squash: 1.0,
    });

    this.score++;
    if (this.score > this.bestScore) {
      this.bestScore = this.score;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(this.bestScore));
      } catch {
        // ignore storage errors
      }
    }

    // Gently escalate speed & follow camera 1:1 with the active slab (with top-bar headroom)
    this.activeSpeed = Math.min(7.2, 3.35 + this.score * 0.14);
    this.cameraBaseY = currY + SLAB_HEIGHT;
    sceneManager.setShadowCenterY(currY);
    const preset = this.getCameraPreset(sceneManager.getAspect());
    sceneManager.setCameraGoal(preset.pos, preset.lookAt);

    this.spawnNextSlab();
    this.emitHud(sceneManager);
  }

  private spawnFallingBody(
    pos: THREE.Vector3,
    w: number,
    h: number,
    d: number,
    color: string,
    kickX: number,
    kickZ: number,
  ): void {
    const geo = createRoundedBox(Math.max(0.08, w), h, Math.max(0.08, d), 0.04, 2);
    const mat = createTactileMaterial({ color, roughness: 0.4, clearcoat: 0.15 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(pos);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    const body = new CANNON.Body({
      mass: 1.5,
      material: this.physMat,
      linearDamping: 0.08,
      angularDamping: 0.1,
    });
    body.addShape(new CANNON.Box(new CANNON.Vec3(Math.max(0.04, w / 2), h / 2, Math.max(0.04, d / 2))));
    body.position.set(pos.x, pos.y, pos.z);
    body.velocity.set(kickX, 0.8, kickZ);
    body.angularVelocity.set(kickZ * 2.4, (Math.random() - 0.5) * 2, -kickX * 2.4);

    body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation }) => {
      const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impact > 2.2) {
        soundEngine.clack(Math.min(0.75, impact / 14), 'ceramic');
      }
    });

    this.world.addBody(body);
    this.fallingCuts.push({ mesh, body, age: 0 });
  }

  public onAction(action: string, sceneManager: SceneManager): void {
    if (action === 'restart') {
      soundEngine.thock(1.1);
      this.restart(sceneManager);
    }
  }

  public onPointerDown(_e: PointerEvent, _ndc: THREE.Vector2, sceneManager: SceneManager): void {
    if (this.gameOver) {
      soundEngine.thock(1.1);
      this.restart(sceneManager);
    } else {
      this.dropCurrentSlab(sceneManager);
    }
  }

  public onPointerMove(_e: PointerEvent, _ndc: THREE.Vector2, sceneManager: SceneManager): void {
    sceneManager.setCursor('pointer');
  }

  public onPointerUp(_e: PointerEvent, _ndc: THREE.Vector2, _sceneManager: SceneManager): void {
    // Handled on pointerdown for zero-latency tactile timing
  }

  public onKeyDown(e: KeyboardEvent, sceneManager: SceneManager): void {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      if (this.gameOver) {
        soundEngine.thock(1.1);
        this.restart(sceneManager);
      } else {
        this.dropCurrentSlab(sceneManager);
      }
    } else if (e.key.toLowerCase() === 'r') {
      this.restart(sceneManager);
    }
  }

  public update(dt: number, _elapsed: number, _sceneManager: SceneManager): void {
    // Glide active slab smoothly
    if (this.activeMesh && !this.gameOver) {
      const limit = 3.95;
      this.activePos += this.activeDir * this.activeSpeed * dt;
      if (this.activePos > limit) {
        this.activePos = limit;
        this.activeDir = -1;
      } else if (this.activePos < -limit) {
        this.activePos = -limit;
        this.activeDir = 1;
      }
      if (this.activeAxis === 'x') {
        this.activeMesh.position.x = this.activePos;
      } else {
        this.activeMesh.position.z = this.activePos;
      }
    }

    // Crisp tactile landing squash animation on placed slabs
    for (const s of this.tower) {
      if (s.squash > 0.001) {
        s.squash = Math.max(0, s.squash - dt * 7.5);
        const sq = Math.sin(s.squash * Math.PI);
        s.mesh.scale.set(1 + sq * 0.06, 1 - sq * 0.18, 1 + sq * 0.06);
      } else {
        s.mesh.scale.set(1, 1, 1);
      }
    }

    // Step physics for sheared overhang offcuts
    this.world.step(1 / 60, dt, 3);
    for (let i = this.fallingCuts.length - 1; i >= 0; i--) {
      const fc = this.fallingCuts[i];
      fc.age += dt;
      fc.mesh.position.set(fc.body.position.x, fc.body.position.y, fc.body.position.z);
      fc.mesh.quaternion.set(
        fc.body.quaternion.x,
        fc.body.quaternion.y,
        fc.body.quaternion.z,
        fc.body.quaternion.w,
      );
      if (fc.age > 5.5) {
        const shrink = Math.max(0.01, 1 - (fc.age - 5.5) * 2.5);
        fc.mesh.scale.setScalar(shrink);
        if (fc.age > 5.9) {
          this.group.remove(fc.mesh);
          this.world.removeBody(fc.body);
          fc.mesh.geometry.dispose();
          (fc.mesh.material as THREE.Material).dispose();
          this.fallingCuts.splice(i, 1);
        }
      }
    }
  }

  private emitHud(sceneManager: SceneManager): void {
    const grade = getStackGrade(this.score);
    sceneManager.callbacks.onHudUpdate({
      mode: 'stack',
      badge: '03 / PRECISION STACK',
      hint: 'CLICK, TAP, OR PRESS SPACE TO DROP · ALIGN FLUSH FOR PERFECT HARMONICS & WIDTH RECOVERY',
      metrics: [
        { label: 'HEIGHT', value: String(this.score).padStart(2, '0'), accent: this.streak >= 3 },
        { label: 'STREAK', value: `${this.streak}×`, accent: this.streak > 0 },
        { label: 'BEST', value: String(this.bestScore).padStart(2, '0') },
      ],
      actions: [{ id: 'restart', label: 'RESTART TOWER' }],
      overlay: this.gameOver
        ? {
            title: grade.label,
            grade: grade.grade,
            subtitle: `HEIGHT ${this.score} · BEST ${this.bestScore}`,
            body: grade.verdict,
            ctaLabel: 'STACK AGAIN',
            ctaAction: 'restart',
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
