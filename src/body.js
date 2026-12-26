import * as THREE from 'three';

/**
 * First-person visible body. Everything is parented to the player root at foot
 * level, so the camera (mounted at eye height) can look down and see torso,
 * legs, boots and the hand holding the torch.
 */
export function createPlayerBody() {
  const group = new THREE.Group();
  group.name = 'playerBody';

  const jacketMat = new THREE.MeshStandardMaterial({ color: 0x3c4137, roughness: 0.86, metalness: 0.02 });
  const jacketDark = new THREE.MeshStandardMaterial({ color: 0x2a2e27, roughness: 0.9 });
  const jeansMat = new THREE.MeshStandardMaterial({ color: 0x27384c, roughness: 0.9 });
  const denimSeam = new THREE.MeshStandardMaterial({ color: 0x3a4c61, roughness: 0.92 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x1d1713, roughness: 0.72, metalness: 0.05 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.9 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xa67b5f, roughness: 0.72 });
  const skinShade = new THREE.MeshStandardMaterial({ color: 0x8c634a, roughness: 0.8 });
  const zipMat = new THREE.MeshStandardMaterial({ color: 0x8f8b7d, roughness: 0.4, metalness: 0.7 });
  const beltMat = new THREE.MeshStandardMaterial({ color: 0x201812, roughness: 0.6 });
  const buckleMat = new THREE.MeshStandardMaterial({ color: 0x9c927a, roughness: 0.32, metalness: 0.85 });
  const torchMat = new THREE.MeshStandardMaterial({ color: 0x1d2022, roughness: 0.42, metalness: 0.72 });
  const torchGrip = new THREE.MeshStandardMaterial({ color: 0x3e3328, roughness: 0.9 });
  const torchLensMat = new THREE.MeshBasicMaterial({ color: 0x1c1a15, toneMapped: false });

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  function box(parent, mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(boxGeo, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    m.receiveShadow = false;
    parent.add(m);
    return m;
  }

  function capsule(parent, mat, r, len, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
    const g = new THREE.CapsuleGeometry(r, len, 5, 12);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(rx, 0, rz);
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  function limb(parent, mat, a, b, r1, r2 = r1, seg = 10) {
    const va = V(...a);
    const vb = V(...b);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r2, r1, len, seg, 1);
    const m = new THREE.Mesh(g, mat);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    m.castShadow = true;
    parent.add(m);
    return m;
  }

  /* ------------------------- torso & hips ------------------------- */
  const upper = new THREE.Group(); // sways with breathing / lean
  group.add(upper);

  // hips / belt
  capsule(upper, jeansMat, 0.175, 0.18, 0, 0.93, 0, 1.08, 0.8, 0.72);
  box(upper, beltMat, 0.37, 0.065, 0.25, 0, 1.0, 0);
  box(upper, buckleMat, 0.065, 0.048, 0.025, 0, 1.0, -0.128);
  // jacket torso
  capsule(upper, jacketMat, 0.205, 0.37, 0, 1.27, -0.005, 1.22, 1.0, 0.72);
  // hem
  box(upper, jacketDark, 0.43, 0.08, 0.25, 0, 1.02, 0.006);
  // chest panel & zipper
  box(upper, jacketDark, 0.14, 0.4, 0.02, 0, 1.29, -0.155);
  box(upper, zipMat, 0.014, 0.46, 0.012, 0, 1.29, -0.168);
  box(upper, zipMat, 0.035, 0.045, 0.018, 0, 1.5, -0.17);
  // pocket seams
  box(upper, jacketDark, 0.11, 0.02, 0.012, -0.1, 1.2, -0.166, 0, 0, 0.12);
  box(upper, jacketDark, 0.11, 0.02, 0.012, 0.1, 1.2, -0.166, 0, 0, -0.12);
  // collar
  box(upper, jacketDark, 0.12, 0.08, 0.09, -0.075, 1.57, 0.0, 0.05, 0, 0.35);
  box(upper, jacketDark, 0.12, 0.08, 0.09, 0.075, 1.57, 0.0, 0.05, 0, -0.35);
  // shoulder caps
  capsule(upper, jacketMat, 0.095, 0.07, -0.275, 1.5, 0, 1.05, 0.72, 0.95);
  capsule(upper, jacketMat, 0.095, 0.07, 0.275, 1.5, 0, 1.05, 0.72, 0.95);
  // small backpack strap hint across shoulders
  box(upper, new THREE.MeshStandardMaterial({ color: 0x2b251d, roughness: 0.9 }), 0.045, 0.02, 0.3, -0.15, 1.585, 0.02, 0, 0.25, 0.1);
  box(upper, new THREE.MeshStandardMaterial({ color: 0x2b251d, roughness: 0.9 }), 0.045, 0.02, 0.3, 0.15, 1.585, 0.02, 0, -0.25, -0.1);

  /* ----------------------------- legs ----------------------------- */
  const legL = new THREE.Group();
  legL.position.set(-0.105, 0.9, 0);
  const legR = new THREE.Group();
  legR.position.set(0.105, 0.9, 0);
  group.add(legL, legR);

  function buildLeg(leg, side) {
    // thigh
    capsule(leg, jeansMat, 0.097, 0.3, 0, -0.22, 0, 1.0, 1.0, 0.95);
    // knee patch / seam
    box(leg, denimSeam, 0.15, 0.025, 0.022, 0, -0.45, -0.085);
    // shin
    capsule(leg, jeansMat, 0.077, 0.32, 0, -0.6, 0.005, 1.0, 1.0, 0.95);
    // cuff
    capsule(leg, denimSeam, 0.082, 0.03, 0, -0.76, 0.005, 1.0, 0.5, 1.0);
    // boot shaft
    capsule(leg, bootMat, 0.086, 0.11, 0, -0.79, 0.0, 1.0, 0.8, 1.05);
    // boot foot (toe points forward = -Z)
    box(leg, bootMat, 0.165, 0.13, 0.29, 0, -0.845, -0.06);
    // rounded toe
    const toe = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 8), bootMat);
    toe.position.set(0, -0.855, -0.19);
    toe.scale.set(1.0, 0.75, 0.9);
    toe.castShadow = true;
    leg.add(toe);
    // sole
    box(leg, soleMat, 0.178, 0.04, 0.32, 0, -0.9, -0.06);
    // laces
    for (let i = 0; i < 3; i++) box(leg, new THREE.MeshStandardMaterial({ color: 0x4c4237, roughness: 0.85 }), 0.09, 0.012, 0.015, 0, -0.79 - i * 0.032, -0.15 - i * 0.02, 0.2);
    // side seam stripe
    box(leg, denimSeam, 0.013, 0.56, 0.014, side * 0.083, -0.42, 0.0);
  }
  buildLeg(legL, -1);
  buildLeg(legR, 1);

  /* ----------------------------- arms ----------------------------- */
  // Left arm hangs and swings
  const armL = new THREE.Group();
  armL.position.set(-0.285, 1.5, 0);
  upper.add(armL);
  limb(armL, jacketMat, [0, 0, 0], [-0.055, -0.31, -0.025], 0.075, 0.064, 10);
  limb(armL, jacketMat, [-0.055, -0.31, -0.025], [-0.04, -0.55, -0.135], 0.062, 0.05, 10);
  // cuff + hand
  limb(armL, jacketDark, [-0.052, -0.5, -0.11], [-0.04, -0.565, -0.14], 0.054, 0.052, 10);
  capsule(armL, skinMat, 0.045, 0.06, -0.038, -0.635, -0.158, 0.85, 1.05, 0.8, -0.35);
  capsule(armL, skinShade, 0.022, 0.04, -0.084, -0.62, -0.18, 1, 0.9, 0.9, -0.35);

  // Right arm holds the torch forward
  const armR = new THREE.Group();
  armR.position.set(0.285, 1.5, 0);
  upper.add(armR);
  // upper arm to elbow
  limb(armR, jacketMat, [0, 0, 0], [0.07, -0.26, -0.13], 0.077, 0.066, 10);
  // forearm to wrist
  limb(armR, jacketMat, [0.07, -0.26, -0.13], [0.115, -0.115, -0.43], 0.064, 0.05, 10);
  // cuff
  limb(armR, jacketDark, [0.106, -0.145, -0.35], [0.116, -0.11, -0.45], 0.056, 0.053, 10);
  // hand wrapping around torch
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), skinMat);
  hand.position.set(0.122, -0.1, -0.49);
  hand.scale.set(0.9, 1.0, 1.15);
  hand.castShadow = true;
  armR.add(hand);
  // fingers
  for (let i = 0; i < 3; i++) {
    const f = capsule(armR, skinShade, 0.018, 0.055, 0.158, -0.07 - i * 0.028, -0.52, 1.0, 1.0, 1.0, 0.4, 0.7);
    f.castShadow = true;
  }
  const thumb = capsule(armR, skinMat, 0.02, 0.045, 0.085, -0.065, -0.53, 1, 1, 1);
  thumb.rotation.z = 0.9;

  // Torch — a chunky metal flashlight held in the right hand
  const torch = new THREE.Group();
  torch.position.set(0.122, -0.095, -0.52);
  torch.rotation.set(-0.03, 0.02, 0.02);
  armR.add(torch);
  // torch local +Y is forward after rotating the cylinder geometry; build along -Z directly
  function torchCyl(mat, rTop, rBot, h, z, seg = 14) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
    g.rotateX(Math.PI / 2);
    const m = new THREE.Mesh(g, mat);
    m.position.set(0, 0, z);
    m.castShadow = true;
    torch.add(m);
    return m;
  }
  // main body: from z=+0.09 (back) to z=-0.11 (front) since rotated cylinder has top toward -Z
  torchCyl(torchMat, 0.03, 0.03, 0.2, 0, 14);
  // grip band
  torchCyl(torchGrip, 0.033, 0.033, 0.075, 0.035, 14);
  // knurled rings
  torchCyl(torchMat, 0.036, 0.036, 0.018, -0.03, 14);
  torchCyl(torchMat, 0.036, 0.036, 0.018, 0.0, 14);
  // flared head
  torchCyl(torchMat, 0.048, 0.036, 0.07, -0.14, 16);
  // bezel ring
  torchCyl(torchMat, 0.052, 0.052, 0.022, -0.178, 16);
  // lens
  const lensGeo = new THREE.CircleGeometry(0.044, 18);
  const lens = new THREE.Mesh(lensGeo, torchLensMat);
  lens.position.set(0, 0, -0.19);
  lens.rotation.y = Math.PI; // face -Z
  torch.add(lens);
  // switch
  box(torch, new THREE.MeshStandardMaterial({ color: 0x8c2f24, roughness: 0.5 }), 0.022, 0.034, 0.05, 0.03, 0.03, 0.01);
  // tail cap
  torchCyl(torchMat, 0.028, 0.032, 0.02, 0.108, 12);

  let phase = 0;
  let crouchAmt = 0;
  let sprintAmt = 0;

  function update(dt, time, s) {
    const speed = s.speed || 0;
    const moving = speed > 0.25 && s.grounded;
    const targetCrouch = s.crouched ? 1 : 0;
    crouchAmt += (targetCrouch - crouchAmt) * Math.min(1, dt * 9);
    const targetSprint = s.sprinting && moving ? 1 : 0;
    sprintAmt += (targetSprint - sprintAmt) * Math.min(1, dt * 7);

    const stride = s.crouched ? 4.4 : 5.2 + speed * 0.95;
    if (moving) phase += dt * stride;
    const moveAmt = moving ? Math.min(1, speed / 3.6) : 0;
    const amp = (s.crouched ? 0.52 : 0.62) * moveAmt;

    // body offset & bob
    const bob = moving ? Math.abs(Math.sin(phase)) * (0.026 + sprintAmt * 0.022) : 0;
    const breathe = Math.sin(time * 1.35) * 0.006;
    const crouchDrop = crouchAmt * 0.5;
    group.position.y = -crouchDrop + (moving ? -0.012 : 0);

    // torso lean & sway
    upper.position.y = breathe + bob - (moving ? 0.008 : 0);
    upper.rotation.x = -0.02 - sprintAmt * 0.11 - crouchAmt * 0.16;
    upper.rotation.y = moving ? Math.sin(phase) * 0.055 * moveAmt : Math.sin(time * 0.6) * 0.012;
    upper.rotation.z = moving ? Math.sin(phase) * 0.018 : 0;

    // legs
    const sw = Math.sin(phase);
    const swC = Math.cos(phase);
    if (groundedOrAir(s)) {
      legL.rotation.x = sw * amp + crouchAmt * -0.92;
      legR.rotation.x = -sw * amp + crouchAmt * -0.92;
    } else {
      legL.rotation.x = -0.28 + sw * 0.12;
      legR.rotation.x = 0.22 - sw * 0.12;
    }
    // slight lift on swing phase
    legL.position.y = 0.9 + Math.max(0, swC) * 0.035 * moveAmt;
    legR.position.y = 0.9 + Math.max(0, -swC) * 0.035 * moveAmt;

    // left arm counter-swing
    armL.rotation.x = -sw * amp * 0.85 * (1 - crouchAmt * 0.4) + crouchAmt * 0.3;
    armL.rotation.z = 0.03 + Math.sin(time * 1.3) * 0.006;
    legL.position.z = 0;
    legR.position.z = 0;

    // right arm with torch: stabilised, slight bob, rises when sprinting / lowers when crouched
    armR.rotation.x = Math.sin(phase * 2 + 0.5) * 0.02 * moveAmt - sprintAmt * 0.08 + crouchAmt * 0.15 + (s.grounded ? 0 : -0.14);
    armR.rotation.y = Math.sin(phase) * 0.025 * moveAmt;
    armR.rotation.z = -0.015 - crouchAmt * 0.1;

    // torch lens
    if (s.flashOn) {
      torchLensMat.color.setRGB(1.0, 0.93, 0.78);
      torchLensMat.color.multiplyScalar(2.6 + Math.sin(time * 39) * 0.08);
    } else {
      torchLensMat.color.setRGB(0.1, 0.09, 0.075);
    }
  }

  function groundedOrAir(s) {
    return s.grounded || s.grounded === undefined;
  }

  return {
    group,
    torch,
    torchLensMat,
    update,
    getCrouch: () => crouchAmt,
  };
}
