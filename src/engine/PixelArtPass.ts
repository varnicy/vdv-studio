import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * Ultra-fast, zero-EffectComposer single-pass Pixel-Art Renderer:
 * - Renders 3D scene directly into a tiny NearestFilter low-res target (~400×250, 10x fewer fragments than 1280×800!)
 * - Blits straight to the screen canvas in ONE fragment pass with built-in filmic tone mapping,
 *   linear->sRGB, @eddietree cool-teal/warm-cream split-tone grading, 4x4 ordered Bayer dithering,
 *   optional 1px depth silhouettes & bevel highlights (CEL mode), and soft vignette.
 * - Zero HalfFloatType 1280×800 ping-pong buffers, zero OutputPass, zero UnrealBloomPass overhead!
 */
export class PixelArtDirectRenderer {
  public pixelSize = 3.0;
  public normalEdgeStrength = 0.0;
  public depthEdgeStrength = 0.0;
  public mode = 0; // 0 = DIORAMA, 1 = LO-FI, 2 = CEL/INK, 3 = CLEAN
  public vignette = 0.22;

  private cssSize = new THREE.Vector2(1280, 800);
  private renderResolution = new THREE.Vector2(400, 250);
  private beautyRenderTarget: THREE.WebGLRenderTarget;
  private normalRenderTarget: THREE.WebGLRenderTarget;
  private normalMaterial: THREE.MeshNormalMaterial;
  private compositeMaterial: THREE.ShaderMaterial;
  private fsQuad: FullScreenQuad;
  private hiddenForNormals: THREE.Object3D[] = [];
  private savedClearColor = new THREE.Color();

  constructor(renderer: THREE.WebGLRenderer) {
    const supportsHalfFloatFbo =
      (renderer.capabilities.isWebGL2 && renderer.extensions.has('EXT_color_buffer_float')) ||
      renderer.extensions.has('EXT_color_buffer_half_float');

    this.beautyRenderTarget = new THREE.WebGLRenderTarget(400, 250, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      type: supportsHalfFloatFbo ? THREE.HalfFloatType : THREE.UnsignedByteType,
    });
    this.beautyRenderTarget.depthTexture = new THREE.DepthTexture(400, 250);

