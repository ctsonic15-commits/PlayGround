import * as THREE from 'three';

/* ================================================================== */
/*  Geometry / collision helpers                                       */
/* ================================================================== */
function pointInActiveColliders(colliders, x, z, clearance = 0) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.active) continue;
    if (c.type === 'circle') {
      const dx = x - c.x;
      const dz = z - c.z;
      const rr = c.r + clearance;
      if (dx * dx + dz * dz < rr * rr) return true;
    } else {
      const cx = Math.max(c.minX, Math.min(x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(z, c.maxZ));
      const dx = x - cx;
      const dz = z - cz;
      if (dx * dx + dz * dz < clearance * clearance) return true;
      // if the point is inside the box, clearance 0 catches it; also block skinny
      // corridors for pathfinding when requested via inflated checks below.
    }
  }
  return false;
}

/** True if (x,z) lies within `pad` metres of any active collider (used for nav grid). */
function blockedForNav(colliders, x, z, pad = 0.5) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.active) continue;
    if (c.type === 'circle') {
      const dx = x - c.x;
      const dz = z - c.z;
      const rr = c.r + pad;
      if (dx * dx + dz * dz < rr * rr) return true;
    } else {
      if (x > c.minX - pad && x < c.maxX + pad && z > c.minZ - pad && z < c.maxZ + pad) return true;
    }
  }
  return false;
}

/** Segment vs active colliders, for line-of-sight checks. */
export function segmentClear(colliders, x0, z0, x1, z1) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (!c.active) continue;
    if (c.type === 'circle') {
      const fx = x0 - c.x;
      const fz = z0 - c.z;
      const a = dx * dx + dz * dz;
      const b = 2 * (fx * dx + fz * dz);
      const cc = fx * fx + fz * fz - c.r * c.r;
      if (a < 1e-6) continue;
      const disc = b * b - 4 * a * cc;
      if (disc > 0) {
        const t = (-b - Math.sqrt(disc)) / (2 * a);
        if (t >= 0 && t <= 1) return false;
      }
    } else {
      // slab test; shrink box a hair so grazing edges don't kill sight
      const eps = 0.02;
      const minX = c.minX + eps, maxX = c.maxX - eps, minZ = c.minZ + eps, maxZ = c.maxZ - eps;
      let tmin = 0;
      let tmax = 1;
      if (Math.abs(dx) < 1e-8) {
        if (x0 < minX || x0 > maxX) continue;
      } else {
        let t1 = (minX - x0) / dx;
        let t2 = (maxX - x0) / dx;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (Math.abs(dz) < 1e-8) {
        if (z0 < minZ || z0 > maxZ) continue;
      } else {
        let t1 = (minZ - z0) / dz;
        let t2 = (maxZ - z0) / dz;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (tmin <= tmax) return false;
    }
  }
  return true;
}

/** Resolve a circle (player/monster) against active colliders. */
export function resolveCircle(colliders, pos, radius) {
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < colliders.length; i++) {
      const c = colliders[i];
      if (!c.active) continue;
      if (c.type === 'circle') {
        const dx = pos.x - c.x;
        const dz = pos.z - c.z;
        const minD = radius + c.r;
        const d2 = dx * dx + dz * dz;
        if (d2 < minD * minD) {
          const d = Math.sqrt(d2) || 0.0001;
          const push = minD - d;
          pos.x += (dx / d) * push;
          pos.z += (dz / d) * push;
        }
      } else {
        const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
        const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
        let dx = pos.x - cx;
        let dz = pos.z - cz;
        let d2 = dx * dx + dz * dz;
        if (d2 < radius * radius) {
          if (d2 > 1e-9) {
            const d = Math.sqrt(d2);
            const push = radius - d;
            pos.x += (dx / d) * push;
            pos.z += (dz / d) * push;
          } else {
            // centre is inside the box: push toward nearest face
            const dl = pos.x - c.minX;
            const dr = c.maxX - pos.x;
            const dn = pos.z - c.minZ;
            const df = c.maxZ - pos.z;
            const m = Math.min(dl, dr, dn, df);
            if (m === dl) pos.x = c.minX - radius;
            else if (m === dr) pos.x = c.maxX + radius;
            else if (m === dn) pos.z = c.minZ - radius;
            else pos.z = c.maxZ + radius;
          }
        }
      }
    }
  }
  return pos;
}

