import * as THREE from 'three';
import { IS_MOBILE_OR_TOUCH } from './perf';

let isRenderingPixelReflection = false;

/**
 * Lightweight, zero-blur NearestFilter planar reflection pass for crisp hi-bit pixel reflections
 * (flowing mountain stream, lacquered tea stand, studio surfaces).
 * Throttled to 12fps (desktop) / 8fps (mobile) to match our 12fps pixel ripple cadence while cutting GPU cost by 5x!
 */
export class PixelPlanarReflection {
  public readonly renderTarget: THREE.WebGLRenderTarget;
  public readonly textureMatrix = new THREE.Matrix4();
  public readonly resolution: THREE.Vector2;

  private readonly minIntervalMs: number;
  private lastRenderTime = 0;
  private readonly lastCamPos = new THREE.Vector3(9999, 9999, 9999);
  private readonly virtualCamera = new THREE.PerspectiveCamera();
  private readonly reflectorPlane = new THREE.Plane();
  private readonly planeNormal = new THREE.Vector3(0, 1, 0);
  private readonly planePoint = new THREE.Vector3();
  private readonly cameraWorldPos = new THREE.Vector3();
  private readonly rotationMatrix = new THREE.Matrix4();
  private readonly lookAtPos = new THREE.Vector3();
  private readonly view = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly clipPlane = new THREE.Vector4();
  private readonly q = new THREE.Vector4();

  constructor(width = 160, height = 90, minIntervalMs?: number) {
    this.minIntervalMs = minIntervalMs ?? (IS_MOBILE_OR_TOUCH ? 140 : 115);
    this.resolution = new THREE.Vector2(width, height);
    this.renderTarget = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      generateMipmaps: false,
      type: THREE.UnsignedByteType,
    });
  }

  /**
   * Renders a mirrored low-resolution snapshot of `scene` across horizontal plane `y = planeWorldY`.
   * Safe to call inside `mesh.onBeforeRender` (guards against recursion automatically).
   */
  public update(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
    planeWorldY: number,
    mesh: THREE.Object3D,
    clipBias = 0.004,
  ): boolean {
    if (isRenderingPixelReflection || scene.overrideMaterial !== null || !(camera instanceof THREE.PerspectiveCamera)) {
      return false;
    }

    this.cameraWorldPos.setFromMatrixPosition(camera.matrixWorld);
    // Skip when camera is underneath the reflection plane
    if (this.cameraWorldPos.y <= planeWorldY + 0.01) {
      return false;
    }

    // Throttle reflection re-rendering to match our 12fps pixel ripple cadence (re-render immediately on camera jump!)
    const now = performance.now();
    const camMovedFar = this.cameraWorldPos.distanceToSquared(this.lastCamPos) > 0.08;
    if (this.lastRenderTime > 0 && !camMovedFar && now - this.lastRenderTime < this.minIntervalMs) {
      return false;
    }
    this.lastRenderTime = now;
    this.lastCamPos.copy(this.cameraWorldPos);

    this.planePoint.set(0, planeWorldY, 0);
    this.planeNormal.set(0, 1, 0);

    // Mirror camera position across y = planeWorldY
    this.view.subVectors(this.planePoint, this.cameraWorldPos);
    this.view.reflect(this.planeNormal).negate();
    this.view.add(this.planePoint);

    // Mirror camera look target across y = planeWorldY
    this.rotationMatrix.extractRotation(camera.matrixWorld);
    this.lookAtPos.set(0, 0, -1).applyMatrix4(this.rotationMatrix).add(this.cameraWorldPos);

    this.target.subVectors(this.planePoint, this.lookAtPos);
    this.target.reflect(this.planeNormal).negate();
    this.target.add(this.planePoint);

    this.virtualCamera.position.copy(this.view);
    this.virtualCamera.up.set(0, 1, 0).applyMatrix4(this.rotationMatrix).reflect(this.planeNormal);
    this.virtualCamera.lookAt(this.target);
    this.virtualCamera.near = camera.near;
    this.virtualCamera.far = camera.far;
    this.virtualCamera.updateMatrixWorld();
    this.virtualCamera.projectionMatrix.copy(camera.projectionMatrix);

    // Projective UV lookup matrix (built BEFORE oblique near-plane adjustment)
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    this.textureMatrix.multiply(this.virtualCamera.projectionMatrix);
    this.textureMatrix.multiply(this.virtualCamera.matrixWorldInverse);
    this.textureMatrix.multiply(mesh.matrixWorld);

    // Oblique near-clip plane at y = planeWorldY (prevents submerged geometry from leaking into reflections)
    this.reflectorPlane.setFromNormalAndCoplanarPoint(this.planeNormal, this.planePoint);
    this.reflectorPlane.applyMatrix4(this.virtualCamera.matrixWorldInverse);

    this.clipPlane.set(
      this.reflectorPlane.normal.x,
      this.reflectorPlane.normal.y,
      this.reflectorPlane.normal.z,
      this.reflectorPlane.constant,
    );

    const pm = this.virtualCamera.projectionMatrix;
    this.q.x = (Math.sign(this.clipPlane.x) + pm.elements[8]) / pm.elements[0];
    this.q.y = (Math.sign(this.clipPlane.y) + pm.elements[9]) / pm.elements[5];
    this.q.z = -1.0;
    this.q.w = (1.0 + pm.elements[10]) / pm.elements[14];

    const denom = this.clipPlane.dot(this.q);
    if (Math.abs(denom) > 1e-6) {
      this.clipPlane.multiplyScalar(2.0 / denom);
      pm.elements[2] = this.clipPlane.x;
      pm.elements[6] = this.clipPlane.y;
      pm.elements[10] = this.clipPlane.z + 1.0 - clipBias;
      pm.elements[14] = this.clipPlane.w;
    }

    // Render mirrored scene into our crisp NearestFilter render target
    isRenderingPixelReflection = true;
    const prevVisible = mesh.visible;
    mesh.visible = false;

    const currentRenderTarget = renderer.getRenderTarget();
    const currentXrEnabled = renderer.xr.enabled;
    const currentShadowAutoUpdate = renderer.shadowMap.autoUpdate;

    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.renderTarget);
    renderer.state.buffers.depth.setMask(true);
    if (renderer.autoClear === false) renderer.clear();
    renderer.render(scene, this.virtualCamera);

    renderer.xr.enabled = currentXrEnabled;
    renderer.shadowMap.autoUpdate = currentShadowAutoUpdate;
    renderer.setRenderTarget(currentRenderTarget);
    mesh.visible = prevVisible;
    isRenderingPixelReflection = false;

    return true;
  }

  public dispose(): void {
    this.renderTarget.dispose();
  }
}
