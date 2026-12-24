// Fast Real-Time Half-Res Planar Mirror Reflection Pass (horizontal y = planeY).
// Used for Palm Cove lagoon water AND Starvard Circuit wet night road reflections!
// Works cleanly with HDR post-FX, preserves main camera & tone mapping, zero recursive loops.
import * as THREE from 'three';

export function createPlanarReflector(renderer, { planeY = 0, width = 640, height = 360, clipBias = 0.008 } = {}) {
  const isWebGL2 = !!(renderer?.capabilities?.isWebGL2);
  const rt = new THREE.WebGLRenderTarget(Math.max(64, width | 0), Math.max(64, height | 0), {
    type: isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });

  const virtualCam = new THREE.PerspectiveCamera();
  const textureMatrix = new THREE.Matrix4();
  const _camPos = new THREE.Vector3();
  const _lookTarget = new THREE.Vector3();
  const _fwd = new THREE.Vector3();
  const _up = new THREE.Vector3();
  const _clipPlane = new THREE.Plane();
  const _normal = new THREE.Vector3(0, 1, 0);
  const _planePt = new THREE.Vector3(0, planeY, 0);
  const _q = new THREE.Vector4();
  const _clipVec = new THREE.Vector4();

  let enabled = true;
  let currentY = planeY;

  function render(scene, camera, hideList = []) {
    if (!enabled || !scene || !camera) return;
    // Skip if camera is below the mirror plane
    camera.updateMatrixWorld();
    _camPos.setFromMatrixPosition(camera.matrixWorld);
    if (_camPos.y <= currentY + 0.05) return;

    // Mirror camera position, forward & up across horizontal plane y = currentY
    _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion);
    _up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    _lookTarget.copy(_camPos).add(_fwd);

    _camPos.y = 2 * currentY - _camPos.y;
    _lookTarget.y = 2 * currentY - _lookTarget.y;
    _up.y = -_up.y;

    virtualCam.fov = camera.fov;
    virtualCam.aspect = camera.aspect;
    virtualCam.near = camera.near;
    virtualCam.far = camera.far;
    virtualCam.position.copy(_camPos);
    virtualCam.up.copy(_up);
    virtualCam.lookAt(_lookTarget);
    virtualCam.updateMatrixWorld();
    virtualCam.matrixWorldInverse.copy(virtualCam.matrixWorld).invert();
    virtualCam.projectionMatrix.copy(camera.projectionMatrix);

    // Oblique near-plane clipping (prevents underwater/under-road geometry leaking into mirror!)
    _planePt.set(0, currentY, 0);
    _clipPlane.setFromNormalAndCoplanarPoint(_normal, _planePt);
    _clipPlane.applyMatrix4(virtualCam.matrixWorldInverse);
    _clipVec.set(_clipPlane.normal.x, _clipPlane.normal.y, _clipPlane.normal.z, _clipPlane.constant);

    const proj = virtualCam.projectionMatrix;
    _q.x = (Math.sign(_clipVec.x) + proj.elements[8]) / proj.elements[0];
    _q.y = (Math.sign(_clipVec.y) + proj.elements[9]) / proj.elements[5];
    _q.z = -1.0;
    _q.w = (1.0 + proj.elements[10]) / proj.elements[14];
    _clipVec.multiplyScalar(2.0 / _clipVec.dot(_q));
    proj.elements[2] = _clipVec.x;
    proj.elements[6] = _clipVec.y;
    proj.elements[10] = _clipVec.z + 1.0 - clipBias;
    proj.elements[14] = _clipVec.w;

    // Projective texture matrix mapping world position -> reflection RT UV
    textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0
    );
    textureMatrix.multiply(proj);
    textureMatrix.multiply(virtualCam.matrixWorldInverse);

    // Hide reflective meshes & sky-only elements that shouldn't double-occlude
    const prevVis = [];
    for (const o of hideList) {
      if (!o) continue;
      prevVis.push([o, o.visible]);
      o.visible = false;
    }

    const prevRT = renderer.getRenderTarget();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    const prevTone = renderer.toneMapping;
    renderer.shadowMap.autoUpdate = false;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, virtualCam);
    renderer.setRenderTarget(prevRT);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    renderer.toneMapping = prevTone;

    for (const [o, v] of prevVis) o.visible = v;
  }

  return {
    rt,
    texture: rt.texture,
    textureMatrix,
    setPlaneY(y) { currentY = y; },
    setEnabled(v) { enabled = !!v; },
    setSize(w, h) {
      const nw = Math.max(64, Math.round(w));
      const nh = Math.max(64, Math.round(h));
      if (rt.width !== nw || rt.height !== nh) rt.setSize(nw, nh);
    },
    render,
    dispose() { rt.dispose(); },
  };
}