/* ================================================================== */
/*  Navigation grid + A*                                               */
/* ================================================================== */
export class NavGrid {
  constructor(colliders, bounds = { minX: -18.6, maxX: 18.6, minZ: -46.4, maxZ: 42.4 }, cell = 0.55) {
    this.colliders = colliders;
    this.bounds = bounds;
    this.cell = cell;
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cell);
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell);
    this.blocked = new Uint8Array(this.cols * this.rows);
    this.pad = 0.5;
    this.rebuild();
  }

  rebuild() {
    const { bounds, cols, rows, cell, blocked, colliders, pad } = this;
    for (let r = 0; r < rows; r++) {
      const z = bounds.minZ + (r + 0.5) * cell;
      for (let c = 0; c < cols; c++) {
        const x = bounds.minX + (c + 0.5) * cell;
        blocked[r * cols + c] = blockedForNav(colliders, x, z, pad) ? 1 : 0;
      }
    }
  }

  toCell(x, z) {
    const c = Math.max(0, Math.min(this.cols - 1, Math.floor((x - this.bounds.minX) / this.cell)));
    const r = Math.max(0, Math.min(this.rows - 1, Math.floor((z - this.bounds.minZ) / this.cell)));
    return [c, r];
  }

  cellCenter(c, r) {
    return { x: this.bounds.minX + (c + 0.5) * this.cell, z: this.bounds.minZ + (r + 0.5) * this.cell };
  }

  nearestFree(c, r, maxRing = 14) {
    const { cols, rows, blocked } = this;
    if (c >= 0 && c < cols && r >= 0 && r < rows && !blocked[r * cols + c]) return [c, r];
    for (let ring = 1; ring <= maxRing; ring++) {
      let best = null;
      let bestD = Infinity;
      for (let dr = -ring; dr <= ring; dr++) {
        for (let dc = -ring; dc <= ring; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue;
          const nc = c + dc;
          const nr = r + dr;
          if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
          if (blocked[nr * cols + nc]) continue;
          const d = dc * dc + dr * dr;
          if (d < bestD) {
            bestD = d;
            best = [nc, nr];
          }
        }
      }
      if (best) return best;
    }
    return null;
  }

  findPath(start, goal) {
    const { cols, rows, cell, blocked } = this;
    let [sc, sr] = this.toCell(start.x, start.z);
    let [gc, gr] = this.toCell(goal.x, goal.z);
    const s = this.nearestFree(sc, sr, 14);
    const g = this.nearestFree(gc, gr, 14);
    if (!s || !g) return null;
    [sc, sr] = s;
    [gc, gr] = g;
    const startIdx = sr * cols + sc;
    const goalIdx = gr * cols + gc;
    if (startIdx === goalIdx) return [{ ...this.cellCenter(gc, gr) }];

    const total = cols * rows;
    const gScore = new Float32Array(total).fill(Infinity);
    const fScore = new Float32Array(total).fill(Infinity);
    const came = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const heap = [];
    const push = (idx) => {
      heap.push(idx);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (fScore[heap[p]] <= fScore[heap[i]]) break;
        [heap[p], heap[i]] = [heap[i], heap[p]];
        i = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let i = 0;
        for (;;) {
          let l = i * 2 + 1;
          let r = l + 1;
          let m = i;
          if (l < heap.length && fScore[heap[l]] < fScore[heap[m]]) m = l;
          if (r < heap.length && fScore[heap[r]] < fScore[heap[m]]) m = r;
          if (m === i) break;
          [heap[m], heap[i]] = [heap[i], heap[m]];
          i = m;
        }
      }
      return top;
    };
    const h = (idx) => {
      const c = idx % cols;
      const r = (idx / cols) | 0;
      const dx = Math.abs(c - gc);
      const dz = Math.abs(r - gr);
      return (dx + dz) + (Math.SQRT2 - 2) * Math.min(dx, dz);
    };
    gScore[startIdx] = 0;
    fScore[startIdx] = h(startIdx);
    push(startIdx);

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
    ];
    let found = false;
    while (heap.length) {
      const cur = pop();
      if (closed[cur]) continue;
      if (cur === goalIdx) {
        found = true;
        break;
      }
      closed[cur] = 1;
      const cc = cur % cols;
      const cr = (cur / cols) | 0;
      for (const [dc, dr, cost] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
        let ni = nr * cols + nc;
        if (blocked[ni] || closed[ni]) continue;
        if (dc !== 0 && dr !== 0) {
          // no corner cutting
          if (blocked[cr * cols + nc] || blocked[nr * cols + cc]) continue;
        }
        const tentative = gScore[cur] + cost;
        if (tentative < gScore[ni]) {
          gScore[ni] = tentative;
          fScore[ni] = tentative + h(ni) * 1.06;
          came[ni] = cur;
          push(ni);
        }
      }
    }
    if (!found) return null;
    const path = [];
    let cur = goalIdx;
    let guard = 0;
    while (cur !== -1 && guard++ < 20000) {
      const c = cur % cols;
      const r = (cur / cols) | 0;
      path.push(this.cellCenter(c, r));
      if (cur === startIdx) break;
      cur = came[cur];
    }
    path.reverse();
    // drop the first cell if we are already inside it; keeps paths smooth
    if (path.length > 1) path.shift();
    return path;
  }
}

