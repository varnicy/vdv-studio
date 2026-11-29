import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  DESK_RUINED_QUIPS,
  PROJECTS,
  type ModeId,
  type ThemeId,
} from '../data/studioData';
import { soundEngine, type ImpactMaterial } from '../audio/soundEngine';
import {
  createBeveledLetterGeometry,
  createLabelTexture,
  createRoundedBox,
  createTactileMaterial,
  getPlinthGridTexture,
} from '../engine/materials';
import type { SceneManager, TactileMode } from '../engine/SceneManager';

interface DynamicPiece {
  id: string;
  mesh: THREE.Mesh;
  body: CANNON.Body;
  homePos: THREE.Vector3;
  homeQuat: THREE.Quaternion;
  isLetter: boolean;
  impactMat: ImpactMaterial;
  accentColor: string;
}

interface DeskButton {
  id: string;
  action: 'project' | 'reset' | 'chaos';
  projectId?: string;
  capMesh: THREE.Mesh;
  baseY: number;
  press: number;
  hover: number;
  color: string;
}

export class DeskMode implements TactileMode {
  public readonly id: ModeId = 'desk';

  private group = new THREE.Group();
  private world!: CANNON.World;
  private pieces: DynamicPiece[] = [];
  private buttons: DeskButton[] = [];
  private plinthTopMat!: THREE.MeshStandardMaterial;
  private plinthSideMat!: THREE.MeshStandardMaterial;
  private letterDarkMat!: THREE.MeshPhysicalMaterial;

