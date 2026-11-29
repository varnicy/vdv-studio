import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

function makeBloomRT(w: number, h: number): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
    type: THREE.HalfFloatType,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });
}

/**
 * Linear HDR cinema post-processing pipeline (adapted from WaterThreeJS/Post.js, MIT):
 * 1. Soft-knee luminance bright-pass (catches ONLY HDR sun, water glints & warm lanterns)
 * 2. Multi-pass separable half-resolution Gaussian bloom blur with subtle anamorphic horizontal spread
 * 3. ACES Filmic tone-mapping, gentle contrast/saturation grade, subtle vignette & exact sRGB encoding
 */
export class FilmPost {
  private renderer: THREE.WebGLRenderer;
  private quad: FullScreenQuad;
  private brightRT: THREE.WebGLRenderTarget;
  private blurA: THREE.WebGLRenderTarget;
  private blurB: THREE.WebGLRenderTarget;

  public brightMat: THREE.ShaderMaterial;
  public blurMat: THREE.ShaderMaterial;
  public compositeMat: THREE.ShaderMaterial;

  constructor(renderer: THREE.WebGLRenderer, width: number, height: number) {
    this.renderer = renderer;
    this.quad = new FullScreenQuad();

    const bw = Math.max(1, width >> 1);
    const bh = Math.max(1, height >> 1);
    this.brightRT = makeBloomRT(bw, bh);
    this.blurA = makeBloomRT(bw, bh);
    this.blurB = makeBloomRT(bw, bh);

    this.brightMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uThreshold: { value: 1.28 },
        uKnee: { value: 0.85 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tDiffuse;
        uniform float uThreshold;
        uniform float uKnee;
        void main() {
          vec3 c = max(texture2D(tDiffuse, vUv).rgb, vec3(0.0));
          // Clamp extreme HDR sun spikes so bloom never turns into harsh blobs
          c = min(c, vec3(8.0));
          float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float k = smoothstep(uThreshold, uThreshold + uKnee, lum);
          gl_FragColor = vec4(c * k, 1.0);
        }
      `,
    });

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        uDir: { value: new THREE.Vector2(1, 0) },
        uTexel: { value: new THREE.Vector2(1 / bw, 1 / bh) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tDiffuse;
        uniform vec2 uDir;
        uniform vec2 uTexel;
        void main() {
          vec2 o = uDir * uTexel;
          vec3 sum = texture2D(tDiffuse, vUv).rgb * 0.227027;
          sum += texture2D(tDiffuse, vUv + o * 1.3846).rgb * 0.316216;
          sum += texture2D(tDiffuse, vUv - o * 1.3846).rgb * 0.316216;
          sum += texture2D(tDiffuse, vUv + o * 3.2308).rgb * 0.070270;
          sum += texture2D(tDiffuse, vUv - o * 3.2308).rgb * 0.070270;
          gl_FragColor = vec4(sum, 1.0);
        }
      `,
    });

    this.compositeMat = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null },
        tBloom: { value: null },
        uBloom: { value: 0.38 },
        uExposure: { value: 1.02 },
        uSaturation: { value: 1.08 },
        uContrast: { value: 1.03 },
        uVignette: { value: 0.14 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        varying vec2 vUv;
        uniform sampler2D tScene;
        uniform sampler2D tBloom;
        uniform float uBloom;
        uniform float uExposure;
        uniform float uSaturation;
        uniform float uContrast;
        uniform float uVignette;

        vec3 aces(vec3 x) {
          const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
          return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
        }

        vec3 toSRGB(vec3 c) {
          return mix(
            c * 12.92,
            1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055,
            step(vec3(0.0031308), c)
          );
        }

        void main() {
          vec3 col = max(texture2D(tScene, vUv).rgb, vec3(0.0));
          col += texture2D(tBloom, vUv).rgb * uBloom;
          col *= uExposure;
          col = aces(col);

          // Subtle film saturation & contrast polish
          float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
          col = mix(vec3(luma), col, uSaturation);
          col = clamp((col - 0.5) * uContrast + 0.5, 0.0, 1.0);

          // Gentle cinematic edge vignette
          vec2 q = vUv - 0.5;
          col *= 1.0 - dot(q, q) * uVignette * 2.2;

          gl_FragColor = vec4(toSRGB(clamp(col, 0.0, 1.0)), 1.0);
        }
      `,
    });
  }

  public setSize(width: number, height: number): void {
    const bw = Math.max(1, width >> 1);
    const bh = Math.max(1, height >> 1);
    this.brightRT.setSize(bw, bh);
    this.blurA.setSize(bw, bh);
    this.blurB.setSize(bw, bh);
    this.blurMat.uniforms.uTexel.value.set(1 / bw, 1 / bh);
  }

  public render(hdrRT: THREE.WebGLRenderTarget): void {
    const r = this.renderer;

    // 1. Bright-pass extract into half-res buffer
    this.brightMat.uniforms.tDiffuse.value = hdrRT.texture;
    this.quad.material = this.brightMat;
    r.setRenderTarget(this.brightRT);
    this.quad.render(r);

    // 2. Two-iteration separable Gaussian blur (wider horizontal spread for subtle water-glint sheen)
    this.quad.material = this.blurMat;
    let src = this.brightRT;
    for (let pass = 0; pass < 2; pass++) {
      const stepScale = pass === 0 ? 1.25 : 2.35;
      this.blurMat.uniforms.tDiffuse.value = src.texture;
      this.blurMat.uniforms.uDir.value.set(stepScale * 1.28, 0);
      r.setRenderTarget(this.blurA);
      this.quad.render(r);

      this.blurMat.uniforms.tDiffuse.value = this.blurA.texture;
      this.blurMat.uniforms.uDir.value.set(0, stepScale);
      r.setRenderTarget(this.blurB);
      this.quad.render(r);
      src = this.blurB;
    }

    // 3. Final ACES filmic composite directly to screen
    this.compositeMat.uniforms.tScene.value = hdrRT.texture;
    this.compositeMat.uniforms.tBloom.value = this.blurB.texture;
    this.quad.material = this.compositeMat;
    r.setRenderTarget(null);
    this.quad.render(r);
  }

  public dispose(): void {
    this.brightRT.dispose();
    this.blurA.dispose();
    this.blurB.dispose();
    this.brightMat.dispose();
    this.blurMat.dispose();
    this.compositeMat.dispose();
    this.quad.dispose();
  }
}