/* ================================================================== */
/*  Visual creature                                                    */
/* ================================================================== */
const _UP = new THREE.Vector3(0, 1, 0);
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export function createCreature(T, opts = {}) {
  const unlit = opts.unlit || false;
  const depthTest = opts.depthTest !== false;
  const root = new THREE.Group();
  root.name = 'creature';

  function mat(opts2) {
    if (unlit) {
      const m = new THREE.MeshBasicMaterial({
        map: opts2.map || null, color: opts2.color ?? 0xffffff, fog: false,
      });
      m.depthTest = depthTest;
      m.depthWrite = depthTest;
      m.toneMapped = false;
      return m;
    }
    return new THREE.MeshStandardMaterial(opts2);
  }

  const skin = mat({
    map: T.skin.map, bumpMap: T.skin.bumpMap, bumpScale: 0.035,
    color: unlit ? 0xe2dccb : 0xcfcabd, roughness: 0.68, metalness: 0.02,
  });
  const skinDark = mat({ map: T.skin.map, color: unlit ? 0xa59c88 : 0x8f887b, roughness: 0.75 });
  const cloth = mat({ color: unlit ? 0x27231f : 0x231f1b, roughness: 0.96 });
  const cloth2 = mat({ color: unlit ? 0x3a322a : 0x342d25, roughness: 0.94 });
  const hairMat = mat({ color: 0x0c0b0a, roughness: 0.85 });
  const socketMat = mat({ color: 0x030303, roughness: 0.5 });
  const toothMat = unlit ? mat({ color: 0xcabf9d }) : new THREE.MeshStandardMaterial({ color: 0xc2b594, roughness: 0.5 });
  if (unlit) { toothMat.depthTest = depthTest; toothMat.depthWrite = depthTest; toothMat.toneMapped = false; toothMat.fog = false; }
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xf4efcf, toneMapped: false, fog: false });
  eyeMat.color.multiplyScalar(unlit ? 3.2 : 2.4);
  eyeMat.depthTest = depthTest;
  eyeMat.depthWrite = depthTest;
  const eyeGlowMat = new THREE.MeshBasicMaterial({ color: 0xffe6a0, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
  eyeGlowMat.depthTest = depthTest;

  function mesh(geo, material, parent, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(rx, ry, rz);
    m.castShadow = !unlit;
    m.receiveShadow = false;
    if (!depthTest) m.renderOrder = 1200;
    parent.add(m);
    return m;
  }
  function bx(parent, material, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) {
    return mesh(new THREE.BoxGeometry(w, h, d), material, parent, x, y, z, 1, 1, 1, rx, ry, rz);
  }
  function limb(parent, material, a, b, r1, r2 = r1, seg = 9) {
    _v1.set(a[0], a[1], a[2]);
    _v2.set(b[0], b[1], b[2]);
    const dir = _v2.clone().sub(_v1);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r2, r1, len, seg, 1);
    const m = new THREE.Mesh(g, material);
    m.position.copy(_v1).add(_v2).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(_UP, dir.normalize());
    m.castShadow = !unlit;
    if (!depthTest) m.renderOrder = 1200;
    parent.add(m);
    return m;
  }
  function cap(parent, material, r, len, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, rz = 0) {
    const g = new THREE.CapsuleGeometry(r, len, 5, 12);
    const m = new THREE.Mesh(g, material);
    m.position.set(x, y, z);
    m.scale.set(sx, sy, sz);
    m.rotation.set(rx, 0, rz);
    m.castShadow = !unlit;
    if (!depthTest) m.renderOrder = 1200;
    parent.add(m);
    return m;
  }

  /* ---- legs (attached to root, feet at y=0) ---- */
  const hipY = 1.25;
  const legs = [];
  for (const side of [-1, 1]) {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.135, hipY, 0);
    root.add(thigh);
    // ragged trouser fragments around the top of the thigh
    cap(thigh, cloth, 0.115, 0.24, 0, -0.15, 0, 1.02, 1.0, 1.05);
    for (let k = 0; k < 4; k++) {
      bx(thigh, k % 2 ? cloth : cloth2, 0.07 + (k % 2) * 0.02, 0.18 + (k % 3) * 0.05, 0.025, side * (0.1 - k * 0.012), -0.35 - (k % 2) * 0.04, -0.07 + k * 0.045, 0.1 * k - 0.12, 0.1 * side, 0.12 * side);
    }
    // thigh (emaciated)
    limb(thigh, skin, [0, -0.22, 0], [0, -0.6, -0.015], 0.078, 0.058, 10);
    // knee
    const knee = new THREE.Group();
    knee.position.set(0, -0.6, -0.015);
    thigh.add(knee);
    const kneeBall = mesh(new THREE.SphereGeometry(0.068, 10, 8), skinDark, knee, 0, 0, -0.01, 1.0, 1.05, 1.05);
    kneeBall.castShadow = !unlit;
    // shin
    limb(knee, skin, [0, 0, 0], [0, -0.54, 0.02], 0.058, 0.04, 9);
    // bare foot with long toes
    bx(knee, skin, 0.115, 0.075, 0.27, 0, -0.6, -0.07);
    const heel = mesh(new THREE.SphereGeometry(0.065, 10, 8), skin, knee, 0, -0.57, 0.05, 1.0, 0.8, 1.0);
    for (let tI = 0; tI < 4; tI++) {
      limb(knee, skinDark, [(-0.042 + tI * 0.028), -0.61, -0.2], [(-0.05 + tI * 0.033), -0.625, -0.3 - (tI === 1 || tI === 2 ? 0.025 : 0)], 0.017, 0.011, 6);
    }
    // ankle rag
    bx(knee, cloth, 0.13, 0.06, 0.15, 0, -0.5, 0.015, 0.15);
    legs.push({ thigh, knee, side });
  }

  /* ---- torso ---- */
  const body = new THREE.Group(); // bob / recoil
  body.position.y = 0;
  root.add(body);
  const torso = new THREE.Group();
  torso.position.set(0, hipY, 0);
  body.add(torso);

  // pelvis + ragged waist wrap
  cap(torso, cloth, 0.185, 0.16, 0, 0.02, 0, 1.12, 0.86, 0.82);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.25;
    const len = 0.28 + ((i * 7) % 5) * 0.07;
    bx(torso, i % 2 ? cloth : cloth2, 0.1, len, 0.03, Math.cos(a) * 0.19, -len / 2 - 0.02, Math.sin(a) * 0.165, 0.13 * Math.sin(a), -a, 0.12 * Math.cos(a));
  }
  // bare, starved abdomen
  cap(torso, skin, 0.14, 0.24, 0, 0.3, -0.005, 1.1, 1.0, 0.74);
  // rib cage
  cap(torso, skin, 0.2, 0.3, 0, 0.64, -0.012, 1.21, 1.0, 0.72);
  // ribs / gaunt shading
  for (let i = 0; i < 4; i++) {
    const y = 0.5 + i * 0.095;
    bx(torso, skinDark, 0.3 - i * 0.012, 0.022, 0.025, 0, y, -0.148, 0, 0, 0.07 * (i % 2 ? 1 : -1));
    bx(torso, skinDark, 0.045, 0.3, 0.05, -0.17 + i * 0.007, y + 0.03, -0.09, 0, 0.6, 0.06);
    bx(torso, skinDark, 0.045, 0.3, 0.05, 0.17 - i * 0.007, y + 0.03, -0.09, 0, -0.6, -0.06);
  }
  // sternum shadow
  bx(torso, skinDark, 0.028, 0.34, 0.03, 0, 0.66, -0.152);
  // collar bones
  limb(torso, skin, [-0.04, 0.9, -0.09], [-0.25, 0.86, -0.05], 0.026, 0.022, 7);
  limb(torso, skin, [0.04, 0.9, -0.09], [0.25, 0.86, -0.05], 0.026, 0.022, 7);
  // ragged leather strap across the chest
  bx(torso, cloth2, 0.075, 0.96, 0.035, 0.015, 0.6, -0.155, 0, 0, 0.58);
  bx(torso, cloth2, 0.075, 0.96, 0.035, 0.015, 0.6, 0.145, 0, 0, -0.58);
  // tattered shoulder rags
  bx(torso, cloth, 0.2, 0.24, 0.3, -0.3, 0.8, 0.0, 0, 0, -0.15);
  bx(torso, cloth2, 0.17, 0.2, 0.27, 0.3, 0.82, 0.0, 0, 0, 0.15);
  // neck
  limb(torso, skin, [0, 0.92, -0.01], [0, 1.1, -0.045], 0.062, 0.052, 9);
  limb(torso, skinDark, [-0.035, 0.96, -0.055], [0.02, 1.13, -0.07], 0.018, 0.015, 6);
  limb(torso, skinDark, [0.04, 0.96, -0.055], [-0.02, 1.12, -0.07], 0.018, 0.015, 6);

  /* ---- head ---- */
  const head = new THREE.Group();
  head.position.set(0, 1.07, -0.045);
  torso.add(head);
  // skull
  head.add(...[mesh(new THREE.SphereGeometry(0.145, 20, 16), skin, head, 0, 0.145, 0.0, 0.84, 1.22, 0.94)]);
  // jawbone / cheek mass
  mesh(new THREE.SphereGeometry(0.11, 16, 12), skinDark, head, 0, 0.065, -0.045, 0.82, 0.8, 0.8);
  // cheekbones
  bx(head, skinDark, 0.085, 0.03, 0.065, -0.065, 0.115, -0.092, 0.05, 0.45, 0.22);
  bx(head, skinDark, 0.085, 0.03, 0.065, 0.065, 0.115, -0.092, 0.05, -0.45, -0.22);
  // brow ridge
  bx(head, skinDark, 0.21, 0.035, 0.07, 0, 0.205, -0.095, -0.1, 0, 0);
  bx(head, skin, 0.075, 0.032, 0.06, -0.062, 0.2, -0.112, -0.12, 0.1, 0.22);
  bx(head, skin, 0.075, 0.032, 0.06, 0.062, 0.2, -0.112, -0.12, -0.1, -0.22);
  // eye sockets (deep black)
  mesh(new THREE.SphereGeometry(0.048, 12, 10), socketMat, head, -0.06, 0.165, -0.105, 1.0, 0.9, 0.55);
  mesh(new THREE.SphereGeometry(0.048, 12, 10), socketMat, head, 0.06, 0.165, -0.105, 1.0, 0.9, 0.55);
  mesh(new THREE.SphereGeometry(0.058, 12, 10), socketMat, head, -0.06, 0.16, -0.092, 1.1, 0.7, 0.6);
  mesh(new THREE.SphereGeometry(0.058, 12, 10), socketMat, head, 0.06, 0.16, -0.092, 1.1, 0.7, 0.6);
  // pinprick eyes that catch the torch
  const eyeL = mesh(new THREE.SphereGeometry(0.016, 10, 8), eyeMat, head, -0.058, 0.166, -0.129);
  const eyeR = mesh(new THREE.SphereGeometry(0.016, 10, 8), eyeMat, head, 0.058, 0.166, -0.129);
  const glowL = new THREE.Sprite(new THREE.SpriteMaterial({ map: T.blobShadow, color: 0xffe2a0, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false }));
  glowL.scale.set(0.14, 0.1, 1);
  glowL.position.set(-0.058, 0.166, -0.14);
  head.add(glowL);
  const glowR = glowL.clone();
  glowR.material = glowL.material.clone();
  glowR.position.x = 0.058;
  head.add(glowR);
  // nose: collapsed slit
  bx(head, skin, 0.035, 0.085, 0.06, 0, 0.13, -0.128, -0.25, 0, 0);
  mesh(new THREE.SphereGeometry(0.02, 8, 6), socketMat, head, -0.017, 0.095, -0.148, 0.55, 1.1, 0.5);
  mesh(new THREE.SphereGeometry(0.02, 8, 6), socketMat, head, 0.017, 0.095, -0.148, 0.55, 1.1, 0.5);
  // elongated ears
  mesh(new THREE.SphereGeometry(0.05, 10, 8), skin, head, -0.118, 0.14, 0.005, 0.36, 1.35, 0.75, 0, 0, 0.15);
  mesh(new THREE.SphereGeometry(0.05, 10, 8), skin, head, 0.118, 0.14, 0.005, 0.36, 1.35, 0.75, 0, 0, -0.15);
  // gaping mouth cavity
  const mouthCavity = mesh(new THREE.SphereGeometry(0.07, 14, 10), socketMat, head, 0, 0.035, -0.1, 0.95, 0.72, 0.58);
  // upper teeth
  for (let i = 0; i < 7; i++) {
    const tx = -0.048 + i * 0.016;
    const ty = 0.072 - Math.abs(i - 3) * 0.004;
    bx(head, toothMat, 0.011, 0.032 + (i % 2) * 0.01, 0.013, tx, ty, -0.137 - (i === 1 || i === 5 ? 0.006 : 0), 0.12, 0, (i - 3) * 0.025);
  }
  // upper gum / lip strip
  bx(head, skinDark, 0.135, 0.022, 0.04, 0, 0.09, -0.12, 0.15, 0, 0);
  // lower jaw (hinged)
  const jaw = new THREE.Group();
  jaw.position.set(0, 0.072, 0.015);
  head.add(jaw);
  mesh(new THREE.SphereGeometry(0.078, 14, 10), skin, jaw, 0, -0.075, -0.09, 1.02, 0.6, 0.82);
  mesh(new THREE.BoxGeometry(0.15, 0.045, 0.085), skinDark, jaw, 0, -0.022, -0.118, 1, 1, 1, 0.18, 0, 0);
  for (let i = 0; i < 7; i++) {
    const tx = -0.045 + i * 0.015;
    bx(jaw, toothMat, 0.01, 0.028 + (i % 2) * 0.008, 0.012, tx, -0.04, -0.142 - (i === 2 || i === 4 ? 0.005 : 0), -0.1, 0, (3 - i) * 0.025);
  }
  bx(jaw, socketMat, 0.1, 0.018, 0.03, 0, -0.064, -0.118);

  // lank, greasy hair strands hanging across the face
  const hairEnds = [
    [[-0.08, 0.27, -0.03], [-0.115, 0.0, -0.085], 0.018],
    [[-0.05, 0.29, -0.05], [-0.065, 0.05, -0.115], 0.014],
    [[-0.015, 0.3, -0.055], [-0.025, 0.11, -0.125], 0.011],
    [[0.03, 0.3, -0.05], [0.055, 0.07, -0.115], 0.013],
    [[0.07, 0.28, -0.035], [0.11, 0.015, -0.075], 0.017],
    [[0.1, 0.24, 0.02], [0.135, 0.06, 0.0], 0.015],
    [[-0.1, 0.24, 0.03], [-0.135, 0.045, 0.015], 0.015],
    [[0.0, 0.3, 0.04], [0.01, 0.02, 0.085], 0.022],
    [[-0.06, 0.28, 0.06], [-0.095, 0.03, 0.075], 0.018],
    [[0.06, 0.28, 0.06], [0.085, 0.02, 0.08], 0.018],
  ];
  for (const [a, b, r] of hairEnds) limb(head, hairMat, a, b, r, r * 0.45, 6);
  // crown of hair
  mesh(new THREE.SphereGeometry(0.137, 14, 10), hairMat, head, 0, 0.235, 0.028, 0.92, 0.72, 0.95, 0.25);

  /* ---- long arms ---- */
  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.285, 0.82, 0.0);
    torso.add(arm);
    // shoulder cap
    mesh(new THREE.SphereGeometry(0.083, 12, 10), skin, arm, 0, -0.01, 0, 1.0, 0.95, 0.95);
    // upper arm
    limb(arm, skin, [side * 0.02, -0.02, 0], [side * 0.075, -0.45, -0.035], 0.067, 0.05, 10);
    // elbow
    mesh(new THREE.SphereGeometry(0.056, 10, 8), skinDark, arm, side * 0.075, -0.45, -0.035, 1, 1, 1);
    // forearm — long, bent slightly forward
    limb(arm, skin, [side * 0.075, -0.45, -0.035], [side * 0.06, -0.83, -0.245], 0.05, 0.036, 9);
    // wrist rag
    limb(arm, cloth, [side * 0.063, -0.7, -0.16], [side * 0.06, -0.83, -0.245], 0.053, 0.05, 8);
    // palm
    const palm = mesh(new THREE.SphereGeometry(0.055, 12, 9), skin, arm, side * 0.06, -0.875, -0.275, 0.8, 1.1, 1.15, 0.75);
    palm.rotation.z = side * 0.2;
    // long fingers
    const fingerLens = [0.17, 0.21, 0.22, 0.19, 0.15];
    for (let f = 0; f < 5; f++) {
      const fx = side * 0.06 + (f - 2) * 0.023 * (f === 0 ? 1.2 : 1);
      const fz = -0.3 + Math.abs(f - 2) * 0.02 + (f === 0 ? 0.05 : 0);
      const fy = -0.91 - (f === 0 ? 0.04 : 0);
      const l = fingerLens[f];
      limb(arm, f === 0 ? skinDark : skin, [fx, fy, fz], [fx + side * 0.02, fy - l * 0.72, fz - l * 0.55], 0.017, 0.008, 6);
    }
    arms.push({ arm, side });
  }

  // fake contact shadow for performance / grounding
  let blob = null;
  if (!unlit) {
    const bm = new THREE.MeshBasicMaterial({ map: T.blobShadow, transparent: true, opacity: 0.62, depthWrite: false, toneMapped: false });
    bm.color.setScalar(0.06);
    blob = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.3), bm);
    blob.rotation.x = -Math.PI / 2;
    blob.position.y = 0.026;
    blob.renderOrder = 2;
    root.add(blob);
  }

  // animation state
  let phase = 0;
  let jawOpen = 0.12;
  let reach = 0;
  let hunch = -0.2;
  let eyeBright = 1;

  /**
   * @param {number} dt
   * @param {number} time
   * @param {{speed?:number, chase?:boolean, enraged?:boolean, jump?:boolean, feed?:number}} p
   */
  function update(dt, time, p = {}) {
    const speed = p.speed ?? 0;
    const chase = p.chase ?? false;
    const enraged = p.enraged ?? false;
    const jump = p.jump ?? false;
    const move = Math.min(1, speed / 2.2);
    phase += dt * (1.2 + speed * 1.45 + (chase ? 1.7 : 0));
    const twitch = Math.sin(time * 17.3) * Math.sin(time * 5.1) > 0.72 ? 1 : 0;
    const s1 = Math.sin(phase);
    const s2 = Math.sin(phase + Math.PI);

    // legs
    for (const leg of legs) {
      const s = leg.side < 0 ? s1 : s2;
      const swing = 0.48 * move;
      leg.thigh.rotation.x = s * swing + (chase ? 0.12 : 0);
      leg.thigh.rotation.z = leg.side * 0.035;
      leg.knee.rotation.x = -Math.max(0, -s) * (0.62 + 0.2 * move) - 0.08 - (chase ? 0.18 : 0) - (jump ? 0.2 : 0);
    }
    // torso bob, hunch and twitchy sway
    body.position.y = Math.abs(Math.sin(phase)) * 0.035 * move + Math.sin(time * 1.7) * 0.012 - (chase ? 0.04 : 0);
    const targetHunch = jump ? -0.34 : chase ? -0.34 : -0.22 + Math.sin(time * 1.2) * 0.025;
    hunch += (targetHunch - hunch) * Math.min(1, dt * 4.5);
    torso.rotation.x = hunch + Math.sin(phase) * 0.02 * move;
    torso.rotation.y = Math.sin(phase) * 0.08 * move + (twitch ? Math.sin(time * 42) * 0.035 : 0);
    torso.rotation.z = Math.sin(phase * 0.5) * 0.045 * move + Math.sin(time * 0.9) * 0.02;

    // head: cocked, twitching, snapping toward the player when chasing
    head.rotation.z = 0.17 + Math.sin(time * 0.8) * 0.05 + (twitch ? 0.12 * Math.sin(time * 57) : 0) - (chase ? 0.08 : 0) + (jump ? Math.sin(time * 44) * 0.11 : 0);
    head.rotation.x = 0.08 + Math.sin(time * 1.1) * 0.04 + (chase ? 0.12 : 0) + (jump ? Math.sin(time * 31) * 0.05 : 0);
    head.rotation.y = Math.sin(time * 0.6) * 0.11 + (chase ? Math.sin(time * 2.3) * 0.09 : 0) + (jump ? Math.sin(time * 37) * 0.13 : 0);

    // jaw
    const targetJaw = jump ? -0.78 + Math.sin(time * 36) * 0.07 : chase ? -0.5 + Math.sin(time * 6.3) * 0.08 : -0.16 + Math.sin(time * 1.5) * 0.05;
    jawOpen += (targetJaw - jawOpen) * Math.min(1, dt * (jump ? 24 : 8));
    jaw.rotation.x = jawOpen;

    // arms
    const targetReach = jump ? 1.5 : chase ? 1.05 : 0.04;
    reach += (targetReach - reach) * Math.min(1, dt * (jump ? 18 : 4.5));
    for (const a of arms) {
      const s = a.side < 0 ? s1 : s2;
      const base = a.side < 0 ? 0.22 : 0.16;
      a.arm.rotation.x = reach - base + s * 0.25 * move + Math.sin(time * 1.5 + a.side) * 0.03;
      a.arm.rotation.z = a.side * (0.11 + (chase || jump ? 0.24 : 0)) + Math.sin(phase * 0.5) * 0.03;
      a.arm.rotation.y = a.side * -0.12 + (jump ? Math.sin(time * 34 + a.side) * 0.11 : 0);
    }

    // eyes flare when hunting
    eyeBright += ((enraged ? 1.8 : chase ? 1.45 : 1.0) - eyeBright) * Math.min(1, dt * 3);
    eyeMat.color.setRGB(0.96 * eyeBright, 0.93 * eyeBright, 0.81 * eyeBright);
    if (blob) blob.material.opacity = 0.58;
  }

  return { root, torso, head, jaw, armGroups: arms, legs, update, eyeMat };
}