  // Drag / pointer state
  private dragPiece: DynamicPiece | null = null;
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.45);
  private dragTarget = new THREE.Vector3();
  private prevDragTarget = new THREE.Vector3();
  private dragVelocity = new THREE.Vector3();
  private pointerDownPos = new THREE.Vector2();
  private hoveredButton: DeskButton | null = null;
  private hoveredPiece: DynamicPiece | null = null;

  // Snap-back reset animation
  private resetting = false;
  private resetProgress = 0;
  private resetStarts: { pos: THREE.Vector3; quat: THREE.Quaternion }[] = [];

  // Easter egg tracking
  private gridRuined = false;
  private quipIndex = 0;
  private interactionCount = 0;

  public getCameraPreset(aspect: number): { pos: THREE.Vector3; lookAt: THREE.Vector3 } {
    const narrow = aspect < 0.9 ? 1.55 : aspect < 1.25 ? 1.22 : 1.0;
    return {
      pos: new THREE.Vector3(0.4 * narrow, 7.6 * narrow, 10.6 * narrow),
      lookAt: new THREE.Vector3(0, 0.55, 0.35),
    };
  }

  public enter(sceneManager: SceneManager): void {
    this.group = new THREE.Group();
    this.pieces = [];
    this.buttons = [];
    this.dragPiece = null;
    this.hoveredButton = null;
    this.hoveredPiece = null;
    this.resetting = false;
    this.gridRuined = false;
    this.interactionCount = 0;

    sceneManager.setShadowCenterY(0);

    // Setup physics world
    this.world = new CANNON.World();
    this.world.gravity.set(0, -24, 0);
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = false;

    const physMat = new CANNON.Material('tactile');
    const contactMat = new CANNON.ContactMaterial(physMat, physMat, {
      friction: 0.42,
      restitution: 0.36,
    });
    this.world.addContactMaterial(contactMat);
    this.world.defaultContactMaterial = contactMat;

    this.buildPlinth(sceneManager, physMat);
    this.buildVDVLetters(sceneManager, physMat);
    this.buildDeskToys(physMat);
    this.buildProjectCartridges();
    this.buildHardwareKeys();

    sceneManager.scene.add(this.group);
    this.emitHud(sceneManager);
  }

  public exit(sceneManager: SceneManager): void {
    sceneManager.scene.remove(this.group);
    this.disposeGroup(this.group);
    this.pieces = [];
    this.buttons = [];
    this.dragPiece = null;
  }

  public onThemeChange(theme: ThemeId, sceneManager: SceneManager): void {
    const isBone = theme === 'bone';
    if (this.plinthTopMat) {
      this.plinthTopMat.map = getPlinthGridTexture(theme, sceneManager.getMaxAnisotropy());
      this.plinthTopMat.needsUpdate = true;
    }
    if (this.plinthSideMat) {
      this.plinthSideMat.color.set(isBone ? '#CFC8BC' : '#252529');
    }
    if (this.letterDarkMat) {
      this.letterDarkMat.color.set(isBone ? '#1A1A19' : '#EAE4DA');
    }
  }

  private buildPlinth(sceneManager: SceneManager, physMat: CANNON.Material): void {
    const theme = sceneManager.getTheme();
    const isBone = theme === 'bone';

    // Architectural rounded plinth slab
    const plinthW = 11.4;
    const plinthD = 7.8;
    const plinthH = 0.52;

    this.plinthTopMat = new THREE.MeshStandardMaterial({
      map: getPlinthGridTexture(theme, sceneManager.getMaxAnisotropy()),
      roughness: 0.78,
      metalness: 0.04,
    });
    this.plinthSideMat = new THREE.MeshStandardMaterial({
      color: isBone ? '#CFC8BC' : '#252529',
      roughness: 0.5,
      metalness: 0.12,
    });

    // Plinth body
    const baseGeo = createRoundedBox(plinthW, plinthH, plinthD, 0.14, 4);
    const baseMesh = new THREE.Mesh(baseGeo, this.plinthSideMat);
    baseMesh.position.y = -plinthH / 2 - 0.01;
    baseMesh.receiveShadow = true;
    baseMesh.castShadow = true;
    this.group.add(baseMesh);

    // Top calibrated cutting mat inset
    const topGeo = new THREE.PlaneGeometry(plinthW - 0.24, plinthD - 0.24);
    const topMesh = new THREE.Mesh(topGeo, this.plinthTopMat);
    topMesh.rotation.x = -Math.PI / 2;
    topMesh.position.y = 0.002;
    topMesh.receiveShadow = true;
    this.group.add(topMesh);

    // Subtle anodized aluminum rim bumper on back edge
    const railGeo = createRoundedBox(plinthW - 0.8, 0.16, 0.22, 0.06, 3);
    const railMat = createTactileMaterial({ color: '#9D978E', roughness: 0.3, metalness: 0.65 });
    const rail = new THREE.Mesh(railGeo, railMat);
    rail.position.set(0, 0.08, -plinthD / 2 + 0.28);
    rail.castShadow = true;
    rail.receiveShadow = true;
    this.group.add(rail);

    // Physics floor plane
    const groundBody = new CANNON.Body({ mass: 0, material: physMat });
    groundBody.addShape(new CANNON.Plane());
    groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(groundBody);

    // Invisible soft perimeter walls so toys stay playfully on the workbench
    const wallConfigs = [
      { pos: [0, 3, -plinthD / 2 + 0.3], size: [plinthW, 6, 0.3] },
      { pos: [0, 3, plinthD / 2 - 0.2], size: [plinthW, 6, 0.3] },
      { pos: [-plinthW / 2 + 0.2, 3, 0], size: [0.3, 6, plinthD] },
      { pos: [plinthW / 2 - 0.2, 3, 0], size: [0.3, 6, plinthD] },
    ];
    for (const wc of wallConfigs) {
      const wb = new CANNON.Body({ mass: 0, material: physMat });
      wb.addShape(new CANNON.Box(new CANNON.Vec3(wc.size[0] / 2, wc.size[1] / 2, wc.size[2] / 2)));
      wb.position.set(wc.pos[0], wc.pos[1], wc.pos[2]);
      this.world.addBody(wb);
    }
  }

  private buildVDVLetters(sceneManager: SceneManager, physMat: CANNON.Material): void {
    const isBone = sceneManager.getTheme() === 'bone';
    this.letterDarkMat = createTactileMaterial({
      color: isBone ? '#1A1A19' : '#EAE4DA',
      roughness: 0.34,
      metalness: 0.08,
      clearcoat: 0.22,
    });
    const vermilionMat = createTactileMaterial({
      color: '#FF4200',
      roughness: 0.32,
      metalness: 0.06,
      clearcoat: 0.28,
    });

    const vGeo = createBeveledLetterGeometry('V', 0.72);
    const dGeo = createBeveledLetterGeometry('D', 0.72);

    const configs: {
      id: string;
      geo: THREE.BufferGeometry;
      mat: THREE.Material;
      x: number;
      z: number;
      accent: string;
    }[] = [
      { id: 'letter-v1', geo: vGeo, mat: this.letterDarkMat, x: -2.05, z: -0.65, accent: '#1A1A19' },
      { id: 'letter-d', geo: dGeo, mat: vermilionMat, x: 0.0, z: -0.65, accent: '#FF4200' },
      { id: 'letter-v2', geo: vGeo, mat: this.letterDarkMat, x: 2.05, z: -0.65, accent: '#1A1A19' },
    ];

    for (const cfg of configs) {
      const mesh = new THREE.Mesh(cfg.geo, cfg.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = { pieceId: cfg.id };

      const homePos = new THREE.Vector3(cfg.x, 1.03, cfg.z);
      const homeQuat = new THREE.Quaternion();
      mesh.position.copy(homePos);
      this.group.add(mesh);

      const body = new CANNON.Body({
        mass: 3.4,
        material: physMat,
        linearDamping: 0.22,
        angularDamping: 0.28,
      });
      body.addShape(new CANNON.Box(new CANNON.Vec3(0.84, 1.02, 0.43)));
      body.position.set(homePos.x, homePos.y, homePos.z);
      this.attachImpactSound(body, 'ceramic');
      this.world.addBody(body);

      this.pieces.push({
        id: cfg.id,
        mesh,
        body,
        homePos,
        homeQuat,
        isLetter: true,
        impactMat: 'ceramic',
        accentColor: cfg.accent,
      });
    }
  }

  private buildDeskToys(physMat: CANNON.Material): void {
    // Weighted brushed-metal marbles & geometric studio weights
    const steelMat = createTactileMaterial({
      color: '#D6D3CE',
      roughness: 0.16,
      metalness: 0.88,
      clearcoat: 0.1,
      bumpScale: 0.003,
    });
    const amberMat = createTactileMaterial({
      color: '#F2B400',
      roughness: 0.3,
      metalness: 0.1,
      clearcoat: 0.3,
    });
    const cobaltMat = createTactileMaterial({
      color: '#1D5BFF',
      roughness: 0.32,
      metalness: 0.08,
      clearcoat: 0.25,
    });
    const mintMat = createTactileMaterial({
      color: '#0F9F7B',
      roughness: 0.35,
      metalness: 0.08,
      clearcoat: 0.2,
    });

    // 3 weighted marbles
    const marbleSpecs = [
      { id: 'marble-1', pos: new THREE.Vector3(-4.0, 0.44, -0.3), r: 0.42, mat: steelMat, color: '#D6D3CE', impact: 'metal' as ImpactMaterial },
      { id: 'marble-2', pos: new THREE.Vector3(-3.35, 0.36, 0.65), r: 0.34, mat: amberMat, color: '#F2B400', impact: 'ceramic' as ImpactMaterial },
      { id: 'marble-3', pos: new THREE.Vector3(3.85, 0.44, 0.25), r: 0.42, mat: cobaltMat, color: '#1D5BFF', impact: 'ceramic' as ImpactMaterial },
    ];

    for (const ms of marbleSpecs) {
      const geo = new THREE.SphereGeometry(ms.r, 32, 24);
      const mesh = new THREE.Mesh(geo, ms.mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.position.copy(ms.pos);
      mesh.userData = { pieceId: ms.id };
      this.group.add(mesh);

      const body = new CANNON.Body({
        mass: 2.0,
        material: physMat,
        linearDamping: 0.26,
        angularDamping: 0.2,
      });
      body.addShape(new CANNON.Sphere(ms.r));
      body.position.set(ms.pos.x, ms.pos.y, ms.pos.z);
      this.attachImpactSound(body, ms.impact);
      this.world.addBody(body);

      this.pieces.push({
        id: ms.id,
        mesh,
        body,
        homePos: ms.pos.clone(),
        homeQuat: new THREE.Quaternion(),
        isLetter: false,
        impactMat: ms.impact,
        accentColor: ms.color,
      });
    }

    // 2 chunky architectural desk weights (rounded cube + anodized cylinder)
    const cubePos = new THREE.Vector3(3.95, 0.46, -1.65);
    const cubeGeo = createRoundedBox(0.86, 0.86, 0.86, 0.14, 4);
    const cubeMesh = new THREE.Mesh(cubeGeo, mintMat);
    cubeMesh.castShadow = true;
    cubeMesh.receiveShadow = true;
    cubeMesh.position.copy(cubePos);
    cubeMesh.userData = { pieceId: 'cube-weight' };
    this.group.add(cubeMesh);

    const cubeBody = new CANNON.Body({
      mass: 2.2,
      material: physMat,
      linearDamping: 0.24,
      angularDamping: 0.3,
    });
    cubeBody.addShape(new CANNON.Box(new CANNON.Vec3(0.43, 0.43, 0.43)));
    cubeBody.position.set(cubePos.x, cubePos.y, cubePos.z);
    this.attachImpactSound(cubeBody, 'wood');
    this.world.addBody(cubeBody);

    this.pieces.push({
      id: 'cube-weight',
      mesh: cubeMesh,
      body: cubeBody,
      homePos: cubePos.clone(),
      homeQuat: new THREE.Quaternion(),
      isLetter: false,
      impactMat: 'wood',
      accentColor: '#0F9F7B',
    });

    const cylPos = new THREE.Vector3(-4.15, 0.56, -1.75);
    const cylGeo = new THREE.CylinderGeometry(0.4, 0.4, 1.1, 28);
    const cylMesh = new THREE.Mesh(cylGeo, steelMat);
    cylMesh.castShadow = true;
    cylMesh.receiveShadow = true;
    cylMesh.position.copy(cylPos);
    cylMesh.userData = { pieceId: 'cyl-weight' };
    this.group.add(cylMesh);

    const cylBody = new CANNON.Body({
      mass: 2.6,
      material: physMat,
      linearDamping: 0.24,
      angularDamping: 0.32,
    });
    cylBody.addShape(new CANNON.Cylinder(0.4, 0.4, 1.1, 14));
    cylBody.position.set(cylPos.x, cylPos.y, cylPos.z);
    this.attachImpactSound(cylBody, 'metal');
    this.world.addBody(cylBody);

    this.pieces.push({
      id: 'cyl-weight',
      mesh: cylMesh,
      body: cylBody,
      homePos: cylPos.clone(),
      homeQuat: new THREE.Quaternion(),
      isLetter: false,
      impactMat: 'metal',
      accentColor: '#D6D3CE',
    });
  }

  /** 4 clickable mechanical Project Cartridges along the front deck */
  private buildProjectCartridges(): void {
    const bezelMat = createTactileMaterial({
      color: '#2A2927',
      roughness: 0.52,
      metalness: 0.28,
    });

    const spacing = 2.15;
    const startX = -((PROJECTS.length - 1) * spacing) / 2;
    const zPos = 2.25;

    PROJECTS.forEach((proj, idx) => {
      const x = startX + idx * spacing;

      // Recessed socket bezel
      const bezelGeo = createRoundedBox(1.82, 0.18, 1.46, 0.06, 3);
      const bezel = new THREE.Mesh(bezelGeo, bezelMat);
      bezel.position.set(x, 0.09, zPos);
      bezel.castShadow = true;
      bezel.receiveShadow = true;
      this.group.add(bezel);

      // Clickable keycap cartridge with crisp Swiss typography on top face
      const topTex = createLabelTexture({
        code: proj.code,
        title: proj.title.replace(' ', '\n'),
        sublabel: 'OPEN CASE ↗',
        bg: proj.color,
        fg: proj.inkColor,
        accent: proj.inkColor,
        stripe: true,
        width: 512,
        height: 416,
      });

      const sideMat = createTactileMaterial({
        color: proj.color,
        roughness: 0.36,
        metalness: 0.06,
        clearcoat: 0.2,
      });
      const topMat = createTactileMaterial({
        color: '#FFFFFF',
        map: topTex,
        roughness: 0.36,
        metalness: 0.04,
        clearcoat: 0.18,
      });

      const capGeo = new THREE.BoxGeometry(1.62, 0.28, 1.26);
      const capMesh = new THREE.Mesh(capGeo, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat]);
      const baseY = 0.31;
      capMesh.position.set(x, baseY, zPos);
      capMesh.castShadow = true;
      capMesh.receiveShadow = true;
      capMesh.userData = { buttonId: `proj-${proj.id}` };
      this.group.add(capMesh);

      this.buttons.push({
        id: `proj-${proj.id}`,
        action: 'project',
        projectId: proj.id,
        capMesh,
        baseY,
        press: 0,
        hover: 0,
        color: proj.color,
      });
    });
  }

  /** Physical 3D RESET and CHAOS hardware switches on the rear right corner */
  private buildHardwareKeys(): void {
    const bezelMat = createTactileMaterial({
      color: '#2A2927',
      roughness: 0.5,
      metalness: 0.3,
    });

    const keys: { id: string; action: 'reset' | 'chaos'; x: number; z: number; label: string; bg: string; fg: string }[] = [
      { id: 'key-chaos', action: 'chaos', x: 3.15, z: -2.65, label: 'SHAKE', bg: '#1D1D1C', fg: '#F2B400' },
      { id: 'key-reset', action: 'reset', x: 4.55, z: -2.65, label: 'RESET', bg: '#FF4200', fg: '#FFFFFF' },
    ];

    for (const k of keys) {
      const bezel = new THREE.Mesh(createRoundedBox(1.22, 0.16, 1.02, 0.06, 3), bezelMat);
      bezel.position.set(k.x, 0.08, k.z);
      bezel.castShadow = true;
      bezel.receiveShadow = true;
      this.group.add(bezel);

      const topTex = createLabelTexture({
        title: k.label,
        bg: k.bg,
        fg: k.fg,
        width: 384,
        height: 320,
      });
      const sideMat = createTactileMaterial({ color: k.bg, roughness: 0.36, clearcoat: 0.2 });
      const topMat = createTactileMaterial({ color: '#FFFFFF', map: topTex, roughness: 0.36, clearcoat: 0.2 });

      const capMesh = new THREE.Mesh(
        new THREE.BoxGeometry(1.04, 0.26, 0.84),
        [sideMat, sideMat, topMat, sideMat, sideMat, sideMat],
      );
      const baseY = 0.29;
      capMesh.position.set(k.x, baseY, k.z);
      capMesh.castShadow = true;
      capMesh.receiveShadow = true;
      capMesh.userData = { buttonId: k.id };
      this.group.add(capMesh);

      this.buttons.push({
        id: k.id,
        action: k.action,
        capMesh,
        baseY,
        press: 0,
        hover: 0,
        color: k.bg,
      });
    }
  }

  private attachImpactSound(body: CANNON.Body, mat: ImpactMaterial): void {
    body.addEventListener('collide', (ev: { contact: CANNON.ContactEquation }) => {
      if (this.resetting) return;
      const impact = Math.abs(ev.contact.getImpactVelocityAlongNormal());
      if (impact > 1.4) {
        soundEngine.clack(Math.min(1, (impact - 1.2) / 14), mat);
      }
    });
  }

  public onAction(action: string, sceneManager: SceneManager): void {
    if (action === 'reset') {
      this.triggerReset(sceneManager);
    } else if (action === 'chaos') {
      this.triggerChaos(sceneManager);
    }
  }

  private triggerReset(sceneManager: SceneManager): void {
    this.dragPiece = null;
    this.resetting = true;
    this.resetProgress = 0;
    this.gridRuined = false;
    this.resetStarts = this.pieces.map((p) => ({
      pos: p.mesh.position.clone(),
      quat: p.mesh.quaternion.clone(),
    }));
    soundEngine.snapCascade(this.pieces.length);
    sceneManager.spawnShockRing(new THREE.Vector3(0, 0.05, -0.65), '#FF4200', 4.2);
    sceneManager.callbacks.onToast('Swiss grid restored. Breathe easy.', 'default');
    this.emitHud(sceneManager);
  }

  private triggerChaos(sceneManager: SceneManager): void {
    this.resetting = false;
    soundEngine.launch(0.95);
    sceneManager.addShake(0.22);
    sceneManager.spawnShockRing(new THREE.Vector3(0, 0.05, -0.5), '#F2B400', 5.0);

    for (const p of this.pieces) {
      p.body.wakeUp();
      p.body.velocity.set(
        (Math.random() - 0.5) * 9.5,
        7.5 + Math.random() * 5.5,
        (Math.random() - 0.5) * 7.5,
      );
      p.body.angularVelocity.set(
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 11,
        (Math.random() - 0.5) * 11,
      );
    }
    this.interactionCount++;
    this.emitHud(sceneManager);
  }

  public onPointerDown(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    this.pointerDownPos.copy(ndc);
    sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);

    // 1. Check physical buttons / project cartridges first
    const btnMeshes = this.buttons.map((b) => b.capMesh);
    const btnHits = sceneManager.raycaster.intersectObjects(btnMeshes, false);
    if (btnHits.length > 0) {
      const btnId = btnHits[0].object.userData.buttonId as string;
      const btn = this.buttons.find((b) => b.id === btnId);
      if (btn) {
        btn.press = 1.0;
        soundEngine.thock(btn.action === 'project' ? 1.15 : 0.92);
        const worldPos = btn.capMesh.position.clone();
        sceneManager.spawnBurst(worldPos.add(new THREE.Vector3(0, 0.2, 0)), btn.color, 10, 3.6);
        sceneManager.spawnShockRing(btn.capMesh.position, btn.color, 1.8);

        if (btn.action === 'reset') {
          this.triggerReset(sceneManager);
        } else if (btn.action === 'chaos') {
          this.triggerChaos(sceneManager);
        } else if (btn.action === 'project' && btn.projectId) {
          // Slight crisp delay so the user feels the 3D keycap click before the sheet glides in
          const pid = btn.projectId;
          window.setTimeout(() => sceneManager.callbacks.onOpenProject(pid), 110);
        }
        return;
      }
    }

    // 2. Check draggable VDV pieces & desk toys
    const pieceMeshes = this.pieces.map((p) => p.mesh);
    const pieceHits = sceneManager.raycaster.intersectObjects(pieceMeshes, false);
    if (pieceHits.length > 0) {
      const pid = pieceHits[0].object.userData.pieceId as string;
      const piece = this.pieces.find((p) => p.id === pid);
      if (piece) {
        this.resetting = false;
        this.dragPiece = piece;
        this.interactionCount++;
        const hitY = Math.max(1.15, Math.min(2.0, piece.mesh.position.y + 0.5));
        this.dragPlane.constant = -hitY;
        sceneManager.raycaster.ray.intersectPlane(this.dragPlane, this.dragTarget);
        this.prevDragTarget.copy(this.dragTarget);
        this.dragVelocity.set(0, 0, 0);

        soundEngine.thock(1.05);
        sceneManager.setCursor('grabbing');
        sceneManager.spawnBurst(pieceHits[0].point, piece.accentColor, 8, 3.2);
        this.emitHud(sceneManager);
        return;
      }
    }

    // 3. Clicking empty plinth creates a tactile pulse ripple that nudges nearby pieces
    const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const floorPt = new THREE.Vector3();
    if (sceneManager.raycaster.ray.intersectPlane(floorPlane, floorPt)) {
      if (Math.abs(floorPt.x) < 5.5 && Math.abs(floorPt.z) < 3.8) {
        soundEngine.tick(0.85);
        sceneManager.spawnShockRing(floorPt, '#FF4200', 2.2);
        for (const p of this.pieces) {
          const dx = p.body.position.x - floorPt.x;
          const dz = p.body.position.z - floorPt.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 3.4 && dist > 0.05) {
            const strength = (1 - dist / 3.4) * 5.2;
            p.body.velocity.x += (dx / dist) * strength;
            p.body.velocity.y += strength * 0.72;
            p.body.velocity.z += (dz / dist) * strength;
          }
        }
      }
    }
  }

  public onPointerMove(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    sceneManager.raycaster.setFromCamera(ndc, sceneManager.camera);

    if (this.dragPiece) {
      if (sceneManager.raycaster.ray.intersectPlane(this.dragPlane, this.dragTarget)) {
        this.dragTarget.x = THREE.MathUtils.clamp(this.dragTarget.x, -5.0, 5.0);
        this.dragTarget.z = THREE.MathUtils.clamp(this.dragTarget.z, -3.2, 3.0);
      }
      return;
    }

    // Hover feedback on buttons & toys
    const btnHits = sceneManager.raycaster.intersectObjects(
      this.buttons.map((b) => b.capMesh),
      false,
    );
    const nextBtn = btnHits.length
      ? this.buttons.find((b) => b.id === btnHits[0].object.userData.buttonId) ?? null
      : null;

    if (nextBtn !== this.hoveredButton) {
      this.hoveredButton = nextBtn;
      if (nextBtn) soundEngine.tick(1.25);
    }

    if (nextBtn) {
      this.hoveredPiece = null;
      sceneManager.setCursor('pointer');
      return;
    }

    const pieceHits = sceneManager.raycaster.intersectObjects(
      this.pieces.map((p) => p.mesh),
      false,
    );
    this.hoveredPiece = pieceHits.length
      ? this.pieces.find((p) => p.id === pieceHits[0].object.userData.pieceId) ?? null
      : null;

    sceneManager.setCursor(this.hoveredPiece ? 'grab' : 'default');
  }

  public onPointerUp(_e: PointerEvent, ndc: THREE.Vector2, sceneManager: SceneManager): void {
    if (!this.dragPiece) return;

    const dist = ndc.distanceTo(this.pointerDownPos);
    if (dist < 0.025) {
      // Quick tactile tap = crisp playful hop + spin
      this.dragPiece.body.velocity.set(
        (Math.random() - 0.5) * 2.2,
        7.8,
        (Math.random() - 0.5) * 2.2,
      );
      this.dragPiece.body.angularVelocity.set(
        (Math.random() - 0.5) * 8,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 8,
      );
      soundEngine.clack(0.7, this.dragPiece.impactMat);
    } else {
      // Apply flick velocity on release
      this.dragPiece.body.velocity.set(
        THREE.MathUtils.clamp(this.dragVelocity.x * 0.95, -18, 18),
        Math.min(9, Math.max(1.5, this.dragVelocity.y * 0.5 + 2.2)),
        THREE.MathUtils.clamp(this.dragVelocity.z * 0.95, -18, 18),
      );
    }

    this.dragPiece = null;
    sceneManager.setCursor(this.hoveredPiece ? 'grab' : 'default');
  }

  public onKeyDown(e: KeyboardEvent, sceneManager: SceneManager): void {
    if (e.key.toLowerCase() === 'r') {
      this.triggerReset(sceneManager);
    } else if (e.code === 'Space') {
      e.preventDefault();
      this.triggerChaos(sceneManager);
    }
  }

  public update(dt: number, _elapsed: number, sceneManager: SceneManager): void {
    // Animate tactile keycaps & cartridges
    for (const btn of this.buttons) {
      const targetHover = this.hoveredButton === btn ? 1 : 0;
      btn.hover = THREE.MathUtils.lerp(btn.hover, targetHover, 1 - Math.exp(-18 * dt));
      btn.press = Math.max(0, btn.press - dt * 5.8);
      const offsetY = btn.hover * 0.065 - btn.press * 0.14;
      btn.capMesh.position.y = btn.baseY + offsetY;
    }

    if (this.resetting) {
      this.resetProgress = Math.min(1, this.resetProgress + dt * 2.4);
      const t = 1 - Math.pow(1 - this.resetProgress, 3);
      this.pieces.forEach((p, idx) => {
        const start = this.resetStarts[idx];
        const arcY = Math.sin(this.resetProgress * Math.PI) * 0.75;
        p.mesh.position.lerpVectors(start.pos, p.homePos, t);
        p.mesh.position.y += arcY;
        p.mesh.quaternion.slerpQuaternions(start.quat, p.homeQuat, t);

        p.body.position.set(p.mesh.position.x, p.mesh.position.y, p.mesh.position.z);
        p.body.quaternion.set(
          p.mesh.quaternion.x,
          p.mesh.quaternion.y,
          p.mesh.quaternion.z,
          p.mesh.quaternion.w,
        );
        p.body.velocity.set(0, 0, 0);
        p.body.angularVelocity.set(0, 0, 0);
      });
      if (this.resetProgress >= 1) {
        this.resetting = false;
      }
      return;
    }

    // Spring-pull dragged piece cleanly toward 3D cursor
    if (this.dragPiece) {
      const b = this.dragPiece.body;
      const safeDt = Math.max(0.008, dt);
      this.dragVelocity
        .subVectors(this.dragTarget, this.prevDragTarget)
        .divideScalar(safeDt)
        .clampLength(0, 22);
      this.prevDragTarget.copy(this.dragTarget);

      const dx = this.dragTarget.x - b.position.x;
      const dy = this.dragTarget.y - b.position.y;
      const dz = this.dragTarget.z - b.position.z;
      b.velocity.set(dx * 16, dy * 16, dz * 16);
      b.angularVelocity.scale(0.86, b.angularVelocity);
    }

    // Step physics
    this.world.step(1 / 60, dt, 3);

    // Sync meshes + detect whether VDV Swiss grid was delightfully ruined
    let displacedLetters = 0;
    for (const p of this.pieces) {
      // Safety net in case a fast flick tunnels
      if (p.body.position.y < -3) {
        p.body.position.set(p.homePos.x, 3.5, p.homePos.z);
        p.body.velocity.set(0, 0, 0);
      }

      p.mesh.position.set(p.body.position.x, p.body.position.y, p.body.position.z);
      p.mesh.quaternion.set(
        p.body.quaternion.x,
        p.body.quaternion.y,
        p.body.quaternion.z,
        p.body.quaternion.w,
      );

      if (p.isLetter) {
        const up = new THREE.Vector3(0, 1, 0).applyQuaternion(p.mesh.quaternion);
        const distHome = p.mesh.position.distanceTo(p.homePos);
        if (up.y < 0.72 || distHome > 1.35) {
          displacedLetters++;
        }
      }
    }

    if (!this.gridRuined && displacedLetters >= 2) {
      this.gridRuined = true;
      const quip = DESK_RUINED_QUIPS[this.quipIndex % DESK_RUINED_QUIPS.length];
      this.quipIndex++;
      sceneManager.callbacks.onToast(quip, 'smug');
      this.emitHud(sceneManager);
    }
  }

  private emitHud(sceneManager: SceneManager): void {
    sceneManager.callbacks.onHudUpdate({
      mode: 'desk',
      badge: '01 / TACTILE WORKBENCH',
      hint: 'DRAG & FLICK THE VDV MONOLITH · CLICK COLORED CARTRIDGES TO INSPECT WORK · SPACE TO SHAKE',
      metrics: [
        {
          label: 'SWISS GRID',
          value: this.gridRuined ? 'COMPROMISED' : 'CALIBRATED',
          accent: this.gridRuined,
        },
        {
          label: 'TOUCHES',
          value: String(this.interactionCount).padStart(2, '0'),
        },
      ],
      actions: [
        { id: 'chaos', label: 'SHAKE GRID' },
        { id: 'reset', label: 'RESET GRID', primary: this.gridRuined },
      ],
      overlay: null,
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
