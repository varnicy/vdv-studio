import * as THREE from 'three';
import { getPalette, type ThemeId } from '../data/palettes';
import type { AtmosphereMood } from './SceneManager';
import { applyPixelCelShading, createRoundedBox, createTactileMaterial } from './materials';
import { PixelPlanarReflection } from './PixelReflector';
import { IS_MOBILE_OR_TOUCH } from './perf';

interface DriftingPetal {
  baseX: number;
  baseZ: number;
  y: number;
  scale: number;
  speedY: number;
  phase: number;
  rx: number;
  ry: number;
  rz: number;
  rotVel: THREE.Vector3;
}

/**
 * Handcrafted Floating Painterly Pixel-Art Diorama Island (inspired by @eddietree):
 * - Clean cutaway stone/earth diorama slab floating over a quiet moody slate-teal void
 * - Weathered timber workshop deck + pale slate foundation
 * - Flowing mountain stream with real-time NearestFilter planar pixel reflections (12fps ripple slicing)
 * - Cozy glowing hanging Song paper lantern casting warm amber pool into cool slate-teal shadows
 * - Gnarled sakura blossom tree with 1,100+ instanced pointillist micro-blossom flecks
 * - 1,350+ instanced mossy brush & creamy wildflower cloud clusters + muted jade bamboo grove
 * - 820 slender olive-to-straw grass blades swaying softly in ONE unified breeze
 * - Crisp 1px-scale drifting blossom petals & warm motes floating into the surrounding void
 */
export class CourtyardScene {
  public readonly group = new THREE.Group();

  private readonly slabW = 15.4;
  private readonly slabD = 11.4;
  private readonly slabCenterZ = -2.1;

  private streamMat!: THREE.ShaderMaterial;
  private streamReflector!: PixelPlanarReflection;
  private spoutWaterMat!: THREE.ShaderMaterial;
  private grassMat!: THREE.ShaderMaterial;
  private bankMat!: THREE.MeshStandardMaterial;

  private lanternPivot!: THREE.Group;
  private lanternLight!: THREE.PointLight;
  private lanternCoreMat!: THREE.MeshStandardMaterial;

  private petals: DriftingPetal[] = [];
  private petalInst!: THREE.InstancedMesh;
  private readonly petalDummy = new THREE.Object3D();
  private petalUpdateAccum = 0;
  private spoutRipple!: THREE.Mesh;

  private moodTint = new THREE.Color('#E8EFEA');
  private targetMoodTint = new THREE.Color('#E8EFEA');

  constructor(theme: ThemeId) {
    this.buildWorkshopDeck();
    this.buildDioramaSlabAndStream();
    this.buildRiverStonesAndBambooSpout();
    this.buildHangingPaperLantern();
    this.buildSakuraBlossomTree();
    this.buildBambooGrove();
    this.buildPointillistGrassAndBrush();
    this.buildDriftingPetals();
    this.setThemeAndMood(theme, 'courtyard');
  }

  /** Returns the Z centerline of the meandering mountain stream for any X */
  private getStreamCenterZ(x: number): number {
    return -4.25 + Math.sin(x * 0.28 + 0.45) * 0.85 + Math.cos(x * 0.14) * 0.38;
  }

  /** Evaluates the exact terrain height at (x, z) inside the diorama island */
  private sampleTerrainY(x: number, z: number): number {
    const streamZ = this.getStreamCenterZ(x);
    const distStream = Math.abs(z - streamZ);
    const streamHalfW = 1.28;

    let y =
      -0.22 +
      Math.sin(x * 0.3) * 0.14 +
      Math.cos(z * 0.32) * 0.12 +
      Math.max(0, -(z + 5.1)) * 0.18;

    // Flatten gently beneath the cedar workshop deck
    if (Math.abs(x) < 4.9 && z > -3.15 && z < 3.4) {
      y = -0.26;
    }

    // Carve smooth concave channel for the mountain stream
    if (distStream < streamHalfW + 0.85) {
      const t = THREE.MathUtils.clamp(distStream / (streamHalfW + 0.85), 0, 1);
      const carve = Math.cos(t * Math.PI * 0.5);
      y -= carve * carve * 0.78;
    }

    return y;
  }

  private buildWorkshopDeck(): void {
    const cedarMat = createTactileMaterial({ color: '#58473B', roughness: 0.84, metalness: 0.03 });
    const cedarDarkMat = createTactileMaterial({ color: '#42352C', roughness: 0.88, metalness: 0.03 });
    const paleTimberMat = createTactileMaterial({ color: '#786657', roughness: 0.8, metalness: 0.03 });
    const slateMat = createTactileMaterial({ color: '#435056', roughness: 0.88, metalness: 0.05 });

    // Pale weathered stone masonry plinth beneath the timber deck
    const pad = new THREE.Mesh(createRoundedBox(9.4, 0.28, 6.4, 0.06, 2), slateMat);
    pad.position.set(0, -0.17, 0.2);
    pad.receiveShadow = true;
    pad.castShadow = true;
    this.group.add(pad);

    // Individual weathered cedar deck planks catching warm raking sun vs cool slate shadows
    const plankCount = 12;
    const plankW = 8.8;
    const plankD = 0.44;
    for (let i = 0; i < plankCount; i++) {
      const z = -2.55 + i * 0.49;
      const mat = i % 5 === 0 ? paleTimberMat : i % 2 === 0 ? cedarMat : cedarDarkMat;
      const plank = new THREE.Mesh(createRoundedBox(plankW, 0.07, plankD, 0.015, 2), mat);
      plank.position.set(0, -0.045, z);
      plank.receiveShadow = true;
      this.group.add(plank);
    }

    // Sun-bleached rear deck curb overlooking the stream
    const backBeam = new THREE.Mesh(createRoundedBox(9.0, 0.16, 0.26, 0.025, 2), paleTimberMat);
    backBeam.position.set(0, 0.02, -2.92);
    backBeam.castShadow = true;
    backBeam.receiveShadow = true;
    this.group.add(backBeam);
  }