/* ================================================================== */
/*  Jumpscare rig (parented to the camera, renders over everything)    */
/* ================================================================== */
export function createJumpscare(camera, T) {
  const rig = new THREE.Group();
  rig.name = 'jumpscareRig';
  rig.visible = false;
  camera.add(rig);

  const c = createCreature(T, { unlit: true, depthTest: false });
  c.root.scale.setScalar(0.95);
  c.root.rotation.y = Math.PI;
  c.root.position.set(0, -2.25, -1.2);
  rig.add(c.root);
  // also give the creature its own warm rim light so PBR(cloth detail) isn't flat even in unlit mode
  rig.traverse((o) => {
    if (o.isMesh) {
      o.frustumCulled = false;
      o.castShadow = false;
      o.receiveShadow = false;
      o.renderOrder = 1200;
    }
    if (o.isSprite) {
      o.material.depthTest = false;
      o.material.depthWrite = false;
      o.material.fog = false;
      o.renderOrder = 1201;
    }
  });

  let active = false;
  let t = 0;

  function start() {
    active = true;
    t = 0;
    rig.visible = true;
    c.root.visible = true;
  }
  function stop() {
    active = false;
    rig.visible = false;
  }
  function update(dt, time) {
    if (!active) return;
    t += dt;
    const lunge = 1 - Math.exp(-t * 16);
    const shake = Math.min(1, t * 8);
    c.root.position.set(
      Math.sin(t * 47) * 0.035 * shake + Math.sin(t * 9) * 0.028,
      -2.25 + Math.sin(t * 39) * 0.035 * shake,
      -1.2 + lunge * 0.3 + Math.sin(t * 29) * 0.028
    );
    c.root.rotation.set(
      Math.sin(t * 33) * 0.045,
      Math.PI + Math.sin(t * 41) * 0.08,
      Math.sin(t * 27) * 0.075
    );
    c.update(dt, time, { speed: 7.5, chase: true, jump: true, enraged: true });
  }
  function getT() {
    return t;
  }
  return { rig, start, stop, update, getT, creature: c };
}