    this.normalRenderTarget = new THREE.WebGLRenderTarget(400, 250, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      type: THREE.UnsignedByteType,
    });

    this.normalMaterial = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    this.compositeMaterial = this.createCompositeMaterial();
    this.fsQuad = new FullScreenQuad(this.compositeMaterial);
  }

  public setCssSize(cssWidth: number, cssHeight: number): void {
    this.cssSize.set(Math.max(1, cssWidth), Math.max(1, cssHeight));
    this.updateTargets();
  }

  public setPixelSize(pixelSize: number): void {
    this.pixelSize = Math.max(1, pixelSize);
    this.updateTargets();
  }

  public setEdgeStrengths(depthEdge: number, normalEdge: number): void {
    this.depthEdgeStrength = depthEdge;
    this.normalEdgeStrength = normalEdge;
  }

  public getRenderResolution(): THREE.Vector2 {
    return this.renderResolution;
  }

  private updateTargets(): void {
    const w = Math.max(64, Math.floor(this.cssSize.x / Math.max(1, this.pixelSize)));
    const h = Math.max(64, Math.floor(this.cssSize.y / Math.max(1, this.pixelSize)));
    if (this.renderResolution.x === w && this.renderResolution.y === h) return;

    this.renderResolution.set(w, h);
    this.beautyRenderTarget.setSize(w, h);
    this.normalRenderTarget.setSize(w, h);
    this.compositeMaterial.uniforms.uResolution.value.set(w, h, 1 / w, 1 / h);
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    exposure: number,
  ): void {
    // CLEAN mode: 1 direct native render to screen, zero offscreen passes!
    if (this.mode === 3 || this.pixelSize <= 1.05) {
      renderer.setRenderTarget(null);
      renderer.render(scene, camera);
      return;
    }

    // 1. Native low-res pixel-art beauty render (~400x250 = tiny GPU footprint!)
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.beautyRenderTarget);
    renderer.render(scene, camera);

    // 2. Normal + Depth pass ONLY when CEL outlines are active
    const wantsEdges = this.depthEdgeStrength > 0.001 || this.normalEdgeStrength > 0.001;
    if (wantsEdges) {
      this.hiddenForNormals.length = 0;
      scene.traverse((obj) => {
        if (obj.visible && obj.userData?.skipPixelOutline) {
          obj.visible = false;
          this.hiddenForNormals.push(obj);
        }
      });

      const prevBg = scene.background;
      const prevOverride = scene.overrideMaterial;
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      renderer.getClearColor(this.savedClearColor);
      const prevClearAlpha = renderer.getClearAlpha();

      scene.background = null;
      scene.overrideMaterial = this.normalMaterial;
      renderer.shadowMap.autoUpdate = false;

      renderer.setRenderTarget(this.normalRenderTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, camera);

      renderer.setClearColor(this.savedClearColor, prevClearAlpha);
      scene.overrideMaterial = prevOverride;
      scene.background = prevBg;
      renderer.shadowMap.autoUpdate = prevShadowAuto;

      for (const obj of this.hiddenForNormals) {
        obj.visible = true;
      }
      this.hiddenForNormals.length = 0;
    }
    renderer.autoClear = prevAutoClear;

    // 3. Single combined screen blit: optional outlines + filmic tone map + sRGB + @eddietree Bayer grading!
    const u = this.compositeMaterial.uniforms;
    u.tDiffuse.value = this.beautyRenderTarget.texture;
    u.tDepth.value = this.beautyRenderTarget.depthTexture;
    u.tNormal.value = this.normalRenderTarget.texture;
    u.uDepthEdgeStrength.value = this.depthEdgeStrength;
    u.uNormalEdgeStrength.value = this.normalEdgeStrength;
    u.uCameraNear.value = camera.near;
    u.uCameraFar.value = camera.far;
    u.uMode.value = this.mode;
    u.uExposure.value = exposure;
    u.uVignette.value = this.vignette;

    renderer.setRenderTarget(null);
    this.fsQuad.render(renderer);
  }

  private createCompositeMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: null },
        tNormal: { value: null },
        uResolution: { value: new THREE.Vector4(400, 250, 1 / 400, 1 / 250) },
        uDepthEdgeStrength: { value: 0.0 },
        uNormalEdgeStrength: { value: 0.0 },
        uCameraNear: { value: 0.5 },
        uCameraFar: { value: 160.0 },
        uMode: { value: 0 },
        uExposure: { value: 0.96 },
        uVignette: { value: 0.22 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform sampler2D tNormal;
        uniform vec4 uResolution;
        uniform float uDepthEdgeStrength;
        uniform float uNormalEdgeStrength;
        uniform float uCameraNear;
        uniform float uCameraFar;
        uniform float uMode;
        uniform float uExposure;
        uniform float uVignette;
        varying vec2 vUv;

        float linearizeDepth(float d) {
          float z = d * 2.0 - 1.0;
          return (2.0 * uCameraNear * uCameraFar) / max(0.0001, (uCameraFar + uCameraNear - z * (uCameraFar - uCameraNear)));
        }

        float getLinearDepth(vec2 baseUv, int x, int y) {
          return linearizeDepth(texture2D(tDepth, baseUv + vec2(float(x), float(y)) * uResolution.zw).r);
        }

        vec4 getNormalSample(vec2 baseUv, int x, int y) {
          return texture2D(tNormal, baseUv + vec2(float(x), float(y)) * uResolution.zw);
        }

        float depthEdgeIndicator(vec2 baseUv, float centerZ) {
          float diff = 0.0;
          diff += max(0.0, getLinearDepth(baseUv,  1,  0) - centerZ);
          diff += max(0.0, getLinearDepth(baseUv, -1,  0) - centerZ);
          diff += max(0.0, getLinearDepth(baseUv,  0,  1) - centerZ);
          diff += max(0.0, getLinearDepth(baseUv,  0, -1) - centerZ);
          return smoothstep(0.045, 0.095, diff / max(1.0, centerZ));
        }

        float neighborNormalEdge(vec2 baseUv, int x, int y, float centerZ, vec3 centerN) {
          vec4 nSample = getNormalSample(baseUv, x, y);
          if (nSample.a < 0.5) return 0.0;
          float nZ = getLinearDepth(baseUv, x, y);
          vec3 neighborN = normalize(nSample.rgb * 2.0 - 1.0);
          vec3 bias = normalize(vec3(0.72, 1.0, 0.55));
          float normalIndicator = smoothstep(-0.01, 0.04, dot(centerN - neighborN, bias));
          float depthIndicator = step(-0.08 * max(1.0, centerZ * 0.12), nZ - centerZ);
          return clamp(1.0 - dot(centerN, neighborN), 0.0, 1.0) * depthIndicator * normalIndicator;
        }

        float normalEdgeIndicator(vec2 baseUv, float centerZ, vec3 centerN) {
          float ind = 0.0;
          ind += neighborNormalEdge(baseUv,  0, -1, centerZ, centerN);
          ind += neighborNormalEdge(baseUv,  0,  1, centerZ, centerN);
          ind += neighborNormalEdge(baseUv, -1,  0, centerZ, centerN);
          ind += neighborNormalEdge(baseUv,  1,  0, centerZ, centerN);
          return step(0.18, ind);
        }

        // Fast smooth filmic tone curve (Khronos PBR Neutral / soft AgX rolloff — preserves lush colors!)
        vec3 filmicToneMap(vec3 color) {
          float startCompression = 0.8 - 0.04;
          float desaturation = 0.15;
          float x = min(color.r, min(color.g, color.b));
          float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
          color -= offset;
          float peak = max(color.r, max(color.g, color.b));
          if (peak < startCompression) return color;
          float d = 1.0 - startCompression;
          float newPeak = 1.0 - d * d / (peak + d - startCompression);
          color *= newPeak / peak;
          float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
          return mix(color, vec3(newPeak), g);
        }

        vec3 linearToSrgb(vec3 c) {
          return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
        }

        float bayer2(vec2 a) {
          a = mod(floor(a), 2.0);
          return fract(dot(a, vec2(0.5, a.y * 0.75)));
        }

        float bayer4(vec2 p) {
          return (bayer2(floor(p) * 0.5) * 0.25 + bayer2(p)) - 0.46875;
        }

        float luma(vec3 c) {
          return dot(c, vec3(0.299, 0.587, 0.114));
        }

        void main() {
          vec2 cellCoord = floor(vUv * uResolution.xy);
          vec2 pixUv = (cellCoord + 0.5) * uResolution.zw;
          vec3 col = texture2D(tDiffuse, pixUv).rgb;

          // Optional 1px outlines & convex bevel highlights (CEL/INK mode only!)
          if (uDepthEdgeStrength > 0.001 || uNormalEdgeStrength > 0.001) {
            vec4 nCenter = getNormalSample(pixUv, 0, 0);
            if (nCenter.a > 0.5) {
              float centerZ = getLinearDepth(pixUv, 0, 0);
              vec3 centerN = normalize(nCenter.rgb * 2.0 - 1.0);
              float distFade = 1.0 - smoothstep(18.0, 42.0, centerZ);
              float dei = uDepthEdgeStrength > 0.001 ? depthEdgeIndicator(pixUv, centerZ) * distFade : 0.0;
              float nei = uNormalEdgeStrength > 0.001 ? normalEdgeIndicator(pixUv, centerZ, centerN) * distFade : 0.0;

              if (dei > 0.05) {
                vec3 inkOutline = col * 0.28 + vec3(0.008, 0.014, 0.022);
                col = mix(col, inkOutline, dei * uDepthEdgeStrength);
              } else if (nei > 0.5) {
                col = col * (1.0 + uNormalEdgeStrength * 0.72) + vec3(0.032, 0.028, 0.018) * uNormalEdgeStrength;
              }
            }
          }

          // Filmic tone mapping + sRGB conversion in ONE pass
          col = linearToSrgb(filmicToneMap(col * uExposure));

          int mode = int(uMode + 0.5);
          // Signature @eddietree moody split-tone: quiet lifted slate-teal shadows -> creamy warm sunlit highlights
          float lum = luma(col);
          vec3 shadowTone = vec3(0.90, 0.99, 1.07);
          vec3 highlightTone = vec3(1.06, 1.01, 0.92);
          col *= mix(shadowTone, highlightTone, smoothstep(0.14, 0.78, lum));
          col = max(col, vec3(0.055, 0.082, 0.090) * (1.0 - smoothstep(0.0, 0.18, lum)) + col * 0.88);

          // Crisp 4x4 ordered Bayer dithering on the exact pixel-art grid
          float dither = bayer4(cellCoord);
          float levels = mode == 1 ? 15.0 : (mode == 2 ? 20.0 : 28.0);
          float ditherAmt = mode == 1 ? 0.82 : (mode == 2 ? 0.70 : 0.62);
          col = floor(col * levels + 0.5 + dither * ditherAmt) / levels;

          float sat = mode == 2 ? 1.06 : 0.95;
          col = mix(vec3(luma(col)), col, sat);

          // Subtle pixel-aligned vignette
          float dist = length(pixUv - 0.5);
          float vigAmt = uVignette * 0.34;
          float vig = smoothstep(0.98, 0.34, dist * (1.0 + vigAmt * 0.75));
          col *= mix(1.0 - vigAmt, 1.0, vig);

          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
    });
  }

  public dispose(): void {
    this.beautyRenderTarget.dispose();
    this.normalRenderTarget.dispose();
    this.normalMaterial.dispose();
    this.compositeMaterial.dispose();
    this.fsQuad.dispose();
  }
}