  /** Floating carved diorama island slab + cut masonry/earth cross-section walls + reflective pixel stream */
  private buildDioramaSlabAndStream(): void {
    const segsX = 64;
    const segsZ = 48;
    const groundGeo = new THREE.PlaneGeometry(this.slabW, this.slabD, segsX, segsZ);
    groundGeo.rotateX(-Math.PI / 2);

    const pos = groundGeo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);

    // Signature @eddietree muted earthy painterly turf palette (zero neon greens!)
    const colShadowTurf = new THREE.Color('#223638');  // Deep cool slate-teal shadow grass
    const colOliveMoss = new THREE.Color('#3F533E');   // Muted forest moss
    const colSunStraw = new THREE.Color('#7B8357');    // Warm sunlit sage-ochre clearing
    const colRiverbed = new THREE.Color('#112228');    // Deep submerged slate riverbed
    const tmp = new THREE.Color();

    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i) + this.slabCenterZ;
      pos.setZ(i, z);

      const y = this.sampleTerrainY(x, z);
      pos.setY(i, y);

      const streamZ = this.getStreamCenterZ(x);
      const distStream = Math.abs(z - streamZ);
      const streamHalfW = 1.28;

      if (distStream < streamHalfW) {
        tmp.copy(colRiverbed).lerp(colShadowTurf, distStream / streamHalfW);
      } else {
        const sunPatch = 0.5 + 0.5 * Math.sin(x * 0.42 + z * 0.35 + 0.7);
        const coolShadow = Math.max(0, Math.sin(x * 0.25 - z * 0.45));
        tmp.copy(colOliveMoss).lerp(colSunStraw, sunPatch * 0.62).lerp(colShadowTurf, coolShadow * 0.45);
      }

      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }

    groundGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    groundGeo.computeVertexNormals();

    this.bankMat = applyPixelCelShading(
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.94,
        metalness: 0.02,
      }),
    );
    const terrain = new THREE.Mesh(groundGeo, this.bankMat);
    terrain.receiveShadow = true;
    this.group.add(terrain);

    // Carved cutaway cross-section diorama base (exact floating architectural slab look!)
    const baseBottomY = -1.38;
    const cutWallMat = createTactileMaterial({ color: '#46545B', roughness: 0.92, metalness: 0.04 });
    const cutDarkMat = createTactileMaterial({ color: '#273338', roughness: 0.95, metalness: 0.04 });

    const slabBody = new THREE.Mesh(
      createRoundedBox(this.slabW - 0.04, 0.98, this.slabD - 0.04, 0.03, 1),
      cutWallMat,
    );
    slabBody.position.set(0, baseBottomY + 0.49, this.slabCenterZ);
    slabBody.receiveShadow = true;
    this.group.add(slabBody);

    const slabTrim = new THREE.Mesh(
      createRoundedBox(this.slabW + 0.06, 0.24, this.slabD + 0.06, 0.02, 1),
      cutDarkMat,
    );
    slabTrim.position.set(0, baseBottomY + 0.12, this.slabCenterZ);
    this.group.add(slabTrim);

    // Flowing mountain stream clipped cleanly to the diorama island width + real-time pixel reflections!
    const waterW = 2.85;
    const waterGeo = new THREE.PlaneGeometry(this.slabW - 0.12, waterW, 64, 8);
    waterGeo.rotateX(-Math.PI / 2);
    const wPos = waterGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < wPos.count; i++) {
      const wx = wPos.getX(i);
      const localZ = wPos.getZ(i);
      wPos.setZ(i, this.getStreamCenterZ(wx) + localZ);
      wPos.setY(i, -0.44);
    }
    waterGeo.computeVertexNormals();

    this.streamReflector = new PixelPlanarReflection(160, 90);

    this.streamMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uDeepColor: { value: new THREE.Color('#10262E') },
        uShallowColor: { value: new THREE.Color('#204449') },
        uFoamColor: { value: new THREE.Color('#C4DCD2') },
        uLightTint: { value: new THREE.Color('#FFFFFF') },
        uReflectMap: { value: this.streamReflector.renderTarget.texture },
        uTextureMatrix: { value: this.streamReflector.textureMatrix },
        uReflectRes: { value: this.streamReflector.resolution },
      },
      vertexShader: /* glsl */ `
        uniform mat4 uTextureMatrix;
        uniform float uTime;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec4 vReflectUv;
        void main() {
          vUv = uv;
          vReflectUv = uTextureMatrix * vec4(position, 1.0);
          vec3 p = position;
          p.y += sin(p.x * 2.2 - uTime * 2.2 + p.z * 1.4) * 0.012;
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uDeepColor;
        uniform vec3 uShallowColor;
        uniform vec3 uFoamColor;
        uniform vec3 uLightTint;
        uniform sampler2D uReflectMap;
        uniform vec2 uReflectRes;
        varying vec2 vUv;
        varying vec3 vWorldPos;
        varying vec4 vReflectUv;

        float wave(vec2 p, float t) {
          float w1 = sin(p.x * 3.1 - t * 1.9 + sin(p.y * 2.4 + t * 0.7) * 1.1);
          float w2 = cos(p.x * 5.7 - t * 2.8 - p.y * 3.8);
          float w3 = sin((p.x + p.y) * 9.2 - t * 3.6);
          return w1 * 0.5 + w2 * 0.32 + w3 * 0.18;
        }

        void main() {
          float bankDist = abs(vUv.y - 0.5) * 2.0;
          float alpha = smoothstep(1.0, 0.56, bankDist) * 0.94;

          // 12fps quantized pixel ripples for hand-animated water movement
          float tStep = floor(uTime * 12.0) / 12.0;
          vec2 pixXZ = floor(vWorldPos.xz * 14.0) / 14.0;
          float r = wave(pixXZ * 0.65, tStep);
          float r2 = wave(pixXZ * 1.25 + vec2(3.1, -1.7), tStep * 1.15);

          vec3 waterCol = mix(uDeepColor, uShallowColor, smoothstep(0.15, 0.88, bankDist)) * uLightTint;

          // Real-time NearestFilter pixelated reflection (mirrors sakura tree, bamboo & warm glowing lantern!)
          vec2 projUv = vReflectUv.xy / max(0.0001, vReflectUv.w);
          float scanRow = floor(projUv.y * uReflectRes.y);
          float sliceShift = floor(sin(scanRow * 0.44 - tStep * 2.8 + r * 2.2) * 2.4 + 0.5) / uReflectRes.x;
          float vertShift = floor(cos(projUv.x * uReflectRes.x * 0.15 - tStep * 2.1) * 1.0 + 0.5) / uReflectRes.y;
          vec2 reflUv = clamp(projUv + vec2(sliceShift, vertShift), vec2(0.002), vec2(0.998));
          reflUv = (floor(reflUv * uReflectRes) + 0.5) / uReflectRes;
          vec3 reflCol = texture2D(uReflectMap, reflUv).rgb;

          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          float fresnel = mix(0.38, 0.84, pow(1.0 - max(0.0, viewDir.y), 2.0));
          vec3 col = mix(waterCol, reflCol * 0.94 + waterCol * 0.14, fresnel * smoothstep(0.98, 0.72, bankDist));

          // Delicate pale-sage current ripples & quiet pixel glints
          float currentLine = step(0.64, r * 0.65 + r2 * 0.45);
          float edgeFoam = smoothstep(0.62, 0.93, bankDist) * step(0.32, r2 + 0.35);
          float sparkle = step(0.88, r * r2 + 0.25);

          col = mix(col, uFoamColor * uLightTint, clamp(currentLine * 0.16 + edgeFoam * 0.34 + sparkle * 0.36, 0.0, 0.72));

          gl_FragColor = vec4(col, alpha);
        }
      `,
    });

    const streamMesh = new THREE.Mesh(waterGeo, this.streamMat);
    streamMesh.raycast = () => {};
    streamMesh.onBeforeRender = (renderer, scene, camera) => {
      this.streamReflector.update(renderer, scene, camera, -0.44, streamMesh, 0.004);
    };
    this.group.add(streamMesh);
  }

  private buildRiverStonesAndBambooSpout(): void {
    const stoneMat1 = createTactileMaterial({ color: '#4B575B', roughness: 0.86, metalness: 0.04 });
    const stoneMat2 = createTactileMaterial({ color: '#333F44', roughness: 0.9, metalness: 0.04 });
    const mossStoneMat = createTactileMaterial({ color: '#3A4E3C', roughness: 0.92, metalness: 0.02 });
    const rockGeo = new THREE.DodecahedronGeometry(0.48, 1);

    const rockSpecs: [number, number, number, number, number][] = [
      [-5.8, -0.32, 0.85, 1.05, 0.65],
      [-4.1, -0.42, 0.4, 0.82, 0.48],
      [-2.0, -0.36, -0.95, 1.15, 0.62],
      [-0.6, -0.46, 0.18, 0.68, 0.42],
      [1.8, -0.38, -0.9, 1.2, 0.68],
      [3.5, -0.32, 0.95, 0.96, 0.58],
      [4.7, -0.44, -0.1, 0.78, 0.46],
      [6.0, -0.28, -0.95, 1.25, 0.74],
      [-6.4, -0.26, -0.9, 1.18, 0.72],
    ];
    rockSpecs.forEach(([rx, ry, zOff, sx, sy], idx) => {
      const m = new THREE.Mesh(rockGeo, idx % 3 === 0 ? mossStoneMat : idx % 2 === 0 ? stoneMat1 : stoneMat2);
      m.position.set(rx, ry, this.getStreamCenterZ(rx) + zOff);
      m.scale.set(sx, sy, sx * 0.85);
      m.rotation.set(idx * 0.4, idx * 1.1, idx * 0.2);
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    });

    // Subtle Bamboo Water Spout (Shishi-Odoshi) trickling into the creek
    const spoutGroup = new THREE.Group();
    const spoutX = 2.95;
    const spoutZ = this.getStreamCenterZ(spoutX) - 0.85;
    spoutGroup.position.set(spoutX, -0.32, spoutZ);
    spoutGroup.rotation.y = -0.48;

    const bamMat = createTactileMaterial({ color: '#536846', roughness: 0.74 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.11, 1.2, 10), bamMat);
    post.position.set(0, 0.58, 0);
    post.castShadow = true;

    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 1.05, 10), bamMat);
    pipe.rotation.x = Math.PI * 0.42;
    pipe.position.set(0, 0.96, 0.42);
    pipe.castShadow = true;

    this.spoutWaterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color('#D4E8E0') },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        varying vec2 vUv;
        void main() {
          float tStep = floor(uTime * 12.0) / 12.0;
          float flow = 0.6 + 0.4 * sin(vUv.y * 20.0 + tStep * 12.0);
          float alpha = flow * smoothstep(0.0, 0.15, vUv.y) * 0.72;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.8, 0.88),
      new THREE.Vector3(0, 0.52, 1.16),
      new THREE.Vector3(0, -0.14, 1.32),
    ]);
    const trickle = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.032, 6, false), this.spoutWaterMat);
    trickle.userData.skipPixelOutline = true;

    this.spoutRipple = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.22, 18),
      new THREE.MeshBasicMaterial({ color: '#D4E8E0', transparent: true, opacity: 0.48, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.spoutRipple.rotation.x = -Math.PI / 2;
    this.spoutRipple.position.set(0, -0.12, 1.32);
    this.spoutRipple.userData.skipPixelOutline = true;

    spoutGroup.add(post, pipe, trickle, this.spoutRipple);
    this.group.add(spoutGroup);
  }

  /** Cozy glowing Song hanging paper lantern (燈籠) casting warm amber glow against cool teal shadows! */
  private buildHangingPaperLantern(): void {
    const postGroup = new THREE.Group();
    postGroup.position.set(-4.35, -0.02, -2.72);

    const woodMat = createTactileMaterial({ color: '#3A2D26', roughness: 0.86 });
    const darkMetalMat = createTactileMaterial({ color: '#222629', roughness: 0.6, metalness: 0.45 });

    // Slim weathered timber post & overhanging eaves arm
    const upright = new THREE.Mesh(createRoundedBox(0.16, 3.25, 0.16, 0.02, 1), woodMat);
    upright.position.set(0, 1.62, 0);
    upright.castShadow = true;

    const arm = new THREE.Mesh(createRoundedBox(1.15, 0.12, 0.14, 0.02, 1), woodMat);
    arm.position.set(0.45, 3.12, 0);
    arm.castShadow = true;

    const brace = new THREE.Mesh(createRoundedBox(0.62, 0.09, 0.09, 0.015, 1), woodMat);
    brace.position.set(0.24, 2.86, 0);
    brace.rotation.z = Math.PI * 0.25;

    const eaveRoof = new THREE.Mesh(createRoundedBox(0.75, 0.08, 0.62, 0.02, 1), darkMetalMat);
    eaveRoof.position.set(0.88, 3.22, 0);
    eaveRoof.rotation.z = -0.12;
    eaveRoof.castShadow = true;

    // Hanging lantern assembly (sways softly in the breeze!)
    this.lanternPivot = new THREE.Group();
    this.lanternPivot.position.set(0.88, 3.06, 0);

    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 6), darkMetalMat);
    cord.position.y = -0.18;

    this.lanternCoreMat = new THREE.MeshStandardMaterial({
      color: '#FFCE96',
      emissive: '#FF9138',
      emissiveIntensity: 1.95,
      roughness: 0.7,
    });
    const lanternBody = new THREE.Mesh(createRoundedBox(0.32, 0.56, 0.32, 0.03, 2), this.lanternCoreMat);
    lanternBody.position.y = -0.62;

    const capTop = new THREE.Mesh(createRoundedBox(0.38, 0.07, 0.38, 0.015, 1), darkMetalMat);
    capTop.position.y = -0.32;
    const capBot = new THREE.Mesh(createRoundedBox(0.36, 0.06, 0.36, 0.015, 1), darkMetalMat);
    capBot.position.y = -0.92;

    // Subtle dark wooden lattice ribs framing the glowing washi paper
    for (const ry of [-0.47, -0.62, -0.77]) {
      const rib = new THREE.Mesh(createRoundedBox(0.34, 0.024, 0.34, 0.005, 1), woodMat);
      rib.position.y = ry;
      this.lanternPivot.add(rib);
    }

    // Cozy warm practical lantern light pooling amber warmth across the cool slate deck & stream!
    this.lanternLight = new THREE.PointLight('#FF963D', 3.0, 9.2, 1.7);
    this.lanternLight.position.set(0, -0.65, 0.15);

    this.lanternPivot.add(cord, lanternBody, capTop, capBot, this.lanternLight);
    postGroup.add(upright, arm, brace, eaveRoof, this.lanternPivot);
    this.group.add(postGroup);
  }

  /**
   * Gnarled leaning Sakura / Mountain Blossom tree on the right-back bank with ~1,150 instanced
   * pointillist blossom flecks (breaks up into authentic hand-stippled @eddietree pixel foliage!)
   */
  private buildSakuraBlossomTree(): void {
    const treeGroup = new THREE.Group();
    const baseX = 5.35;
    const baseZ = -4.95;
    treeGroup.position.set(baseX, this.sampleTerrainY(baseX, baseZ) - 0.1, baseZ);

    const barkMat = createTactileMaterial({ color: '#382E2D', roughness: 0.94 });

    // Sculpted gnarled trunk & gracefully reaching boughs overhanging the stream
    const makeBranch = (pts: [number, number, number][], rStart: number, rEnd: number) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      const geo = new THREE.TubeGeometry(curve, 12, rStart, 7, false);
      const p = geo.attributes.position as THREE.BufferAttribute;
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i++) {
        const ringIdx = Math.floor(i / 8);
        const t = THREE.MathUtils.clamp(ringIdx / 12, 0, 1);
        const c = curve.getPointAt(t);
        v.fromBufferAttribute(p, i).sub(c);
        v.multiplyScalar(THREE.MathUtils.lerp(1, rEnd / rStart, t));
        p.setXYZ(i, c.x + v.x, c.y + v.y, c.z + v.z);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, barkMat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    treeGroup.add(
      makeBranch([[0, 0, 0], [-0.35, 1.4, 0.25], [-0.95, 2.8, 0.65], [-1.75, 4.1, 1.0]], 0.34, 0.1),
      makeBranch([[-0.55, 1.9, 0.38], [-1.6, 2.65, 1.05], [-2.75, 3.1, 1.45]], 0.17, 0.05),
      makeBranch([[-0.8, 2.4, 0.5], [0.25, 3.3, 0.8], [1.1, 3.9, 0.4]], 0.16, 0.05),
      makeBranch([[-1.1, 3.0, 0.75], [-1.95, 4.25, -0.15], [-2.65, 4.9, -0.5]], 0.13, 0.04),
    );

    // Adaptive pointillist sakura blossom cards (plumper on mobile so silhouette stays equally lush at 60fps!)
    const cardScale = IS_MOBILE_OR_TOUCH ? 1.3 : 1.1;
    const leafGeo = new THREE.PlaneGeometry(0.24 * cardScale, 0.2 * cardScale);
    const blossomMat = applyPixelCelShading(
      new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        roughness: 0.9,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),
    );

    const clusterCenters: [number, number, number, number][] = [
      [-2.55, 3.25, 1.45, 1.25],
      [-1.55, 4.05, 1.05, 1.45],
      [-0.35, 4.45, 0.75, 1.35],
      [0.85, 3.95, 0.45, 1.25],
      [-2.25, 4.75, -0.25, 1.2],
      [-0.95, 3.15, 0.55, 1.05],
      [0.25, 3.1, 1.1, 1.0],
      [-3.1, 2.85, 1.55, 0.95],
    ];

    const totalBlossoms = IS_MOBILE_OR_TOUCH ? 360 : 520;
    const blossoms = new THREE.InstancedMesh(leafGeo, blossomMat, totalBlossoms);
    blossoms.castShadow = false;
    blossoms.receiveShadow = false;
    blossoms.raycast = () => {};
    blossoms.userData.skipPixelOutline = true;

    const palette = [
      new THREE.Color('#FFF5EC'), // Sunlit warm cream petal
      new THREE.Color('#F5D8DC'), // Soft sakura blush
      new THREE.Color('#E3AEBC'), // Dusty camellia rose
      new THREE.Color('#C18BA0'), // Mid-shadow dusty mauve
      new THREE.Color('#7C677E'), // Cool purple-slate inner canopy shadow
    ];

    let seed = 8821;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    for (let i = 0; i < totalBlossoms; i++) {
      const [cx, cy, cz, rad] = clusterCenters[i % clusterCenters.length];
      // Spherical clustered puff distribution
      const u = rand() * Math.PI * 2;
      const v = Math.acos(2 * rand() - 1);
      const r = Math.pow(rand(), 0.52) * rad;
      const px = cx + r * Math.sin(v) * Math.cos(u) * 1.18;
      const py = cy + r * Math.cos(v) * 0.72;
      const pz = cz + r * Math.sin(v) * Math.sin(u) * 1.1;

      dummy.position.set(px, py, pz);
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      const sc = 0.62 + rand() * 0.85;
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      blossoms.setMatrixAt(i, dummy.matrix);

      // Paint top/sunlit outer petals warm cream & blush, underside/core cool mauve shadow!
      const heightBias = THREE.MathUtils.clamp((py - (cy - rad * 0.6)) / (rad * 1.25), 0, 1);
      const sunBias = THREE.MathUtils.clamp((px - cx) / rad * 0.35 + heightBias * 0.82 + (rand() - 0.5) * 0.25, 0, 1);
      const pIdx = Math.min(palette.length - 1, Math.floor((1 - sunBias) * palette.length));
      col.copy(palette[pIdx]);
      blossoms.setColorAt(i, col);
    }

    blossoms.instanceMatrix.needsUpdate = true;
    if (blossoms.instanceColor) blossoms.instanceColor.needsUpdate = true;
    treeGroup.add(blossoms);
    this.group.add(treeGroup);
  }

  /** Muted natural olive-jade bamboo grove rendered in ONLY 3 InstancedMesh draw calls (was 120!) */
  private buildBambooGrove(): void {
    const culmMat = createTactileMaterial({ color: '#FFFFFF', roughness: 0.78 });
    const nodeMat = createTactileMaterial({ color: '#788E68', roughness: 0.82 });
    const leafMat = applyPixelCelShading(
      new THREE.MeshStandardMaterial({ color: '#FFFFFF', roughness: 0.88, side: THREE.DoubleSide }),
    );

    const segGeo = new THREE.CylinderGeometry(0.082, 0.092, 1.02, 7);
    const ringGeo = new THREE.TorusGeometry(0.088, 0.015, 5, 8);
    const leafGeo = new THREE.PlaneGeometry(0.24, 0.15);

    const stalks: [number, number, number, number][] = [
      [-6.3, -4.9, 6, 1.05],
      [-5.6, -5.6, 7, 0.96],
      [-4.8, -5.3, 6, 0.92],
      [-5.9, -3.7, 5, 0.9],
      [-4.1, -6.1, 7, 0.9],
      [-3.1, -6.4, 6, 0.86],
      [-1.7, -6.6, 6, 0.84],
      [-6.8, -5.8, 7, 1.08],
      [-0.4, -6.8, 5, 0.82],
      [1.4, -6.6, 6, 0.84],
    ];

    const culmPalette = [new THREE.Color('#334E3C'), new THREE.Color('#456146')];
    const leafPalette = [
      new THREE.Color('#233B33'),
      new THREE.Color('#39563F'),
      new THREE.Color('#5A734E'),
      new THREE.Color('#8A9A68'),
    ];

    let seed = 3109;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const segList: { mat: THREE.Matrix4; colIdx: number }[] = [];
    const nodeList: THREE.Matrix4[] = [];
    const leafPositions: { pos: THREE.Vector3; rot: THREE.Euler; scale: number; colIdx: number }[] = [];

    const pivotDummy = new THREE.Object3D();
    const childDummy = new THREE.Object3D();
    const worldMat = new THREE.Matrix4();
    const tmpCol = new THREE.Color();

    stalks.forEach(([bx, bz, segCount, scale], idx) => {
      const baseY = this.sampleTerrainY(bx, bz) - 0.08;
      pivotDummy.position.set(bx, baseY, bz);
      pivotDummy.rotation.set((((idx * 3) % 5) - 2) * 0.025, idx * 1.1, ((idx % 5) - 2) * 0.032 - 0.02);
      pivotDummy.scale.setScalar(1);
      pivotDummy.updateMatrix();

      for (let s = 0; s < segCount; s++) {
        const taper = 1 - s * 0.065;
        childDummy.position.set(0, s * 0.98 + 0.49, 0);
        childDummy.rotation.set(0, 0, 0);
        childDummy.scale.set(taper * scale, 1, taper * scale);
        childDummy.updateMatrix();
        worldMat.multiplyMatrices(pivotDummy.matrix, childDummy.matrix);
        segList.push({ mat: worldMat.clone(), colIdx: idx % 2 });

        childDummy.position.set(0, (s + 1) * 0.98, 0);
        childDummy.rotation.set(Math.PI / 2, 0, 0);
        childDummy.scale.setScalar(taper * scale);
        childDummy.updateMatrix();
        worldMat.multiplyMatrices(pivotDummy.matrix, childDummy.matrix);
        nodeList.push(worldMat.clone());

        if (s >= 2) {
          const flecks = s >= 4 ? 10 : 6;
          for (let f = 0; f < flecks; f++) {
            const ang = rand() * Math.PI * 2;
            const r = 0.14 + rand() * 0.72 * scale;
            const ly = (s + 0.55 + (rand() - 0.5) * 0.65) * 0.98;
            leafPositions.push({
              pos: new THREE.Vector3(bx + Math.cos(ang) * r, baseY + ly, bz + Math.sin(ang) * r),
              rot: new THREE.Euler(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI),
              scale: (0.8 + rand() * 0.65) * scale,
              colIdx: Math.min(3, Math.floor((s / segCount) * 3.1 + rand() * 0.9)),
            });
          }
        }
      }
    });

    const culmInst = new THREE.InstancedMesh(segGeo, culmMat, segList.length);
    culmInst.castShadow = true;
    culmInst.receiveShadow = true;
    segList.forEach((s, i) => {
      culmInst.setMatrixAt(i, s.mat);
      culmInst.setColorAt(i, culmPalette[s.colIdx]);
    });
    culmInst.instanceMatrix.needsUpdate = true;
    if (culmInst.instanceColor) culmInst.instanceColor.needsUpdate = true;

    const nodeInst = new THREE.InstancedMesh(ringGeo, nodeMat, nodeList.length);
    nodeList.forEach((m, i) => nodeInst.setMatrixAt(i, m));
    nodeInst.instanceMatrix.needsUpdate = true;

    const bambooLeaves = new THREE.InstancedMesh(leafGeo, leafMat, leafPositions.length);
    bambooLeaves.castShadow = false;
    bambooLeaves.receiveShadow = false;
    bambooLeaves.raycast = () => {};
    bambooLeaves.userData.skipPixelOutline = true;

    const dummy = new THREE.Object3D();
    leafPositions.forEach((lp, i) => {
      dummy.position.copy(lp.pos);
      dummy.rotation.copy(lp.rot);
      dummy.scale.setScalar(lp.scale);
      dummy.updateMatrix();
      bambooLeaves.setMatrixAt(i, dummy.matrix);
      tmpCol.copy(leafPalette[lp.colIdx]);
      bambooLeaves.setColorAt(i, tmpCol);
    });
    bambooLeaves.instanceMatrix.needsUpdate = true;
    if (bambooLeaves.instanceColor) bambooLeaves.instanceColor.needsUpdate = true;

    this.group.add(culmInst, nodeInst, bambooLeaves);
  }

  /**
   * 820 Slender Muted Olive/Straw Grass Blades (soft 1-direction breeze)
   * + 1,350 Pointillist Moss Shrubs & Creamy White Wildflower Cloud Clusters (like smoke.jpg!)
   */
  private buildPointillistGrassAndBrush(): void {
    const bladeGeo = new THREE.PlaneGeometry(0.085, 0.58, 1, 3);
    const bPos = bladeGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bPos.count; i++) {
      const y = bPos.getY(i) + 0.29;
      const t = y / 0.58;
      bPos.setY(i, y);
      bPos.setX(i, bPos.getX(i) * (1 - t * 0.88));
      bPos.setZ(i, t * t * 0.13);
    }
    bladeGeo.computeVertexNormals();

    this.grassMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: {
        uTime: { value: 0 },
        uRootColor: { value: new THREE.Color('#203335') },   // Cool slate-teal shadow root
        uMidColor: { value: new THREE.Color('#475E44') },    // Muted painterly olive
        uTipColor: { value: new THREE.Color('#9AA370') },    // Warm sunlit straw-sage tip
        uLightTint: { value: new THREE.Color('#FFFFFF') },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        varying float vHeight;
        varying float vShade;
        void main() {
          vHeight = clamp(position.y / 0.58, 0.0, 1.0);
          vec4 worldBase = modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          vec4 worldPos = modelMatrix * instanceMatrix * vec4(position, 1.0);

          // Soft, unified 12fps world-space breeze pushing ALL blades gently in ONE direction!
          float tStep = floor(uTime * 12.0) / 12.0;
          vec2 windDir = normalize(vec2(1.0, 0.22));
          float travelWave = sin(tStep * 0.95 - dot(worldBase.xz, windDir) * 0.32);
          float gentleGust = (0.56 + 0.44 * travelWave) * 0.095;
          worldPos.xz += windDir * gentleGust * vHeight * vHeight;
          worldPos.y -= gentleGust * 0.2 * vHeight * vHeight;

          vShade = 0.78 + 0.28 * sin(worldBase.x * 0.65 + worldBase.z * 0.8);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uRootColor;
        uniform vec3 uMidColor;
        uniform vec3 uTipColor;
        uniform vec3 uLightTint;
        varying float vHeight;
        varying float vShade;
        void main() {
          vec3 col = vHeight < 0.5
            ? mix(uRootColor, uMidColor, vHeight * 2.0)
            : mix(uMidColor, uTipColor, (vHeight - 0.5) * 2.0);
          col *= vShade * uLightTint;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const bladeCount = IS_MOBILE_OR_TOUCH ? 340 : 600;
    const grassInst = new THREE.InstancedMesh(bladeGeo, this.grassMat, bladeCount);
    const dummy = new THREE.Object3D();

    let seed = 4201;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const halfW = this.slabW * 0.48;
    const minZ = this.slabCenterZ - this.slabD * 0.47;
    const maxZ = this.slabCenterZ + this.slabD * 0.46;

    let placed = 0;
    let attempts = 0;
    while (placed < bladeCount && attempts < 4000) {
      attempts++;
      const gx = (rand() - 0.5) * 2 * halfW;
      const gz = minZ + rand() * (maxZ - minZ);

      // Keep off the cedar workshop deck and out of stream center
      if (Math.abs(gx) < 4.65 && gz > -3.0 && gz < 3.4) continue;
      const distStream = Math.abs(gz - this.getStreamCenterZ(gx));
      if (distStream < 1.24) continue;

      const gy = this.sampleTerrainY(gx, gz);
      dummy.position.set(gx, gy - 0.04, gz);
      dummy.rotation.set((rand() - 0.5) * 0.22, rand() * Math.PI * 2, (rand() - 0.5) * 0.22);
      const sc = 0.68 + rand() * 0.82;
      dummy.scale.set(sc, sc * (0.8 + rand() * 0.55), sc);
      dummy.updateMatrix();
      grassInst.setMatrixAt(placed, dummy.matrix);
      placed++;
    }
    grassInst.count = placed;
    grassInst.instanceMatrix.needsUpdate = true;
    grassInst.raycast = () => {};
    grassInst.userData.skipPixelOutline = true;
    this.group.add(grassInst);

    // Adaptive pointillist moss bushes & creamy wildflower clouds (baked palette shadows -> zero shadow-map cost!)
    const stippleScale = IS_MOBILE_OR_TOUCH ? 1.32 : 1.12;
    const stippleGeo = new THREE.PlaneGeometry(0.18 * stippleScale, 0.16 * stippleScale);
    const stippleMat = applyPixelCelShading(
      new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        roughness: 0.92,
        metalness: 0.0,
        side: THREE.DoubleSide,
      }),
    );

    const bushPalette = [
      new THREE.Color('#213638'), // Cool slate-blue shadow bush
      new THREE.Color('#344A3D'), // Muted forest shadow
      new THREE.Color('#4E6445'), // Warm olive foliage
      new THREE.Color('#7C895B'), // Sunlit dry sage
      new THREE.Color('#B8B288'), // Sun-kissed straw fleck
    ];
    const flowerCloudPalette = [
      new THREE.Color('#FFF8EE'), // Creamy white meadow flower (smoke.jpg)
      new THREE.Color('#F2E5D9'), // Warm ivory petal
      new THREE.Color('#E8C5CE'), // Dusty blush camellia
      new THREE.Color('#C9B9BC'), // Soft cool-shadow white blossom
      new THREE.Color('#97A08E'), // Cool sage stem-shadow
    ];

    // Curated shrub & wildflower mound centers hugging banks, rocks, deck edges & corners
    const mounds: { x: number; z: number; rad: number; h: number; isFlower: boolean }[] = [
      { x: -5.4, z: -2.2, rad: 1.35, h: 0.85, isFlower: true },
      { x: -6.2, z: -0.4, rad: 1.2, h: 0.72, isFlower: false },
      { x: -5.5, z: -5.6, rad: 1.55, h: 1.05, isFlower: false },
      { x: -3.4, z: -6.1, rad: 1.4, h: 0.9, isFlower: true },
      { x: -1.4, z: -6.3, rad: 1.25, h: 0.8, isFlower: false },
      { x: 0.8, z: -6.4, rad: 1.35, h: 0.85, isFlower: true },
      { x: 3.1, z: -6.0, rad: 1.45, h: 0.95, isFlower: false },
      { x: 5.2, z: -2.3, rad: 1.3, h: 0.85, isFlower: true },
      { x: 6.1, z: -0.3, rad: 1.15, h: 0.7, isFlower: false },
      { x: 5.4, z: 1.6, rad: 1.1, h: 0.65, isFlower: true },
      { x: -5.4, z: 1.7, rad: 1.05, h: 0.62, isFlower: false },
      { x: -2.8, z: -3.2, rad: 0.85, h: 0.55, isFlower: true },
      { x: 3.8, z: -3.3, rad: 0.9, h: 0.55, isFlower: true },
    ];

    const totalStipples = IS_MOBILE_OR_TOUCH ? 460 : 840;
    const stipples = new THREE.InstancedMesh(stippleGeo, stippleMat, totalStipples);
    stipples.castShadow = false;
    stipples.receiveShadow = false;
    stipples.raycast = () => {};
    stipples.userData.skipPixelOutline = true;

    const tmpCol = new THREE.Color();
    for (let i = 0; i < totalStipples; i++) {
      const m = mounds[i % mounds.length];
      const ang = rand() * Math.PI * 2;
      const dist = Math.pow(rand(), 0.58) * m.rad;
      const sx = THREE.MathUtils.clamp(m.x + Math.cos(ang) * dist, -halfW, halfW);
      const sz = THREE.MathUtils.clamp(m.z + Math.sin(ang) * dist, minZ, maxZ);
      const baseY = this.sampleTerrainY(sx, sz);
      const domeH = (1 - dist / m.rad) * m.h;
      const sy = baseY + 0.08 + rand() * domeH;

      dummy.position.set(sx, sy, sz);
      dummy.rotation.set(rand() * Math.PI, rand() * Math.PI, rand() * Math.PI);
      const sc = 0.65 + rand() * 0.92;
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      stipples.setMatrixAt(i, dummy.matrix);

      const pal = m.isFlower && rand() < 0.68 ? flowerCloudPalette : bushPalette;
      const shadeT = THREE.MathUtils.clamp((sy - baseY) / Math.max(0.2, m.h) + (rand() - 0.5) * 0.35, 0, 1);
      const idx = m.isFlower && pal === flowerCloudPalette
        ? Math.min(pal.length - 1, Math.floor((1 - shadeT) * pal.length))
        : Math.min(pal.length - 1, Math.floor(shadeT * pal.length));
      tmpCol.copy(pal[idx]);
      stipples.setColorAt(i, tmpCol);
    }
    stipples.instanceMatrix.needsUpdate = true;
    if (stipples.instanceColor) stipples.instanceColor.needsUpdate = true;
    this.group.add(stipples);
  }

  /** Crisp 1px-scale floating sakura petals & warm specks in ONE single InstancedMesh draw call! */
  private buildDriftingPetals(): void {
    const colors = [
      new THREE.Color('#FFF5EB'),
      new THREE.Color('#F3CCD6'),
      new THREE.Color('#E4B2C2'),
      new THREE.Color('#FFD7A0'),
    ];
    const petalCount = IS_MOBILE_OR_TOUCH ? 24 : 36;
    const geo = new THREE.PlaneGeometry(0.08, 0.07);
    const mat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', side: THREE.DoubleSide });
    this.petalInst = new THREE.InstancedMesh(geo, mat, petalCount);
    this.petalInst.raycast = () => {};
    this.petalInst.userData.skipPixelOutline = true;

    this.petals = [];
    for (let i = 0; i < petalCount; i++) {
      const bx = (Math.random() - 0.5) * 16.5;
      const bz = -1.2 - Math.random() * 7.2;
      const y = 0.2 + Math.random() * 5.8;
      const sc = 0.6 + Math.random() * 0.7;
      this.petals.push({
        baseX: bx,
        baseZ: bz,
        y,
        scale: sc,
        speedY: 0.14 + Math.random() * 0.18,
        phase: Math.random() * Math.PI * 2,
        rx: Math.random() * Math.PI,
        ry: Math.random() * Math.PI,
        rz: Math.random() * Math.PI,
        rotVel: new THREE.Vector3(
          (Math.random() - 0.5) * 2.2,
          (Math.random() - 0.5) * 2.6,
          (Math.random() - 0.5) * 2.2,
        ),
      });
      this.petalDummy.position.set(bx, y, bz);
      this.petalDummy.scale.setScalar(sc);
      this.petalDummy.updateMatrix();
      this.petalInst.setMatrixAt(i, this.petalDummy.matrix);
      this.petalInst.setColorAt(i, colors[i % colors.length]);
    }
    this.petalInst.instanceMatrix.needsUpdate = true;
    if (this.petalInst.instanceColor) this.petalInst.instanceColor.needsUpdate = true;
    this.group.add(this.petalInst);
  }

  public setThemeAndMood(theme: ThemeId, mood: AtmosphereMood): void {
    const isLight = !getPalette(theme).isDark;
    if (mood === 'kiln') {
      this.targetMoodTint.set('#C98862');
      if (this.lanternLight) this.lanternLight.intensity = 3.8;
    } else if (mood === 'gallery') {
      this.targetMoodTint.set('#96B0AC');
      if (this.lanternLight) this.lanternLight.intensity = 3.4;
    } else {
      this.targetMoodTint.set(isLight ? '#E2EBE4' : '#96B2B0');
      if (this.lanternLight) this.lanternLight.intensity = isLight ? 3.0 : 3.6;
    }
  }

  public update(dt: number, elapsed: number): void {
    this.moodTint.lerp(this.targetMoodTint, 1 - Math.exp(-3.2 * dt));
    this.streamMat.uniforms.uTime.value = elapsed;
    this.streamMat.uniforms.uLightTint.value.copy(this.moodTint);
    this.spoutWaterMat.uniforms.uTime.value = elapsed;
    this.grassMat.uniforms.uTime.value = elapsed;
    this.grassMat.uniforms.uLightTint.value.copy(this.moodTint);

    // Gentle candle-like lantern sway & warm flicker
    if (this.lanternPivot) {
      this.lanternPivot.rotation.z = Math.sin(elapsed * 1.15) * 0.045;
      this.lanternPivot.rotation.x = Math.cos(elapsed * 0.85) * 0.025;
      const flicker = 0.94 + Math.sin(elapsed * 6.5) * 0.04 + Math.cos(elapsed * 11.3) * 0.02;
      this.lanternCoreMat.emissiveIntensity = 1.9 * flicker;
    }

    // Gentle bamboo water-spout splash ripple
    const rp = (elapsed * 1.5) % 1;
    this.spoutRipple.scale.setScalar(0.5 + rp * 1.8);
    (this.spoutRipple.material as THREE.MeshBasicMaterial).opacity = (1 - rp) * 0.48;

    // Update instanced 1px drifting blossom petals at 15fps (matches pixel-art cadence & saves CPU!)
    this.petalUpdateAccum += dt;
    if (this.petalUpdateAccum >= 0.066) {
      const stepDt = this.petalUpdateAccum;
      this.petalUpdateAccum = 0;
      for (let i = 0; i < this.petals.length; i++) {
        const p = this.petals[i];
        p.y -= p.speedY * stepDt;
        if (p.y < -0.5) p.y = 5.4 + Math.random() * 1.2;
        p.rx += p.rotVel.x * stepDt;
        p.ry += p.rotVel.y * stepDt;
        p.rz += p.rotVel.z * stepDt;
        this.petalDummy.position.set(
          p.baseX + Math.sin(elapsed * 0.55 + p.phase) * 1.2 + ((elapsed * 0.22 + p.phase) % 3) * 0.28,
          p.y,
          p.baseZ + Math.cos(elapsed * 0.45 + p.phase) * 0.55,
        );
        this.petalDummy.rotation.set(p.rx, p.ry, p.rz);
        this.petalDummy.scale.setScalar(p.scale);
        this.petalDummy.updateMatrix();
        this.petalInst.setMatrixAt(i, this.petalDummy.matrix);
      }
      this.petalInst.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.streamReflector?.dispose();
    this.group.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}