/* ================================================================== */
/*  The roaming monster AI                                             */
/* ================================================================== */
const TAU = Math.PI * 2;
function angleLerp(a, b, t) {
  let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
  return a + d * t;
}

const PATROL_ROUTE = [
  { x: 0.0, z: -34.0, wait: 2.2 },
  { x: 3.7, z: -11.5, wait: 0.8 },
  { x: 3.9, z: 0.0, wait: 0.6 },
  { x: 8.9, z: 25.0, wait: 2.0 },
  { x: 12.0, z: 19.4, wait: 1.4 },
  { x: 0.8, z: 33.0, wait: 1.8 },
  { x: -2.0, z: 12.5, wait: 0.7 },
  { x: -9.8, z: 6.0, wait: 2.0 },
  { x: -10.0, z: -3.4, wait: 1.4 },
  { x: -9.0, z: -11.5, wait: 0.8 },
  { x: 0.0, z: -21.0, wait: 0.8 },
  { x: 0.0, z: -34.0, wait: 2.2 },
];

export class Monster {
  constructor({ scene, T, nav, audio, onChaseStart, onCatch, onLose }) {
    this.nav = nav;
    this.colliders = nav.colliders;
    this.audio = audio;
    this.onChaseStart = onChaseStart || (() => {});
    this.onCatch = onCatch || (() => {});
    this.onLose = onLose || (() => {});
    this.creature = createCreature(T);
    this.root = this.creature.root;
    scene.add(this.root);

    this.pos = { x: 0, z: -33.5 };
    this.heading = Math.PI; // face south down the concourse
    this.root.position.set(this.pos.x, 0, this.pos.z);
    this.root.rotation.y = this.heading;

    this.state = 'patrol';
    this.enraged = false;
    this.waypointIndex = 0;
    this.waitTimer = 2.4;
    this.path = null;
    this.pathIndex = 0;
    this.goal = null;
    this.repathTimer = 0;
    this.currentSpeed = 0;
    this.desiredSpeed = 0;
    this.stuckTimer = 0;
    this.lastMoveCheck = { x: this.pos.x, z: this.pos.z, t: 0 };

    this.lastKnown = { x: 0, z: 38 };
    this.lostTimer = 0;
    this.chaseTime = 0;
    this.visible = false;
    this.approxTimer = 0;
    this.growlTimer = 3;
    this.investigatePos = null;
    this.investigateTimer = 0;
    this.searchTimer = 0;
    this.searchPoints = [];
    this.searchIndex = 0;
    this.searchWait = 0;

    this.hideTargetId = null;
    this.hideTargetPos = null;
    this.hideDwell = 0;
    this.hadLosRecently = 0;
  }

  distanceTo(x, z) {
    return Math.hypot(x - this.pos.x, z - this.pos.z);
  }

  isChasing() {
    return this.state === 'chase';
  }

  _canSee(px, pz, ctx) {
    if (ctx.hidden) return false;
    const dx = px - this.pos.x;
    const dz = pz - this.pos.z;
    const dist = Math.hypot(dx, dz);
    let range = 15.5;
    if (ctx.flashOn) range += 5.5;
    if (ctx.crouched) range *= 0.68;
    if (!ctx.moving) range *= 0.86;
    if (this.enraged) range += 2.5;
    if (ctx.exitOpen) range += 2.0;
    if (dist > range) return false;
    if (dist < 2.5) return segmentClear(this.colliders, this.pos.x, this.pos.z, px, pz);
    const fx = -Math.sin(this.heading);
    const fz = -Math.cos(this.heading);
    const dot = (dx * fx + dz * fz) / (dist || 1);
    // peripheral awareness widens at close range
    const fovCos = dist < 5 ? 0.12 : 0.46;
    if (dot < fovCos) return false;
    return segmentClear(this.colliders, this.pos.x, this.pos.z, px, pz);
  }

  /** Used when the player is about to climb into a hiding spot. */
  notifyHideEnter(spot, px, pz, ctx) {
    const dist = this.distanceTo(px, pz);
    let saw = false;
    if (this.state === 'chase' && dist < 12.5) saw = true;
    else if (this._canSee(px, pz, { ...ctx, hidden: false, crouched: false, moving: true })) saw = true;
    if (saw) {
      this.hideTargetId = spot.id;
      this.hideTargetPos = { x: spot.anchor.x, z: spot.anchor.z };
      this.hideDwell = 0;
      if (this.state !== 'chase') {
        this.state = 'investigate';
        this.investigatePos = { x: spot.stand.x, z: spot.stand.z };
        this.investigateTimer = 9;
        this.path = null;
        this.goal = null;
      }
    }
  }

  notifyHideExit(spotId) {
    if (this.hideTargetId === spotId) {
      this.hideTargetId = null;
      this.hideTargetPos = null;
      this.hideDwell = 0;
    }
  }

  hearNoise(x, z, radius) {
    if (this.state === 'chase' && this.lostTimer < 1.5) return;
    const r = radius * (this.enraged ? 1.25 : 1);
    if (this.distanceTo(x, z) > r) return;
    const jitter = this.enraged ? 1.2 : 1.8;
    const dest = { x: x + (Math.random() - 0.5) * jitter, z: z + (Math.random() - 0.5) * jitter };
    this.investigatePos = dest;
    this.investigateTimer = this.enraged ? 6.5 : 5.2;
    if (this.state !== 'chase') {
      this.state = 'investigate';
      this.path = null;
      this.goal = null;
      this.waitTimer = 0;
    }
  }

  enrageAt(px, pz) {
    this.enraged = true;
    this.state = 'chase';
    this.lastKnown = { x: px, z: pz };
    this.lostTimer = 0;
    this.chaseTime = 0;
    this.repathTimer = 0;
    this.approxTimer = 2.2;
    this.path = null;
    this.goal = null;
    this.audio.howl();
    this.onChaseStart(true);
  }

  _setPathTo(gx, gz, force = false) {
    if (!force && this.goal && Math.hypot(this.goal.x - gx, this.goal.z - gz) < 0.35) return;
    this.goal = { x: gx, z: gz };
    const p = this.nav.findPath(this.pos, this.goal);
    if (p && p.length) {
      this.path = p;
      this.pathIndex = 0;
    } else {
      this.path = null;
    }
  }

  _arrivedAtGoal() {
    return !this.path || this.pathIndex >= this.path.length;
  }

  /** Follows the current path. Returns true when the path is finished. */
  _follow(dt, speed) {
    if (!this.path || this.pathIndex >= this.path.length) return true;
    let target = this.path[this.pathIndex];
    let dx = target.x - this.pos.x;
    let dz = target.z - this.pos.z;
    let d = Math.hypot(dx, dz);
    while (d < 0.24 && this.pathIndex < this.path.length - 1) {
      this.pathIndex++;
      target = this.path[this.pathIndex];
      dx = target.x - this.pos.x;
      dz = target.z - this.pos.z;
      d = Math.hypot(dx, dz);
    }
    if (d < 0.2) {
      if (this.pathIndex >= this.path.length - 1) {
        this.pathIndex = this.path.length;
        return true;
      }
      this.pathIndex++;
      return false;
    }
    const wantedHeading = Math.atan2(-dx, -dz);
    this.heading = angleLerp(this.heading, wantedHeading, 1 - Math.exp(-dt * 7.5));
    const step = Math.min(d, speed * dt);
    this.pos.x += (dx / d) * step;
    this.pos.z += (dz / d) * step;
    resolveCircle(this.colliders, this.pos, 0.3);
    return false;
  }

  _startSearch(cx, cz, enraged) {
    this.state = 'search';
    this.searchPoints = [];
    this.searchIndex = 0;
    this.searchWait = 0.4;
    this.searchTimer = enraged ? 12 : 8.5;
    const count = enraged ? 5 : 4;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * TAU;
      const r = 1.8 + Math.random() * 3.4;
      const gx = Math.max(this.nav.bounds.minX + 1, Math.min(this.nav.bounds.maxX - 1, cx + Math.cos(a) * r));
      const gz = Math.max(this.nav.bounds.minZ + 1, Math.min(this.nav.bounds.maxZ - 1, cz + Math.sin(a) * r));
      const p = this.nav.findPath(this.pos, { x: gx, z: gz });
      if (p && p.length) this.searchPoints.push({ x: gx, z: gz });
    }
    if (!this.searchPoints.length) this.searchPoints.push({ x: cx, z: cz });
    this.path = null;
    this.goal = null;
  }

  _endSearchToPatrol() {
    this.state = 'patrol';
    this.hideTargetId = null;
    this.hideDwell = 0;
    // resume at the nearest patrol waypoint
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < PATROL_ROUTE.length; i++) {
      const d = Math.hypot(PATROL_ROUTE[i].x - this.pos.x, PATROL_ROUTE[i].z - this.pos.z);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    this.waypointIndex = best;
    this.waitTimer = 0.6;
    this.path = null;
    this.goal = null;
  }

  /**
   * @param {number} dt
   * @param {number} time
   * @param {{playerPos:{x:number,z:number}, hidden:boolean, hiddenSpotId:string|null, crouched:boolean, sprinting:boolean, moving:boolean, flashOn:boolean, exitOpen:boolean, alive:boolean, playing:boolean}} ctx
   */
  update(dt, time, ctx) {
    if (!ctx.alive || !ctx.playing) {
      // freeze in place, but keep subtle idle breathing
      this.creature.update(dt, time, { speed: 0, chase: false, enraged: this.enraged });
      this.root.position.set(this.pos.x, 0, this.pos.z);
      this.root.rotation.y = this.heading;
      return;
    }
    const px = ctx.playerPos.x;
    const pz = ctx.playerPos.z;
    const distToPlayer = this.distanceTo(px, pz);

    /* ---------------- perception ---------------- */
    const visible = this._canSee(px, pz, ctx);
    this.visible = visible;
    if (visible) {
      this.hadLosRecently = 0;
      if (this.state !== 'chase') {
        this.state = 'chase';
        this.chaseTime = 0;
        this.lostTimer = 0;
        this.repathTimer = 0;
        this.path = null;
        this.goal = null;
        this.audio.growl(1.15);
        this.onChaseStart(false);
      }
      this.lastKnown.x = px;
      this.lastKnown.z = pz;
      this.lostTimer = 0;
    }

    /* ---------------- catch checks ---------------- */
    if (!ctx.hidden && distToPlayer < 1.25) {
      this.onCatch('open');
      return;
    }
    if (ctx.hidden && ctx.hiddenSpotId && this.hideTargetId === ctx.hiddenSpotId) {
      if (this.state !== 'chase' && this.state !== 'investigate') {
        this.state = 'investigate';
        this.investigatePos = { x: this.hideTargetPos.x, z: this.hideTargetPos.z };
        this.investigateTimer = 9;
        this.path = null;
        this.goal = null;
      }
      if (this.state === 'investigate') {
        this.investigatePos = { x: this.hideTargetPos.x, z: this.hideTargetPos.z };
        this.investigateTimer = Math.max(this.investigateTimer, 2.5);
      }
      const hd = Math.hypot(this.hideTargetPos.x - this.pos.x, this.hideTargetPos.z - this.pos.z);
      if (hd < 1.75) {
        this.hideDwell += dt;
        if (this.hideDwell > 0.95) {
          this.onCatch('hide');
          return;
        }
      } else {
        this.hideDwell = Math.max(0, this.hideDwell - dt * 0.4);
      }
    } else if (!ctx.hidden) {
      this.hideDwell = 0;
    }

    /* ---------------- state machine ---------------- */
    this.desiredSpeed = 0;
    if (this.state === 'patrol') {
      const wp = PATROL_ROUTE[this.waypointIndex % PATROL_ROUTE.length];
      if (this.waitTimer > 0) {
        this.waitTimer -= dt;
        // slowly scan the room while waiting
        this.heading += Math.sin(time * 0.9 + this.waypointIndex) * dt * 0.55;
        if (this.waitTimer <= 0) {
          this._setPathTo(wp.x, wp.z, true);
        }
      } else if (!this.path) {
        this._setPathTo(wp.x, wp.z, true);
        if (!this.path) {
          this.waypointIndex = (this.waypointIndex + 1) % PATROL_ROUTE.length;
          this.waitTimer = 0.4;
        }
      } else {
        const done = this._follow(dt, this.enraged ? 2.75 : 2.05);
        this.desiredSpeed = this.enraged ? 2.75 : 2.05;
        if (done) {
          this.waypointIndex = (this.waypointIndex + 1) % PATROL_ROUTE.length;
          this.waitTimer = wp.wait ?? 1.2;
          this.path = null;
          this.goal = null;
        }
      }
    } else if (this.state === 'investigate') {
      this.investigateTimer -= dt;
      const gp = this.hideTargetId && ctx.hidden
        ? this.hideTargetPos
        : this.investigatePos;
      if (!gp) {
        this._startSearch(this.pos.x, this.pos.z, false);
      } else {
        const gd = Math.hypot(gp.x - this.pos.x, gp.z - this.pos.z);
        if (this._arrivedAtGoal() && gd < 2.6) {
          // arrived: look around nervously
          this.heading += Math.sin(time * 2.1 + Math.sin(time * 0.7) * 2) * dt * 1.6;
          this.desiredSpeed = 0;
          if (this.investigateTimer <= 0) {
            if (this.hideTargetId) {
              // search the area around the suspected hiding spot for a while
              this._startSearch(this.pos.x, this.pos.z, this.enraged);
              this.hideTargetId = null;
            } else {
              this._startSearch(this.pos.x, this.pos.z, this.enraged);
            }
          }
        } else {
          if (!this.path || this.goal?.x !== gp.x || this.goal?.z !== gp.z) {
            this._setPathTo(gp.x, gp.z, true);
          }
          if (this.path) {
            this._follow(dt, this.enraged ? 3.1 : 2.85);
            this.desiredSpeed = this.enraged ? 3.1 : 2.85;
          } else {
            this.investigateTimer -= dt * 2;
            this.heading += dt * 1.2;
          }
        }
      }
    } else if (this.state === 'chase') {
      this.chaseTime += dt;
      const speed = this.enraged ? 5.35 : 4.9;
      this.desiredSpeed = speed;
      if (ctx.hidden && this.hideTargetId === ctx.hiddenSpotId && this.hideTargetPos) {
        this.lastKnown.x = this.hideTargetPos.x;
        this.lastKnown.z = this.hideTargetPos.z;
      }
      if (!visible) {
        this.lostTimer += dt;
        // While enraged, an alarm keeps feeding the creature a rough fix on you.
        if (this.enraged && !ctx.hidden) {
          this.approxTimer -= dt;
          if (this.approxTimer <= 0) {
            this.approxTimer = 2.4;
            if (this.lostTimer > 1.2) {
              this.lastKnown.x = px + (Math.random() - 0.5) * 5.0;
              this.lastKnown.z = pz + (Math.random() - 0.5) * 5.0;
              this.path = null;
              this.goal = null;
            }
          }
        }
        const maxLost = this.enraged ? 5.2 : 4.3;
        if (this.lostTimer > maxLost) {
          const c = { ...this.lastKnown };
          this.onLose();
          this.hideTargetId = null;
          this.hideDwell = 0;
          this._startSearch(c.x, c.z, this.enraged);
        }
      } else {
        this.approxTimer = 1.6;
      }
      if (this.state === 'chase') {
        const ld = Math.hypot(this.lastKnown.x - this.pos.x, this.lastKnown.z - this.pos.z);
        if (ld < 0.85 && !visible) {
          // reached last-known position and nothing is here
          this.lostTimer = Math.max(this.lostTimer, this.enraged ? 4.4 : 3.6);
        }
        this.repathTimer -= dt;
        const goalMoved = !this.goal || Math.hypot(this.goal.x - this.lastKnown.x, this.goal.z - this.lastKnown.z) > 0.55;
        if (this.repathTimer <= 0 || !this.path || goalMoved) {
          this._setPathTo(this.lastKnown.x, this.lastKnown.z, true);
          this.repathTimer = 0.32;
        }
        if (this.path) this._follow(dt, speed);
        else {
          // fallback: lunge straight at the target if no path could be found
          const dx = this.lastKnown.x - this.pos.x;
          const dz = this.lastKnown.z - this.pos.z;
          const dl = Math.hypot(dx, dz) || 1;
          this.heading = angleLerp(this.heading, Math.atan2(-dx, -dz), 1 - Math.exp(-dt * 8));
          this.pos.x += (dx / dl) * speed * dt * 0.5;
          this.pos.z += (dz / dl) * speed * dt * 0.5;
          resolveCircle(this.colliders, this.pos, 0.3);
        }
        // hungry growls while hunting
        this.growlTimer -= dt;
        if (this.growlTimer <= 0) {
          this.audio.growl(0.75);
          this.growlTimer = 2.4 + Math.random() * 2.2;
        }
      }
    } else if (this.state === 'search') {
      this.searchTimer -= dt;
      const sp = this.searchPoints[this.searchIndex];
      if (!sp || this.searchTimer <= 0) {
        this._endSearchToPatrol();
      } else if (this.searchWait > 0) {
        this.searchWait -= dt;
        this.heading += Math.sin(time * 1.9 + this.searchIndex) * dt * 1.3;
        if (this.searchWait <= 0) {
          this.searchIndex++;
          if (this.searchIndex >= this.searchPoints.length || this.searchTimer <= 0) {
            this._endSearchToPatrol();
          } else {
            this.path = null;
            this.goal = null;
          }
        }
      } else {
        const sp2 = this.searchPoints[this.searchIndex];
        if (this._arrivedAtGoal() && Math.hypot(sp2.x - this.pos.x, sp2.z - this.pos.z) < 2.2) {
          this.searchWait = 1.4 + Math.random() * 1.0;
        } else {
          if (!this.path) this._setPathTo(sp2.x, sp2.z, true);
          if (this.path) {
            this._follow(dt, this.enraged ? 3.0 : 2.55);
            this.desiredSpeed = this.enraged ? 3.0 : 2.55;
          } else {
            this.searchWait = 0.3;
          }
        }
      }
    }

    /* ---------------- idle proximity growls ---------------- */
    if (this.state !== 'chase') {
      this.growlTimer -= dt;
      if (this.growlTimer <= 0) {
        if (distToPlayer < 8.5) this.audio.growl(0.42);
        this.growlTimer = 4.5 + Math.random() * 4.5;
      }
    }

    /* ---------------- speed smoothing & animation ---------------- */
    this.currentSpeed += (this.desiredSpeed - this.currentSpeed) * Math.min(1, dt * 5.0);
    // orient toward travel direction while moving, otherwise keep heading
    this.root.position.set(this.pos.x, 0, this.pos.z);
    this.root.rotation.y = this.heading;
    const chaseAnim = this.state === 'chase';
    this.creature.update(dt, time, {
      speed: Math.max(this.currentSpeed, chaseAnim ? 2.2 : 0),
      chase: chaseAnim,
      enraged: this.enraged,
    });
    // bob/shudder when hunting
    if (chaseAnim) {
      this.root.position.y = Math.abs(Math.sin(time * 10.5)) * 0.035;
    }
  }
}
