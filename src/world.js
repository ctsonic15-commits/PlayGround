import * as THREE from 'three';
import {
  makeTextTexture,
  makePosterTexture,
  makeScreenTexture,
  withRepeat,
  rng,
} from './textures.js';

const PI = Math.PI;
const HIP = 6.4; // main corridor ceiling height

/* ------------------------------------------------------------------ */
/*  Small shared canvas textures                                       */
/* ------------------------------------------------------------------ */
function glowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.22, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.2)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function hazardTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const x = c.getContext('2d');
  x.fillStyle = '#17140d';
  x.fillRect(0, 0, 256, 64);
  x.fillStyle = '#c99b20';
  for (let i = -64; i < 320; i += 48) {
    x.beginPath();
    x.moveTo(i, 64);
    x.lineTo(i + 24, 64);
    x.lineTo(i + 88, 0);
    x.lineTo(i + 64, 0);
    x.closePath();
    x.fill();
  }
  x.fillStyle = 'rgba(20,16,10,0.45)';
  for (let i = 0; i < 22; i++) x.fillRect((i * 67) % 256, (i * 23) % 64, 12 + (i % 17), 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function paperTexture() {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 180;
  const x = c.getContext('2d');
  x.fillStyle = '#beb7a5';
  x.fillRect(0, 0, 128, 180);
  x.fillStyle = '#39352e';
  for (let i = 0; i < 12; i++) x.fillRect(14, 22 + i * 11, 50 + ((i * 37) % 48), 3);
  x.fillStyle = '#7c2c24';
  x.fillRect(86, 20, 26, 32);
  x.fillStyle = 'rgba(30,24,16,0.3)';
  x.beginPath();
  x.arc(100, 150, 35, 0, PI * 2);
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ------------------------------------------------------------------ */
/*  buildWorld                                                         */
/* ------------------------------------------------------------------ */
export function buildWorld(scene, renderer, T, audio) {
  const rand = rng(2026);
  const root = new THREE.Group();
  scene.add(root);

  const colliders = []; // { type:'box'|'circle', ..., active }
  const interactPoints = {};
  const hideSpots = [];
  const flickers = [];
  const poweredLights = [];
  const poweredMaterials = [];
  const pickupAnims = [];
  const updates = [];

  const GLOW = glowTexture();
  const HAZARD = hazardTexture();
  const PAPERS = paperTexture();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  /* ----------------------------- helpers --------------------------- */
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const planeGeo = new THREE.PlaneGeometry(1, 1);

  function addBox(parent, mat, w, h, d, x, y, z, opts = {}) {
    const m = new THREE.Mesh(boxGeo, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rz) m.rotation.z = opts.rz;
    m.castShadow = opts.cast !== false;
    m.receiveShadow = opts.receive !== false;
    parent.add(m);
    return m;
  }

  function addPlane(parent, mat, w, h, x, y, z, ry = 0, rx = 0, opts = {}) {
    const m = new THREE.Mesh(planeGeo, mat);
    m.scale.set(w, h, 1);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, opts.rz || 0);
    m.castShadow = false;
    m.receiveShadow = opts.receive !== false;
    if (opts.renderOrder !== undefined) m.renderOrder = opts.renderOrder;
    parent.add(m);
    return m;
  }

  function addCyl(parent, mat, rTop, rBot, h, x, y, z, seg = 16, opts = {}) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, seg, 1, opts.open || false);
    const m = new THREE.Mesh(g, mat);
    m.position.set(x, y, z);
    if (opts.rx) m.rotation.x = opts.rx;
    if (opts.ry) m.rotation.y = opts.ry;
    if (opts.rz) m.rotation.z = opts.rz;
    m.castShadow = opts.cast !== false;
    m.receiveShadow = opts.receive !== false;
    parent.add(m);
    return m;
  }

  /** Cylinder between two points (for arms, branches, pipes, rack frames). */
  const UP = new THREE.Vector3(0, 1, 0);
  function addLimb(parent, mat, a, b, r, r2 = r, opts = {}) {
    const va = new THREE.Vector3(...a);
    const vb = new THREE.Vector3(...b);
    const dir = vb.clone().sub(va);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r2, r, len, opts.seg || 8, 1, false);
    const m = new THREE.Mesh(g, mat);
    m.position.copy(va).add(vb).multiplyScalar(0.5);
    m.quaternion.setFromUnitVectors(UP, dir.normalize());
    m.castShadow = opts.cast !== false;
    m.receiveShadow = opts.receive !== false;
    parent.add(m);
    return m;
  }

  function addCollider(c) {
    const col = { active: true, ...c };
    colliders.push(col);
    return col;
  }

  function addBoxCollider(minX, maxX, minZ, maxZ, extra = {}) {
    const c = addCollider({ type: 'box', minX, maxX, minZ, maxZ, ...extra });
    if (extra.name) colliders[colliders.length - 1].name = extra.name;
    return c;
  }

  function addCircleCollider(x, z, r, extra = {}) {
    return addCollider({ type: 'circle', x, z, r, ...extra });
  }

  /* --------------------------- materials --------------------------- */
  const wallMat = (len, h = HIP) =>
    new THREE.MeshStandardMaterial({
      map: withRepeat(T.wall, Math.max(1, len / 3.2), Math.max(1, h / 3.2)),
      roughness: 0.93,
      metalness: 0.02,
      color: 0xb9b6aa,
    });

  const wainscotMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.wood, 1, 1),
    color: 0x4a4038,
    roughness: 0.82,
    metalness: 0.05,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b1d1d, roughness: 0.55, metalness: 0.65 });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x24282a, roughness: 0.48, metalness: 0.75 });
  const rustyMetal = new THREE.MeshStandardMaterial({ color: 0x4b3a2d, roughness: 0.78, metalness: 0.45 });
  const paleMetal = new THREE.MeshStandardMaterial({ color: 0x9a9e9b, roughness: 0.42, metalness: 0.72 });
  const concreteMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.concrete, 2, 2),
    color: 0xbcbcb4,
    roughness: 0.95,
    metalness: 0.02,
  });
  const ceilingMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.ceiling, 6, 20),
    color: 0x8f908a,
    roughness: 0.96,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.wood, 2, 2),
    color: 0x9b7a5a,
    roughness: 0.7,
    metalness: 0.04,
  });
  const woodDark = new THREE.MeshStandardMaterial({
    map: withRepeat(T.wood, 2, 2),
    color: 0x5c4636,
    roughness: 0.8,
  });
  const blackMat = new THREE.MeshStandardMaterial({ color: 0x08090a, roughness: 0.85 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x14212a,
    roughness: 0.16,
    metalness: 0.35,
    transparent: true,
    opacity: 0.62,
    envMapIntensity: 0.6,
  });
  const fabricMat = (color, rough = 0.92) => new THREE.MeshStandardMaterial({ color, roughness: rough });
  const hazardMat = new THREE.MeshStandardMaterial({ map: HAZARD, roughness: 0.65, metalness: 0.25 });
  const paperMat = new THREE.MeshStandardMaterial({
    map: PAPERS,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  const candleMat = new THREE.MeshStandardMaterial({ color: 0xfff1cf, roughness: 0.8 });
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a93a, roughness: 0.28, metalness: 0.95, emissive: 0x4d3608, emissiveIntensity: 0.8 });
  const redGlowMat = new THREE.MeshStandardMaterial({ color: 0xff3b2f, emissive: 0xff2015, emissiveIntensity: 2.4, roughness: 0.4 });
  const greenGlowMat = new THREE.MeshStandardMaterial({ color: 0x5cff9e, emissive: 0x20ff7c, emissiveIntensity: 2.2, roughness: 0.4 });
  const deadLeafMat = new THREE.MeshStandardMaterial({ color: 0x3b3020, roughness: 0.95, side: THREE.DoubleSide });
  const deadBranchMat = new THREE.MeshStandardMaterial({ color: 0x2f2419, roughness: 0.9 });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.concrete, 1, 1),
    color: 0x8e8d84,
    roughness: 0.9,
  });

  /* ---------------------- lighting essentials ---------------------- */
  const hemi = new THREE.HemisphereLight(0x4d5f78, 0x0c0c0e, 0.34);
  scene.add(hemi);
  const ambient = new THREE.AmbientLight(0x30343c, 0.28);
  scene.add(ambient);

  function addPointLight(color, intensity, distance, x, y, z, opts = {}) {
    const l = new THREE.PointLight(color, intensity, distance, opts.decay ?? 2);
    l.position.set(x, y, z);
    scene.add(l);
    if (opts.flicker) {
      flickers.push({
        light: l,
        base: intensity,
        speed: opts.speed ?? 7,
        amount: opts.amount ?? 0.45,
        seed: opts.seed ?? Math.random() * 100,
        mat: opts.mat || null,
        matBase: opts.matBase ?? 1.8,
        broken: opts.broken ?? false,
        active: true,
        on: opts.on ?? true,
      });
    }
    return l;
  }

  /* ================================================================ */
  /*  FLOOR                                                           */
  /* ================================================================ */
  const floorMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.floor.map, 36 / 5.2, 90 / 5.2),
    roughnessMap: withRepeat(T.floor.roughnessMap, 36 / 5.2, 90 / 5.2),
    bumpMap: withRepeat(T.floor.bumpMap, 36 / 5.2, 90 / 5.2),
    bumpScale: 0.04,
    roughness: 0.78,
    metalness: 0.12,
    color: 0xb7b4a8,
  });
  const floor = addPlane(root, floorMat, 37, 90, 0, 0, -2, 0, -PI / 2);
  floor.receiveShadow = true;
  floor.name = 'floor';

  /* ================================================================ */
  /*  WALLS & ARCHITECTURE                                            */
  /* ================================================================ */
  const WX = 6.7; // corridor wall centre x
  const WT = 0.45;

  function wallXZ(x0, z0, x1, z1, h = HIP, opts = {}) {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = Math.abs(x1 - x0);
    const d = Math.abs(z1 - z0);
    let mesh;
    if (opts.mat) {
      mesh = addBox(root, opts.mat, w, h, d, cx, opts.y0 ?? h / 2, cz, { cast: opts.cast ?? true });
    } else {
      const len = Math.max(w, d);
      // Use UV-friendly material on long faces
      const mat = wallMat(len, h);
      mesh = addBox(root, mat, w, h, d, cx, opts.y0 ?? h / 2, cz, { cast: opts.cast ?? true });
    }
    if (opts.collide !== false) addBoxCollider(Math.min(x0, x1), Math.max(x0, x1), Math.min(z0, z1), Math.max(z0, z1));
    return mesh;
  }

  // Corridor perimeter walls (solid segments), with storefront openings left open.
  const eastSolids = [
    [-42, -26.2],
    [-26.2, -22.5],
    [-18.5, -1.0],
    [8.5, 19.5],
    [32.5, 42],
  ];
  const westSolids = [
    [-42, -7.7],
    [-4.5, 15.0],
    [17.0, 42],
  ];
  for (const [z0, z1] of eastSolids) {
    wallXZ(WX - WT / 2, z0, WX + WT / 2, z1);
  }
  for (const [z0, z1] of westSolids) {
    wallXZ(-WX - WT / 2, z0, -WX + WT / 2, z1);
  }

  // Headers over openings (visual only)
  function header(side, z0, z1, bottom = 4.2, top = HIP) {
    const x = side === 'east' ? WX : -WX;
    const h = top - bottom;
    addBox(root, wallMat(z1 - z0, h), WT + 0.06, h, z1 - z0, x, bottom + h / 2, (z0 + z1) / 2);
  }
  header('east', 19.5, 32.5);
  header('east', -1.0, 8.5);
  header('east', -22.5, -18.5, 4.05);
  header('west', -4.5, 10.5);
  header('west', 15.0, 17.0, 3.2);

  // Side rooms: perimeter walls, floors, ceilings
  function roomShell({ x0, x1, z0, z1, h = 4.35, floorMat: fMat, ceilMat, wallHeight = h }) {
    // north, south, east, west (each 0.4 thick)
    wallXZ(x0, z0 - 0.2, x1 + 0.1, z0 + 0.2, wallHeight);
    wallXZ(x0, z1 - 0.2, x1 + 0.1, z1 + 0.2, wallHeight);
    wallXZ(x1 - 0.1, z0 - 0.2, x1 + 0.25, z1 + 0.2, wallHeight);
    wallXZ(x0 - 0.25, z0 - 0.2, x0 + 0.1, z1 + 0.2, wallHeight);
    // floor overlay
    if (fMat) {
      const f = addPlane(root, fMat, x1 - x0 + 0.5, z1 - z0 + 0.5, (x0 + x1) / 2, 0.012, (z0 + z1) / 2, 0, -PI / 2);
      f.receiveShadow = true;
    }
    // ceiling
    if (ceilMat) {
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      const c = addBox(root, ceilMat, x1 - x0 + 0.6, 0.22, z1 - z0 + 0.6, cx, h + 0.11, cz, { cast: false });
      c.receiveShadow = true;
    }
  }

  /* ---- room floors & ceilings ---- */
  const foodFloorMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.terrazzo, 3.2, 5),
    roughness: 0.62,
    metalness: 0.08,
    color: 0xb8b0a0,
  });
  roomShell({
    x0: 6.7, x1: 17.7, z0: 16.8, z1: 35.2, h: 4.35,
    floorMat: foodFloorMat,
    ceilMat: new THREE.MeshStandardMaterial({ map: withRepeat(T.ceiling, 3, 5), color: 0x8a8378, roughness: 0.95 }),
  });

  const carpetMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.carpet, 2.5, 4.5),
    roughness: 0.96,
    color: 0xb8b2c8,
  });
  roomShell({
    x0: 6.7, x1: 14.7, z0: -4.2, z1: 11.7, h: 3.9,
    floorMat: carpetMat,
    ceilMat: new THREE.MeshStandardMaterial({ color: 0x15131d, roughness: 0.95 }),
  });

  const secFloorMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.concrete, 2, 2.5),
    color: 0x8f9694,
    roughness: 0.72,
    metalness: 0.12,
  });
  roomShell({
    x0: 6.7, x1: 14.7, z0: -26.2, z1: -15.8, h: 3.35,
    floorMat: secFloorMat,
    ceilMat: new THREE.MeshStandardMaterial({ color: 0x1e2223, roughness: 0.9 }),
  });

  const deptFloorMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.wood, 4.5, 8.5),
    color: 0x6e5a48,
    roughness: 0.74,
    metalness: 0.04,
  });
  roomShell({
    x0: -17.7, x1: -6.7, z0: -7.7, z1: 13.7, h: 4.35,
    floorMat: deptFloorMat,
    ceilMat: new THREE.MeshStandardMaterial({ color: 0x1a1714, roughness: 0.96 }),
  });

  const stockFloorMat = new THREE.MeshStandardMaterial({
    map: withRepeat(T.concrete, 3.5, 3.5),
    color: 0x84827a,
    roughness: 0.88,
  });
  roomShell({
    x0: -14.7, x1: -6.7, z0: 13.6, z1: 23.4, h: 3.4,
    floorMat: stockFloorMat,
    ceilMat: new THREE.MeshStandardMaterial({ map: withRepeat(T.concrete, 3, 3), color: 0x555550, roughness: 0.96 }),
  });

  // Corridor ceiling (with open atrium over z=-14..2)
  const ceilNorth = addBox(root, ceilingMat, 13.6, 0.24, 28, 0, HIP + 0.12, -28, { cast: false });
  ceilNorth.receiveShadow = true;
  const ceilSouth = addBox(root, ceilingMat, 13.6, 0.24, 40, 0, HIP + 0.12, 22, { cast: false });
  ceilSouth.receiveShadow = true;

  // North & south end walls
  wallXZ(-WX - WT / 2, -42.35, -3.05, -41.95, HIP);
  wallXZ(3.05, -42.35, WX + WT / 2, -41.95, HIP);
  wallXZ(-WX - WT / 2, 41.95, WX + WT / 2, 42.35, HIP);

  // Exit vestibule walls (beyond the gate)
  wallXZ(-4.05, -46.1, -3.65, -42.3, 4.2);
  wallXZ(3.65, -46.1, 4.05, -42.3, 4.2);
  wallXZ(-4.05, -46.3, 4.05, -45.7, 4.3);
  addBox(root, new THREE.MeshStandardMaterial({ color: 0x1f2324, roughness: 0.9 }), 8.4, 0.24, 4.4, 0, 4.2, -44.2, { cast: false });
  addPlane(root, new THREE.MeshStandardMaterial({ map: withRepeat(T.floor.map, 1.5, 1), color: 0x8a8d86, roughness: 0.5, metalness: 0.1 }), 8.0, 4.2, 0, 0.014, -44.1, 0, -PI / 2);
  // glowing doorway at the far end of the vestibule
  const exitDaylight = new THREE.MeshBasicMaterial({ color: 0xdfffe9, toneMapped: false });
  const vestEndGlow = addPlane(root, exitDaylight, 5.6, 3.9, 0, 1.95, -45.68, 0, 0, { receive: false });
  vestEndGlow.material.color.multiplyScalar(1.6);
  const exitLight = new THREE.PointLight(0xcfffdf, 14, 16, 1.8);
  exitLight.position.set(0, 2.5, -44.2);
  scene.add(exitLight);

  // Wall colliders for far vestibule end (stop player at glowing door)
  addBoxCollider(-4.1, 4.1, -46.0, -45.6, { name: 'vestibuleEnd' });

  /* ================================================================ */
  /*  SKYLIGHT ATRIUM                                                 */
  /* ================================================================ */
  {
    const upperMat = wallMat(16, 3.2);
    // upper side walls
    addBox(root, upperMat, 0.45, 3.4, 16, WX, HIP + 1.7, -6);
    addBox(root, upperMat, 0.45, 3.4, 16, -WX, HIP + 1.7, -6);
    // roof glass
    const roofMat = new THREE.MeshBasicMaterial({ color: 0x11243c, transparent: true, opacity: 0.82, side: THREE.DoubleSide });
    addPlane(root, roofMat, 13.4, 16.2, 0, 9.7, -6, PI / 2, -PI / 2, { receive: false });
    // moonlit panes
    const moonPaneMat = new THREE.MeshBasicMaterial({ color: 0x5c86bb, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
    addPlane(root, moonPaneMat, 4.2, 5.0, -2.2, 9.55, -7.6, PI / 2, -PI / 2, { receive: false });
    addPlane(root, moonPaneMat, 2.6, 3.4, 3.1, 9.53, -2.0, PI / 2, -PI / 2, { receive: false });
    addPlane(root, moonPaneMat, 1.4, 2.0, -0.4, 9.5, -10.6, PI / 2, -PI / 2, { receive: false });
    // trusses & ribs
    for (let z = -14; z <= 2.01; z += 2.66) {
      addBox(root, darkMetal, 13.4, 0.18, 0.22, 0, 9.45, z, { cast: false });
      addLimb(root, darkMetal, [-6.5, 9.35, z], [-4.8, 8.55, z], 0.06, 0.06, { cast: false });
      addLimb(root, darkMetal, [6.5, 9.35, z], [4.8, 8.55, z], 0.06, 0.06, { cast: false });
    }
    for (const x of [-4.6, -1.55, 1.55, 4.6]) {
      addBox(root, darkMetal, 0.16, 0.22, 16, x, 9.4, -6, { cast: false });
    }
    // roof edge beams
    addBox(root, frameMat, 13.5, 0.5, 0.5, 0, 6.25, 2.05, { cast: false });
    addBox(root, frameMat, 13.5, 0.5, 0.5, 0, 6.25, -14.05, { cast: false });

    // moonlight pools
    const moon1 = new THREE.SpotLight(0x88aee6, 280, 26, 0.72, 0.85, 1.75);
    moon1.position.set(-1.6, 9.3, -6.4);
    moon1.target.position.set(-0.4, 0, -6.2);
    scene.add(moon1, moon1.target);
    const moon2 = new THREE.SpotLight(0x6f96d6, 85, 16, 0.6, 0.9, 1.8);
    moon2.position.set(3.1, 9.2, -2.2);
    moon2.target.position.set(2.3, 0, -2.0);
    scene.add(moon2, moon2.target);

    // volumetric shaft
    const shaftMat = new THREE.MeshBasicMaterial({
      color: 0x7fa8de,
      transparent: true,
      opacity: 0.036,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    });
    addCyl(root, shaftMat, 2.2, 3.6, 9.2, -1.0, 4.65, -6.5, 24, { open: true, cast: false, receive: false });

    // hanging banners
    const bannerMat = new THREE.MeshStandardMaterial({
      map: makeTextTexture({ width: 256, height: 1024, bg: '#341216', title: 'MERIDIAN', sub: '', color: '#c8ad7e', glow: '#6e241d', titleSize: 120, bgAlpha: 1, border: '#8a6b41' }),
      roughness: 0.95,
      side: THREE.DoubleSide,
      transparent: true,
    });
    // texture text will be rotated via plane geometry rotation
    const b1 = addPlane(root, bannerMat, 6.0, 1.5, -6.38, 7.75, -5.6, PI / 2, 0, { renderOrder: 1 });
    b1.material.map.center.set(0.5, 0.5);
    b1.material.map.rotation = -PI / 2;
    const b2 = addPlane(root, bannerMat, 6.0, 1.5, 6.38, 7.75, -8.4, -PI / 2, 0, { renderOrder: 1 });
    b2.material = bannerMat.clone();
    b2.material.map = bannerMat.map.clone();
    b2.material.map.center.set(0.5, 0.5);
    b2.material.map.rotation = PI / 2;
    b2.material.map.needsUpdate = true;
  }

  /* ================================================================ */
  /*  FACADE HELPERS                                                  */
  /* ================================================================ */
  const innerX = (side) => (side === 'east' ? WX - WT / 2 : -WX + WT / 2);
  const faceX = (side, offset = 0.02) => innerX(side) + (side === 'east' ? -offset : offset);
  const faceRY = (side) => (side === 'east' ? -PI / 2 : PI / 2);

  function wallPlane(side, mat, width, height, y, zCenter, offset = 0.02) {
    return addPlane(root, mat, width, height, faceX(side, offset), y, zCenter, faceRY(side), 0, { receive: true });
  }

  function signPlane(side, title, opts = {}) {
    const {
      z = 0, y = 4.85, w = 5.4, h = 1.25, color = '#e9e2cf', glow = '#ffd9a0', bg = '#08090a',
      sub = '', font = '800', titleSize = 150, subSize = 38, stripes = false, offset = 0.06, bgAlpha = 1,
      intensity = 1.7, border = null, flicker = false, seed = 1, off = false,
    } = opts;
    const tex = makeTextTexture({
      width: Math.round(w * 170), height: Math.round(h * 170), bg, title, sub, color, glow, font, titleSize, subSize, stripes,
      bgAlpha, border,
    });
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: bgAlpha < 1, toneMapped: false, side: THREE.DoubleSide });
    mat.color.setScalar(off ? 0.08 : intensity);
    const m = wallPlane(side, mat, w, h, y, z, offset);
    const entry = { mesh: m, mat, base: intensity, off, seed, flicker: false, kind: 'sign' };
    if (flicker) {
      entry.flicker = true;
      flickers.push(entry);
    }
    return entry;
  }

  function shutterFacade(side, z0, z1, title, opts = {}) {
    const zc = (z0 + z1) / 2;
    const w = z1 - z0;
    const {
      color = '#ece4cf', glow = '#ffbb77', sub = '', y0 = 0.2, top = 3.95, signY = 4.72, signH = 1.05,
      shutterH = null, dark = false, seed = 3,
    } = opts;
    const sh = shutterH ?? top - y0;
    const shMat = new THREE.MeshStandardMaterial({
      map: withRepeat(T.shutter, 1, 1),
      roughness: 0.68,
      metalness: 0.42,
      color: dark ? 0x88857c : 0xcfcdc4,
    });
    // frame surround
    addBox(root, frameMat, 0.12, sh + 0.34, w + 0.22, faceX(side, 0.045), y0 + sh / 2 + 0.02, zc);
    // shutter plane
    const plane = wallPlane(side, shMat, w - 0.16, sh, y0 + sh / 2, zc, 0.115);
    plane.material.map.repeat.set(Math.max(1, (w - 0.16) / 2.6), Math.max(1, sh / 2.6));
    // pilasters
    addBox(root, frameMat, 0.26, top + 0.35, 0.32, faceX(side, 0.13), (top + 0.35) / 2, z0 + 0.02);
    addBox(root, frameMat, 0.26, top + 0.35, 0.32, faceX(side, 0.13), (top + 0.35) / 2, z1 - 0.02);
    // sign board
    addBox(root, frameMat, 0.14, signH + 0.22, Math.min(w - 0.4, 5.5) + 0.25, faceX(side, 0.07), signY, zc);
    signPlane(side, title, {
      z: zc, y: signY, w: Math.min(w - 0.6, 5.2), h: signH, color, glow, sub, titleSize: sub ? 138 : 150, subSize: 34, offset: 0.15, flicker: true, seed,
    });
    return { plane, zc };
  }

  function glassFacade(side, z0, z1, title, opts = {}) {
    const zc = (z0 + z1) / 2;
    const w = z1 - z0;
    const { color = '#e9e2cf', glow = '#ffd9a0', sub = '', panels = 3, seed = 9, brightness = 1.5 } = opts;
    const top = 3.85;
    addBox(root, frameMat, 0.14, top + 0.3, w + 0.2, faceX(side, 0.05), (top + 0.3) / 2, zc);
    wallPlane(side, glassMat.clone(), w - 0.2, top - 0.2, top / 2 + 0.05, zc, 0.13).material.opacity = 0.72;
    // mullions
    const step = (w - 0.2) / panels;
    for (let i = 0; i <= panels; i++) {
      const z = z0 + 0.1 + step * i;
      addBox(root, frameMat, 0.2, top, 0.13, faceX(side, 0.17), top / 2, z);
    }
    addBox(root, frameMat, 0.2, 0.12, w - 0.2, faceX(side, 0.17), 2.4, zc);
    addBox(root, frameMat, 0.24, 0.22, w + 0.2, faceX(side, 0.18), 0.13, zc);
    addBox(root, frameMat, 0.16, 1.25 + 0.2, Math.min(w - 0.3, 5.2) + 0.25, faceX(side, 0.09), 4.75, zc);
    signPlane(side, title, {
      z: zc, y: 4.75, w: Math.min(w - 0.5, 4.9), h: 1.2, color, glow, sub, titleSize: sub ? 138 : 156, subSize: 34, offset: 0.18,
      flicker: true, seed, intensity: brightness,
    });
  }

  function poster(z, y, side, kind, w = 1.15, h = 1.62, seed = 1, offset = 0.05) {
    const tex = makePosterTexture(kind, seed);
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.92, side: THREE.DoubleSide, color: 0xb8b3a6 });
    return wallPlane(side, mat, w, h, y, z, offset);
  }

  function fuseboxBuild() {}

  // ==== WORLD PART 2 CONTINUES BELOW ====

  /* ================================================================ */
  /*  STOREFRONTS & SIGNAGE                                           */
  /* ================================================================ */
  // East side
  shutterFacade('east', -41.2, -34.0, 'GOLDEN HOUR', {
    color: '#ffe4ae', glow: '#d5a14a', sub: 'FINE JEWELRY · EST. 1987', seed: 11,
  });
  poster(-33.25, 2.15, 'east', 'missing', 1.1, 1.55, 2);
  poster(-32.0, 2.15, 'east', 'notice', 1.1, 1.55, 4);
  // (Locker bank E1 sits at z = -30.9)

  // Directory pillar north-east
  poster(-24.35, 2.2, 'east', 'directory', 1.7, 2.35, 5);
  addBox(root, frameMat, 0.16, 3.05, 2.3, faceX('east', 0.06), 2.2, -24.35);

  shutterFacade('east', -17.6, -12.2, 'VOLT ELECTRONICS', {
    color: '#a9e4ff', glow: '#3aa2d8', sub: 'TV · HI-FI · REPAIRS', seed: 17,
  });
  poster(-11.55, 1.75, 'east', 'sale', 0.92, 1.32, 7);
  // (Locker bank E2 sits at z = -9.7)
  poster(-7.15, 2.1, 'east', 'missing', 1.15, 1.62, 9);
  poster(-5.45, 2.1, 'east', 'sale', 1.15, 1.62, 11);
  poster(-3.75, 2.1, 'east', 'notice', 1.15, 1.62, 13);
  poster(-2.05, 2.1, 'east', 'directory', 1.25, 1.72, 15);

  signPlane('east', 'STARLIGHT ARCADE', {
    z: 3.75, y: 4.98, w: 7.8, h: 1.55, color: '#ffb3ec', glow: '#ff2fae', sub: 'TOKENS · PRIZES · OPEN FOREVER',
    titleSize: 138, subSize: 34, stripes: true, intensity: 2.2, flicker: true, seed: 19, offset: 0.075,
  });
  // vertical neon blade sign at the arcade corner
  {
    const blade = signPlane('east', 'ARCADE', {
      z: 8.1, y: 3.25, w: 1.15, h: 2.6, color: '#8ff7ff', glow: '#19d9ff', sub: '', titleSize: 205,
      intensity: 2.4, flicker: true, seed: 21, offset: 0.32, bgAlpha: 0.96, border: '#2bd7ff',
    });
    blade.mesh.material.map.center.set(0.5, 0.5);
    blade.mesh.material.map.rotation = PI / 2;
  }

  // Electrical nook
  addBox(root, new THREE.MeshStandardMaterial({ color: 0x51554f, roughness: 0.7, metalness: 0.4 }), 0.08, 2.0, 2.7, faceX('east', 0.035), 1.45, 10.0);
  wallPlane('east', new THREE.MeshBasicMaterial({
    map: makeTextTexture({ width: 512, height: 120, bg: '#8a6a12', title: 'HIGH VOLTAGE', sub: '', color: '#15130c', glow: '#000000', titleSize: 88, subSize: 1 }), toneMapped: false,
    color: new THREE.Color(0.6, 0.6, 0.6),
  }), 1.8, 0.42, 2.82, 10.0, 0.09);

  shutterFacade('east', 11.9, 19.0, 'ECHO RECORDS', {
    color: '#ffc3a6', glow: '#ff6a3a', sub: 'VINYL · TAPES · CDS', seed: 23,
  });

  // Food Court portal
  signPlane('east', 'FOOD COURT', {
    z: 26.0, y: 5.02, w: 8.8, h: 1.65, color: '#fff2c8', glow: '#ffb347', sub: 'OPEN LATE · ALL NIGHT',
    titleSize: 172, subSize: 40, stripes: true, intensity: 2.0, flicker: true, seed: 27, offset: 0.075,
  });

  glassFacade('east', 33.2, 41.2, 'CINEMA 4', {
    color: '#ffe0be', glow: '#ff5b3a', sub: 'NOW SHOWING · THE LAST SHOW', panels: 4, seed: 31, brightness: 1.7,
  });
  // Cinema poster cases
  {
    const pmat = new THREE.MeshStandardMaterial({ map: makePosterTexture('sale', 33), roughness: 0.5, color: 0x9a958a });
    const pmat2 = new THREE.MeshStandardMaterial({ map: makePosterTexture('notice', 34), roughness: 0.5, color: 0x9a958a });
    addBox(root, frameMat, 0.12, 1.85, 1.22, faceX('east', 0.26), 1.7, 34.5);
    addPlane(root, pmat, 1.02, 1.6, faceX('east', 0.33), 1.7, 34.5, faceRY('east'));
    addBox(root, frameMat, 0.12, 1.85, 1.22, faceX('east', 0.26), 1.7, 39.8);
    addPlane(root, pmat2, 1.02, 1.6, faceX('east', 0.33), 1.7, 39.8, faceRY('east'));
  }

  // West side
  shutterFacade('west', -41.0, -34.2, 'MERIDIAN PHARMACY', {
    color: '#c3ffe4', glow: '#32d68a', sub: 'PRESCRIPTIONS · SUNDRIES', seed: 41,
  });
  shutterFacade('west', -33.3, -26.2, 'TOY WORLD', {
    color: '#ffe8a0', glow: '#ffae2a', sub: 'EVERY CHILD DESERVES WONDER', seed: 47,
  });
  poster(-24.85, 2.1, 'west', 'directory', 1.55, 2.15, 6);
  shutterFacade('west', -21.9, -15.2, 'SHOE PALACE', {
    color: '#ffd8bf', glow: '#ff7b4a', sub: 'SNEAKERS · FORMAL · REPAIR', seed: 53,
  });
  poster(-14.95, 1.75, 'west', 'missing', 0.92, 1.32, 55);
  // (Locker bank W2 sits at z = -12.8)
  poster(-10.95, 2.1, 'west', 'notice', 1.0, 1.42, 57);
  poster(-9.55, 2.1, 'west', 'missing', 1.0, 1.42, 58);
  poster(-8.2, 2.1, 'west', 'sale', 1.0, 1.42, 59);

  signPlane('west', 'MERIDIAN & CO.', {
    z: 3.0, y: 5.0, w: 8.8, h: 1.65, color: '#f6ead4', glow: '#e2b56e', sub: 'DEPARTMENT STORE · EST. 1987',
    titleSize: 158, subSize: 38, intensity: 1.85, flicker: true, seed: 61, offset: 0.075,
  });

  // Staff lockers sign + Stockroom door sign
  wallPlane('west', new THREE.MeshBasicMaterial({
    map: makeTextTexture({ width: 768, height: 180, bg: '#17201d', title: 'STAFF LOCKERS', sub: 'AUTHORIZED EMPLOYEES ONLY', color: '#e7dcc2', glow: '#c59a55', titleSize: 100, subSize: 26, border: '#4f5c54' }),
    toneMapped: false, color: new THREE.Color(0.72, 0.72, 0.72),
  }), 2.7, 0.64, 3.0, 12.8, 0.06);

  signPlane('west', 'STOCKROOM', {
    z: 16.0, y: 4.72, w: 3.4, h: 1.22, color: '#f2ddb5', glow: '#d8973c', sub: 'STAFF ONLY · NO PUBLIC ACCESS',
    titleSize: 160, subSize: 28, intensity: 1.7, flicker: true, seed: 63, offset: 0.075,
  });
  // key-card reader pillar beside stock door
  addBox(root, frameMat, 0.14, 1.4, 0.28, faceX('west', 0.08), 1.6, 14.62);

  shutterFacade('west', 17.6, 24.6, 'SPORTSWORLD', {
    color: '#c7ddff', glow: '#4b8ee8', sub: 'RUN · TRAIN · REPEAT', seed: 67,
  });
  shutterFacade('west', 25.2, 32.2, 'SWEET HEARTS', {
    color: '#ffd3e8', glow: '#ff5ea8', sub: 'CANDY · SODA · ICE CREAM', seed: 71,
  });
  shutterFacade('west', 33.0, 40.8, 'COMING SOON', {
    color: '#d8c7a5', glow: '#8a6b3c', sub: 'A NEW EXPERIENCE IS ON ITS WAY', seed: 77, dark: true,
  });
  // plywood planks nailed over the empty storefront
  for (const [y, ang, len] of [[1.35, 0.2, 7.3], [2.15, -0.17, 7.4], [2.95, 0.13, 7.2], [0.62, -0.06, 7.45]]) {
    addBox(root, woodMat, 0.07, 0.28, len, faceX('west', 0.19), y, 36.9, { rx: ang });
  }

  // Portal columns
  function portalColumns(side, z0, z1, top = HIP) {
    for (const z of [z0, z1]) {
      addBox(root, frameMat, 0.5, top, 0.46, side === 'east' ? WX - 0.2 : -WX + 0.2, top / 2, z);
      addBox(root, wainscotMat, 0.54, 0.5, 0.5, side === 'east' ? WX - 0.2 : -WX + 0.2, 0.25, z);
    }
  }
  portalColumns('east', 19.5, 32.5);
  portalColumns('east', -1.0, 8.5);
  portalColumns('east', -22.5, -18.5);
  portalColumns('west', -4.5, 10.5);
  portalColumns('west', 15.0, 17.0, 3.2);

  // South end: boarded mall entrance + faded logo
  {
    const mat = new THREE.MeshBasicMaterial({
      map: makeTextTexture({ width: 1600, height: 420, bg: '#000000', title: 'MERIDIAN', sub: 'MALL & PROMENADE · EST. 1987', color: '#cdbd9a', glow: '#7e5f32', titleSize: 270, subSize: 52, bgAlpha: 0 }),
      transparent: true, toneMapped: false, depthWrite: false,
    });
    mat.color.setScalar(0.55);
    addPlane(root, mat, 9.4, 2.5, 0, 4.65, 41.92, PI, 0, { receive: false });
    // boarded doors
    addBox(root, frameMat, 6.4, 3.2, 0.16, 0, 1.6, 41.84);
    addBox(root, blackMat, 5.8, 2.8, 0.1, 0, 1.45, 41.74).material = glassMat.clone();
    for (const [y, ang] of [[0.7, 0.13], [1.45, -0.1], [2.2, 0.08], [2.75, -0.15]]) {
      addBox(root, woodMat, 6.8, 0.3, 0.08, 0, y, 41.68, { rz: ang });
    }
    // door handles chained
    addBox(root, rustMetal, 0.12, 0.5, 0.12, -0.3, 1.35, 41.62);
    addBox(root, rustMetal, 0.12, 0.5, 0.12, 0.3, 1.35, 41.62);
  }

  // Dark wainscot skirting along solid corridor walls
  for (const side of ['east', 'west']) {
    const x = side === 'east' ? faceX('east', 0.025) : faceX('west', 0.025);
    for (const [z0, z1] of side === 'east' ? eastSolids : westSolids) {
      addBox(root, wainscotMat, 0.06, 0.34, z1 - z0, x, 0.17, (z0 + z1) / 2, { cast: false });
      addBox(root, frameMat, 0.075, 0.07, z1 - z0, x, 0.36, (z0 + z1) / 2, { cast: false });
    }
  }

  // ==== WORLD PART 3 CONTINUES BELOW ====

  /* ================================================================ */
  /*  STAFF LOCKERS (hiding spots)                                    */
  /* ================================================================ */
  const lockerBodyMat = new THREE.MeshStandardMaterial({ color: 0x33433c, roughness: 0.58, metalness: 0.55 });
  const lockerDoorMat = new THREE.MeshStandardMaterial({ color: 0x46594f, roughness: 0.52, metalness: 0.55 });
  const lockerDarkMat = new THREE.MeshStandardMaterial({ color: 0x0c0f0e, roughness: 0.9 });
  const handleMat = new THREE.MeshStandardMaterial({ color: 0xa7aba6, roughness: 0.3, metalness: 0.9 });

  function lockerBank(side, zCenter, count, interactiveIdx, id) {
    const unitW = 0.64;
    const bankW = unitW * count;
    const depth = 0.52;
    const h = 2.0;
    const s = side === 'east' ? 1 : -1;
    const wallFace = innerX(side);
    const bodyX = wallFace - s * (depth / 2 + 0.025);
    addBox(root, frameMat, depth + 0.08, 0.1, bankW + 0.12, bodyX, h + 0.05, zCenter);
    addBox(root, lockerBodyMat, depth, h, bankW + 0.04, bodyX, h / 2, zCenter);
    addBox(root, frameMat, depth + 0.04, 0.12, bankW + 0.08, bodyX, 0.07, zCenter);
    const doorX = wallFace - s * (depth + 0.035);
    let interactiveDoor = null;
    for (let i = 0; i < count; i++) {
      const z = zCenter - bankW / 2 + unitW * (i + 0.5);
      const g = new THREE.Group();
      g.position.set(doorX, 0, z);
      root.add(g);
      addBox(g, lockerDoorMat, 0.035, h - 0.18, unitW - 0.06, 0, 1.03, 0);
      // louvers
      for (let k = 0; k < 4; k++) {
        addBox(g, lockerDarkMat, 0.045, 0.035, unitW - 0.24, -s * 0.005, 1.6 + k * 0.065, 0);
      }
      // number plate
      const numTex = makeTextTexture({ width: 128, height: 128, bg: '#1c2521', title: String(i + 1 + (side === 'east' ? 10 : 20)), sub: '', color: '#cfc6aa', glow: '#000000', titleSize: 86, subSize: 1 });
      const numMat = new THREE.MeshBasicMaterial({ map: numTex, toneMapped: false });
      numMat.color.setScalar(0.55);
      addPlane(g, numMat, 0.17, 0.17, -s * 0.022, 1.84, 0, side === 'east' ? -PI / 2 : PI / 2, 0, { receive: false });
      // handle
      addBox(g, handleMat, 0.06, 0.2, 0.055, -s * 0.05, 1.08, -s * (unitW * 0.28));
      addBox(g, lockerDarkMat, 0.04, 0.22, 0.035, -s * 0.035, 1.08, -s * (unitW * 0.28));
      // small red tag on the interactive locker
      if (i === interactiveIdx) {
        interactiveDoor = g;
        const tagMat = new THREE.MeshBasicMaterial({ color: 0xd84c2f, toneMapped: false });
        addBox(g, tagMat, 0.02, 0.12, 0.05, -s * 0.025, 1.3, s * (unitW * 0.26));
      }
    }
    // collider
    const cx0 = Math.min(wallFace, wallFace - s * (depth + 0.06));
    const cx1 = Math.max(wallFace, wallFace - s * (depth + 0.06));
    const col = addBoxCollider(cx0, cx1, zCenter - bankW / 2 - 0.04, zCenter + bankW / 2 + 0.04, { name: id });
    const zHide = zCenter - bankW / 2 + unitW * (interactiveIdx + 0.5);
    const yawOut = side === 'east' ? PI / 2 : -PI / 2;
    const anchorX = wallFace - s * (depth * 0.56);
    hideSpots.push({
      id, type: 'locker', label: 'LOCKER',
      stand: new THREE.Vector3(doorX + s * 0.7, 1.0, zHide),
      radius: 2.35,
      anchor: { x: anchorX, z: zHide, yaw: yawOut, eye: 1.42 },
      doorGroup: interactiveDoor,
      col,
    });
  }

  lockerBank('east', -30.9, 3, 1, 'lockerNE');
  lockerBank('east', -9.7, 3, 1, 'lockerArcade');
  lockerBank('west', 12.8, 3, 1, 'lockerStock');
  lockerBank('west', -12.8, 3, 1, 'lockerDept');

  /* ================================================================ */
  /*  STOCKROOM DOOR (swings open with Brass Key)                     */
  /* ================================================================ */
  const stockDoorPivot = new THREE.Group();
  stockDoorPivot.position.set(-6.6, 0, 15.02);
  root.add(stockDoorPivot);
  {
    const doorMetal = new THREE.MeshStandardMaterial({ color: 0x5a6b62, roughness: 0.52, metalness: 0.55 });
    const doorMetalDark = new THREE.MeshStandardMaterial({ color: 0x3c4a43, roughness: 0.6, metalness: 0.5 });
    addBox(stockDoorPivot, doorMetal, 0.1, 3.1, 1.94, 0, 1.55, 0.98);
    addBox(stockDoorPivot, doorMetalDark, 0.03, 0.98, 0.72, 0.07, 2.35, 0.98);
    addBox(stockDoorPivot, doorMetalDark, 0.03, 0.7, 1.55, 0.07, 0.62, 0.98);
    addBox(stockDoorPivot, handleMat, 0.08, 0.08, 0.36, 0.13, 1.15, 1.66);
    addBox(stockDoorPivot, handleMat, 0.11, 0.16, 0.08, 0.11, 1.15, 1.55);
    // wire-glass slit
    addBox(stockDoorPivot, new THREE.MeshStandardMaterial({ color: 0x1a2524, roughness: 0.2, metalness: 0.4 }), 0.04, 0.86, 0.55, 0.075, 2.35, 0.98);
    // staff only plate
    const plateMat = new THREE.MeshBasicMaterial({
      map: makeTextTexture({ width: 512, height: 180, bg: '#d8d2c2', title: 'STAFF ONLY', sub: '', color: '#1a1a18', glow: '#000000', titleSize: 112, subSize: 1 }),
      toneMapped: false,
    });
    plateMat.color.setScalar(0.5);
    addPlane(stockDoorPivot, plateMat, 0.66, 0.24, 0.078, 1.72, 0.98, PI / 2, 0, { receive: false });
    // keycard reader on the wall
    addBox(root, frameMat, 0.1, 0.26, 0.2, -6.42, 1.35, 14.78);
    addBox(root, redGlowMat.clone(), 0.04, 0.05, 0.05, -6.36, 1.4, 14.78);
    // door frame
    addBox(root, frameMat, 0.16, 3.2, 0.13, -6.62, 1.6, 15.04);
    addBox(root, frameMat, 0.16, 3.2, 0.13, -6.62, 1.6, 16.96);
    addBox(root, frameMat, 0.16, 0.14, 2.05, -6.62, 3.17, 16.0);
  }
  const stockDoorCol = addBoxCollider(-6.95, -6.45, 14.93, 17.07, { name: 'stockDoor' });

  /* ================================================================ */
  /*  SECURITY SHUTTER (opens when power is restored)                 */
  /* ================================================================ */
  const securityShutter = new THREE.Group();
  securityShutter.position.set(6.53, 0, -20.5);
  root.add(securityShutter);
  {
    const shMat = new THREE.MeshStandardMaterial({
      map: withRepeat(T.shutter, 1.9, 1.6),
      roughness: 0.62,
      metalness: 0.48,
      color: 0xb9b8b0,
    });
    addBox(securityShutter, shMat, 0.1, 4.05, 3.96, 0, 2.025, 0);
    const hz = new THREE.MeshStandardMaterial({ map: withRepeat(HAZARD, 3, 0.55), roughness: 0.62, metalness: 0.3 });
    addBox(securityShutter, hz, 0.115, 0.24, 3.9, 0, 0.3, 0);
    addBox(securityShutter, darkMetal, 0.14, 0.14, 4.0, 0, 0.08, 0);
    addBox(securityShutter, darkMetal, 0.14, 0.14, 4.0, 0, 3.98, 0);
    // door frame
    addBox(root, frameMat, 0.28, 4.12, 0.28, 6.55, 2.06, -22.5);
    addBox(root, frameMat, 0.28, 4.12, 0.28, 6.55, 2.06, -18.5);
    addBox(root, frameMat, 0.28, 0.24, 4.35, 6.55, 4.12, -20.5);
    // status lamp
    const lampMat = new THREE.MeshStandardMaterial({ color: 0xff3a2a, emissive: 0xff2015, emissiveIntensity: 2.2, roughness: 0.4 });
    addBox(root, lampMat, 0.12, 0.17, 0.28, 6.38, 3.62, -22.15);
    interactPoints._securityLampMat = { mat: lampMat };
  }
  const securityCol = addBoxCollider(6.35, 7.0, -22.62, -18.38, { name: 'securityShutter' });
  const securitySign = signPlane('east', 'SECURITY', {
    z: -20.5, y: 5.0, w: 4.6, h: 1.25, color: '#b9ddff', glow: '#4f9be8', sub: 'AUTHORIZED PERSONNEL ONLY',
    titleSize: 170, subSize: 30, intensity: 1.8, flicker: true, seed: 81, off: true, offset: 0.075,
  });

  /* ================================================================ */
  /*  FUSEBOX                                                         */
  /* ================================================================ */
  const fusebox = new THREE.Group();
  root.add(fusebox);
  let fuseLever;
  let fuseboxLampMat;
  let fuseSlotGlow;
  {
    const bx = 6.35;
    const bz = 10.0;
    addBox(fusebox, new THREE.MeshStandardMaterial({ color: 0x636b66, roughness: 0.55, metalness: 0.6 }), 0.22, 1.08, 0.78, bx, 1.52, bz);
    addBox(fusebox, darkMetal, 0.06, 0.92, 0.64, bx - 0.12, 1.52, bz);
    addBox(fusebox, frameMat, 0.24, 0.1, 0.86, bx, 2.1, bz);
    addBox(fusebox, frameMat, 0.24, 0.1, 0.86, bx, 0.94, bz);
    // conduits
    addCyl(fusebox, darkMetal, 0.045, 0.045, 2.2, bx + 0.02, 3.25, bz - 0.2, 10);
    addCyl(fusebox, darkMetal, 0.045, 0.045, 0.92, bx + 0.02, 0.48, bz - 0.2, 10);
    addCyl(fusebox, darkMetal, 0.03, 0.03, 2.2, bx + 0.02, 3.25, bz + 0.18, 10);
    addBox(fusebox, darkMetal, 0.12, 0.16, 0.5, bx - 0.04, 0.86, bz);
    // fuse slot
    addBox(fusebox, new THREE.MeshStandardMaterial({ color: 0x17130f, roughness: 0.7 }), 0.07, 0.34, 0.2, bx - 0.15, 1.6, bz - 0.14);
    addBox(fusebox, paleMetal, 0.05, 0.05, 0.22, bx - 0.16, 1.79, bz - 0.14);
    addBox(fusebox, paleMetal, 0.05, 0.05, 0.22, bx - 0.16, 1.41, bz - 0.14);
    fuseSlotGlow = addBox(fusebox, new THREE.MeshBasicMaterial({ color: 0x220806, toneMapped: false }), 0.03, 0.24, 0.08, bx - 0.19, 1.6, bz - 0.14, { cast: false });
    // lever
    fuseLever = new THREE.Group();
    fuseLever.position.set(bx - 0.16, 1.18, bz + 0.16);
    fuseLever.rotation.x = 0.85;
    fusebox.add(fuseLever);
    addBox(fuseLever, handleMat, 0.08, 0.34, 0.07, 0, -0.17, 0);
    addBox(fuseLever, new THREE.MeshStandardMaterial({ color: 0xb03025, roughness: 0.5 }), 0.1, 0.1, 0.14, 0, -0.32, 0);
    addBox(fusebox, darkMetal, 0.04, 0.28, 0.14, bx - 0.14, 1.18, bz + 0.16);
    // indicator
    fuseboxLampMat = new THREE.MeshStandardMaterial({ color: 0xff3020, emissive: 0xff1a10, emissiveIntensity: 2.6, roughness: 0.3 });
    addBox(fusebox, fuseboxLampMat, 0.05, 0.11, 0.11, bx - 0.16, 1.93, bz + 0.24);
    // warning label
    const wm = new THREE.MeshBasicMaterial({
      map: makeTextTexture({ width: 512, height: 160, bg: '#c9a01d', title: 'HIGH VOLTAGE', sub: '', color: '#151207', glow: '#000000', titleSize: 98, subSize: 1 }),
      toneMapped: false,
    });
    wm.color.setScalar(0.75);
    addPlane(fusebox, wm, 0.56, 0.18, bx - 0.155, 1.98, bz - 0.16, -PI / 2, 0, { receive: false });
    interactPoints._fuseboxLamp = { lever: fuseLever, lamp: fuseboxLampMat };
  }

  /* ================================================================ */
  /*  EXIT GATE                                                       */
  /* ================================================================ */
  const exitGate = new THREE.Group();
  exitGate.position.set(0, 0, -42.06);
  root.add(exitGate);
  let exitLock;
  let exitChain;
  {
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x3e4548, roughness: 0.5, metalness: 0.78 });
    const gateMat2 = new THREE.MeshStandardMaterial({ color: 0x5d5a50, roughness: 0.64, metalness: 0.6 });
    for (let x = -2.9; x <= 2.91; x += 0.34) {
      addCyl(exitGate, gateMat, 0.043, 0.043, 3.95, x, 2.06, 0, 8);
    }
    for (const y of [0.18, 1.02, 2.12, 3.2, 3.92]) {
      addBox(exitGate, gateMat, 5.95, 0.11, 0.1, 0, y, 0);
    }
    addBox(exitGate, gateMat2, 5.95, 0.045, 0.07, 0, 1.02, 0.01, { rz: 0.42 });
    addBox(exitGate, gateMat2, 5.95, 0.045, 0.07, 0, 3.55, 0.01, { rz: 0.42 });
    // hazard plate
    const hzm = new THREE.MeshStandardMaterial({ map: withRepeat(HAZARD, 5, 0.4), roughness: 0.6, metalness: 0.3 });
    addBox(exitGate, hzm, 5.9, 0.3, 0.05, 0, 0.62, 0.075);
    // frame
    for (const x of [-3.32, 3.32]) {
      addBox(root, frameMat, 0.38, 4.35, 0.46, x, 2.17, -42.1);
      addBox(root, darkMetal, 0.5, 0.28, 0.56, x, 0.14, -42.1);
    }
    addBox(root, frameMat, 7.05, 0.32, 0.46, 0, 4.2, -42.1);
    // lock and chain
    exitLock = new THREE.Group();
    exitLock.position.set(0, 1.22, -41.86);
    exitGate.parent.add(exitLock);
    addBox(exitLock, goldMat, 0.34, 0.4, 0.16, 0, -0.05, 0);
    addBox(exitLock, darkMetal, 0.1, 0.12, 0.05, 0, -0.1, 0.1);
    const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.038, 8, 18, PI), new THREE.MeshStandardMaterial({ color: 0x9a9d9b, roughness: 0.3, metalness: 0.9 }));
    shackle.position.y = 0.15;
    exitLock.add(shackle);
    exitChain = new THREE.Group();
    exitGate.parent.add(exitChain);
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const lx = (t - 0.5) * 1.6;
      const ly = 1.18 - Math.sin(t * PI) * 0.26;
      const link = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 6, 10), gateMat2);
      link.position.set(lx, ly, -41.83);
      link.rotation.y = i % 2 ? PI / 2 : 0;
      link.rotation.z = (t - 0.5) * 0.8;
      link.castShadow = true;
      exitChain.add(link);
    }
    // EXIT sign above
    const signTex = makeTextTexture({ width: 1024, height: 380, bg: '#04110a', title: 'EXIT', sub: '', color: '#f2fff6', glow: '#2dff88', titleSize: 300, subSize: 1, border: '#2dff88' });
    const signMat = new THREE.MeshBasicMaterial({ map: signTex, toneMapped: false, side: THREE.DoubleSide });
    signMat.color.setScalar(2.0);
    const sign = addPlane(root, signMat, 4.2, 1.56, 0, 5.18, -42.34, 0, 0, { receive: false });
    flickers.push({ mesh: sign, mat: signMat, base: 2.0, seed: 88, flicker: true, kind: 'sign' });
  }
  const exitGateCol = addBoxCollider(-3.48, 3.48, -42.36, -41.8, { name: 'exitGate' });
  addPointLight(0x45ff9a, 11, 11, 0, 4.7, -41.2, { flicker: true, amount: 0.25, speed: 5, seed: 4 });
  addPointLight(0xff3a28, 7, 9, 0, 4.9, -39.4, { flicker: true, amount: 0.55, speed: 11, seed: 6 });

  // ==== WORLD PART 4 CONTINUES BELOW ====

  /* ================================================================ */
  /*  KEY ITEMS & PICKUPS                                             */
  /* ================================================================ */
  function makeGlow(color, scale = 0.8) {
    const mat = new THREE.SpriteMaterial({
      map: GLOW, color, transparent: true, opacity: 0.75, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.set(scale, scale, 1);
    return sp;
  }

  function makeKeyMesh(colMat, tagColor = null) {
    const g = new THREE.Group();
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.022, 8, 20), colMat);
    bow.position.y = 0.11;
    bow.castShadow = true;
    g.add(bow);
    const shaft = addCyl(g, colMat, 0.018, 0.018, 0.25, 0, -0.07, 0, 8);
    shaft.castShadow = true;
    addBox(g, colMat, 0.075, 0.03, 0.026, 0.04, -0.155, 0);
    addBox(g, colMat, 0.055, 0.028, 0.026, 0.035, -0.095, 0);
    addBox(g, colMat, 0.065, 0.028, 0.026, 0.04, -0.035, 0);
    if (tagColor) {
      const tag = addBox(g, new THREE.MeshStandardMaterial({ color: tagColor, emissive: tagColor, emissiveIntensity: 0.55, roughness: 0.5 }), 0.16, 0.21, 0.035, 0.0, -0.26, 0.06);
      tag.rotation.z = 0.12;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.008, 6, 12), paleMetal);
      ring.position.set(0, -0.14, 0.05);
      g.add(ring);
    }
    return g;
  }

  // --- Brass Key (Food Court counter) ---
  {
    const g = new THREE.Group();
    g.position.set(15.55, 1.23, 27.3);
    g.rotation.set(0.1, 0.4, -0.25);
    root.add(g);
    g.add(makeKeyMesh(goldMat));
    const glow = makeGlow(0xffcf66, 0.85);
    glow.position.set(0, 0, 0);
    g.add(glow);
    const l = new THREE.PointLight(0xffc65c, 3.2, 4.2, 2);
    l.position.set(0, 0.15, 0.2);
    g.add(l);
    interactPoints.brassKey = new THREE.Vector3(15.35, 1.22, 27.3);
    pickupAnims.push({ group: g, baseY: 1.23, spin: 1.1, bob: 0.045, glow, light: l, phase: 0.4, type: 'key', id: 'brassKey' });
    interactPoints._brassKeyRef = g;
  }

  // --- Fuse (Stockroom shelf) ---
  {
    const g = new THREE.Group();
    g.position.set(-13.32, 1.5, 19.25);
    g.rotation.set(PI / 2, 0, 0.2);
    root.add(g);
    const body = addCyl(g, new THREE.MeshStandardMaterial({ color: 0xd8d2bc, roughness: 0.35, metalness: 0.1 }), 0.07, 0.07, 0.28, 0, 0, 0, 14);
    const band = addCyl(g, new THREE.MeshStandardMaterial({ color: 0xd06a22, roughness: 0.5 }), 0.073, 0.073, 0.07, 0, 0.02, 0, 14);
    addCyl(g, paleMetal, 0.078, 0.078, 0.08, 0, 0.17, 0, 14);
    addCyl(g, paleMetal, 0.078, 0.078, 0.08, 0, -0.17, 0, 14);
    const glow = makeGlow(0xffb25c, 0.65);
    g.add(glow);
    const l = new THREE.PointLight(0xffa94a, 2.6, 3.4, 2);
    l.position.set(0.2, 0.1, 0);
    g.add(l);
    g.visible = true;
    interactPoints.fuse = new THREE.Vector3(-13.05, 1.5, 19.25);
    pickupAnims.push({ group: g, baseY: 1.5, spin: 0.9, bob: 0.025, glow, light: l, phase: 2.1, type: 'item', id: 'fuse', pickup: true });
    interactPoints._fuseRef = g;
  }

  // --- Exit Key (Security Office desk) ---
  {
    const g = new THREE.Group();
    g.position.set(12.12, 0.99, -21.0);
    g.rotation.set(0.1, 0.2, -0.3);
    root.add(g);
    const km = makeKeyMesh(new THREE.MeshStandardMaterial({ color: 0xcfd3d0, roughness: 0.25, metalness: 0.95, emissive: 0x352020, emissiveIntensity: 0.5 }), 0xb6271d);
    g.add(km);
    const glow = makeGlow(0xff5a3a, 1.0);
    glow.position.set(0, -0.05, 0);
    g.add(glow);
    const l = new THREE.PointLight(0xff5330, 4.0, 5.0, 2);
    l.position.set(0, 0.15, 0.25);
    g.add(l);
    interactPoints.exitKey = new THREE.Vector3(11.85, 1.0, -21.0);
    pickupAnims.push({ group: g, baseY: 0.99, spin: 1.15, bob: 0.045, glow, light: l, phase: 4.2, type: 'key', id: 'exitKey', pickup: true });
    interactPoints._exitKeyRef = g;
  }

  /* ================================================================ */
  /*  EXIT VESTIBULE DRESSING                                         */
  /* ================================================================ */
  addPointLight(0xd8ffe8, 46, 18, 0, 3.0, -44.2, { decay: 1.8 });
  // a few hopeful green stripes on the vestibule floor
  addBox(root, new THREE.MeshBasicMaterial({ color: 0x55d893, toneMapped: false }), 0.18, 0.02, 3.2, -1.1, 0.04, -43.9, { cast: false });
  addBox(root, new THREE.MeshBasicMaterial({ color: 0x55d893, toneMapped: false }), 0.18, 0.02, 3.2, 1.1, 0.04, -43.9, { cast: false });
  // "YOU MADE IT" beyond the gate (only readable up close)
  {
    const m = new THREE.MeshBasicMaterial({
      map: makeTextTexture({ width: 900, height: 220, bg: '#04100a', title: 'DAYLIGHT', sub: 'KEEP GOING', color: '#eafff2', glow: '#48ff9f', titleSize: 150, subSize: 38, border: '#2dff88' }),
      toneMapped: false,
    });
    m.color.setScalar(1.5);
    addPlane(root, m, 3.8, 0.95, 0, 3.25, -45.62, 0, 0, { receive: false });
  }

  // ==== WORLD PART 5 CONTINUES BELOW ====

  /* ================================================================ */
  /*  ROOM DRESSING HELPERS                                           */
  /* ================================================================ */
  function basicSignMat(title, opts = {}) {
    const {
      bg = '#08090a', sub = '', color = '#efe6d0', glow = '#ffcf90', titleSize = 150, subSize = 34,
      w = 400, h = 140, intensity = 1.6, border = null, bgAlpha = 1, stripes = false,
    } = opts;
    const tex = makeTextTexture({ width: Math.round(w * 2), height: Math.round(h * 2), bg, title, sub, color, glow, titleSize: titleSize * 2, subSize: subSize * 2, border, bgAlpha, stripes });
    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: bgAlpha < 1, toneMapped: false, side: THREE.DoubleSide });
    mat.color.setScalar(intensity);
    return mat;
  }

  function placedSign(w, h, x, y, z, ry, title, opts = {}) {
    const mat = basicSignMat(title, { ...opts, w, h });
    return addPlane(root, mat, w, h, x, y, z, ry, 0, { receive: false });
  }

  /* ================================================================ */
  /*  FOOD COURT                                                      */
  /* ================================================================ */
  {
    const cx = 15.9;
    const cz = 25.7;
    // counter body and top
    addBox(root, woodDark, 2.5, 1.0, 9.5, cx, 0.5, cz);
    const counterTop = new THREE.MeshStandardMaterial({ color: 0xb0a792, roughness: 0.38, metalness: 0.08 });
    addBox(root, counterTop, 2.72, 0.12, 9.8, cx, 1.06, cz);
    addBox(root, frameMat, 0.08, 0.14, 9.8, 14.6, 1.06, cz);
    addBox(root, darkMetal, 0.05, 0.86, 9.3, 14.63, 0.53, cz);
    // base trim & kick plate
    addBox(root, frameMat, 0.07, 0.14, 9.6, 14.66, 0.08, cz);
    // sneeze guard / display glass
    addBox(root, glassMat.clone(), 0.05, 0.55, 3.2, 14.95, 1.4, 22.8);
    addBox(root, frameMat, 0.07, 0.06, 3.3, 14.93, 1.68, 22.8);
    for (const z of [21.2, 22.8, 24.4]) addBox(root, frameMat, 0.07, 0.62, 0.05, 14.93, 1.38, z);
    // menu boards on back wall
    const boards = [
      ['BURGERS', 'FRIES · SODA · $4.99', '#ffe2ac', '#ff9b3d', 21.6],
      ['PIZZA', 'HOT SLICE · $2.50', '#ffd3c2', '#ff6a3a', 24.9],
      ['SHAKES', 'VANILLA · CHOC · STRAW', '#ffe6f2', '#ff6aa8', 28.2],
      ['CLOSED', 'THANK YOU · COME AGAIN', '#ffd9d0', '#ff4433', 31.4],
    ];
    for (const [t, s, c, g, z] of boards) {
      addBox(root, frameMat, 0.1, 1.36, 2.9, 17.5, 2.92, z);
      placedSign(2.68, 1.14, 17.43, 2.92, z, -PI / 2, t, { sub: s, color: c, glow: g, titleSize: 132, subSize: 27, w: 2.68, h: 1.14, intensity: 1.35 });
    }
    // counter clutter: register, trays, napkins
    addBox(root, darkMetal, 0.52, 0.34, 0.55, 15.7, 1.29, 24.6);
    addBox(root, new THREE.MeshStandardMaterial({ color: 0x1b1e1d, roughness: 0.3, metalness: 0.4 }), 0.46, 0.2, 0.1, 15.45, 1.58, 24.6, { rz: 0.25 });
    addBox(root, new THREE.MeshStandardMaterial({ color: 0x59483a, roughness: 0.7 }), 0.5, 0.03, 0.7, 15.2, 1.14, 29.1);
    addBox(root, new THREE.MeshStandardMaterial({ color: 0x59483a, roughness: 0.7 }), 0.5, 0.03, 0.7, 15.3, 1.14, 22.0);
    // warm pendant lamps
    for (const [px, pz] of [[11.3, 24.6], [11.3, 30.0], [15.0, 27.0]]) {
      addLimb(root, frameMat, [px, 4.3, pz], [px, 3.45, pz], 0.018, 0.018, { cast: false });
      addCyl(root, darkMetal, 0.16, 0.36, 0.32, px, 3.32, pz, 16, { cast: false });
      addCyl(root, new THREE.MeshBasicMaterial({ color: 0xffd18a, toneMapped: false }), 0.11, 0.11, 0.06, px, 3.14, pz, 12, { cast: false });
    }
    addPointLight(0xffb25c, 42, 15, 11.6, 3.0, 25.5, { flicker: true, amount: 0.16, speed: 3.2, seed: 14, decay: 1.9 });
    addPointLight(0xffb870, 24, 12, 15.2, 2.9, 30.2, { flicker: true, amount: 0.2, speed: 4.1, seed: 15, decay: 1.9 });
    addPointLight(0xff6550, 10, 8, 16.2, 2.8, 22.0, { flicker: true, amount: 0.55, speed: 8, seed: 16 });

    // dining tables
    const seatMat = new THREE.MeshStandardMaterial({ color: 0x6e2b25, roughness: 0.72 });
    const tableTopMat = new THREE.MeshStandardMaterial({ color: 0x8e806a, roughness: 0.5, metalness: 0.08 });
    function diningSet(x, z, rot = 0) {
      addCyl(root, tableTopMat, 0.72, 0.72, 0.06, x, 0.76, z, 24);
      addCyl(root, tableTopMat, 0.68, 0.68, 0.02, x, 0.72, z, 24);
      addCyl(root, frameMat, 0.055, 0.07, 0.7, x, 0.38, z, 10);
      addCyl(root, frameMat, 0.34, 0.38, 0.05, x, 0.035, z, 16);
      addCircleCollider(x, z, 0.8, { name: 'table' });
      for (let i = 0; i < 4; i++) {
        const a = rot + i * (PI / 2) + 0.4;
        const cxp = x + Math.cos(a) * 1.06;
        const czp = z + Math.sin(a) * 1.06;
        const cg = new THREE.Group();
        cg.position.set(cxp, 0, czp);
        cg.rotation.y = -a + PI / 2;
        root.add(cg);
        addBox(cg, seatMat, 0.4, 0.055, 0.4, 0, 0.45, 0);
        addBox(cg, seatMat, 0.4, 0.44, 0.05, 0, 0.69, -0.19);
        addBox(cg, frameMat, 0.04, 0.44, 0.04, -0.17, 0.22, -0.17);
        addBox(cg, frameMat, 0.04, 0.44, 0.04, 0.17, 0.22, -0.17);
        addBox(cg, frameMat, 0.04, 0.44, 0.04, -0.17, 0.22, 0.17);
        addBox(cg, frameMat, 0.04, 0.44, 0.04, 0.17, 0.22, 0.17);
      }
    }
    for (const [x, z, r] of [[10.2, 21.6, 0.2], [9.6, 25.2, 1.1], [10.7, 29.5, 0.7], [12.9, 22.6, 0.4], [13.2, 31.4, 0.9]]) diningSet(x, z, r);
    // fallen chair
    const fc = new THREE.Group();
    fc.position.set(11.9, 0.22, 26.6);
    fc.rotation.set(PI / 2, 0, 0.7);
    root.add(fc);
    addBox(fc, seatMat, 0.4, 0.055, 0.4, 0, 0.45, 0);
    addBox(fc, seatMat, 0.4, 0.44, 0.05, 0, 0.69, -0.19);
    addBox(fc, frameMat, 0.04, 0.44, 0.04, -0.17, 0.22, -0.17);
    addBox(fc, frameMat, 0.04, 0.44, 0.04, 0.17, 0.22, -0.17);
    addBox(fc, frameMat, 0.04, 0.44, 0.04, -0.17, 0.22, 0.17);
    addBox(fc, frameMat, 0.04, 0.44, 0.04, 0.17, 0.22, 0.17);

    // trash bins
    for (const [x, z] of [[7.6, 33.7], [17.0, 18.2]]) {
      addCyl(root, darkMetal, 0.3, 0.26, 0.8, x, 0.4, z, 14);
      addCircleCollider(x, z, 0.34, { name: 'bin' });
    }
    // wet floor sign
    const wf = new THREE.MeshStandardMaterial({ color: 0xc9a521, roughness: 0.6 });
    const wfg = new THREE.Group();
    wfg.position.set(8.2, 0, 20.4);
    wfg.rotation.y = 0.4;
    root.add(wfg);
    addBox(wfg, wf, 0.04, 0.7, 0.38, 0.14, 0.35, 0, { rz: -0.25 });
    addBox(wfg, wf, 0.04, 0.7, 0.38, -0.14, 0.35, 0, { rz: 0.25 });
    addBox(wfg, blackMat, 0.01, 0.08, 0.24, 0.2, 0.52, 0, { rz: -0.25 });
    addBox(wfg, blackMat, 0.01, 0.08, 0.24, -0.2, 0.52, 0, { rz: 0.25 });
  }

  /* ================================================================ */
  /*  STARLIGHT ARCADE                                                */
  /* ================================================================ */
  const arcadeScreens = [];
  {
    const cabColors = [0x7a245c, 0x1c6c7a, 0x7a5a16, 0x3d2f88, 0x8a2a1e, 0x1e6a48];
    const cabDark = new THREE.MeshStandardMaterial({ color: 0x121217, roughness: 0.55, metalness: 0.3 });
    function arcadeCabinet(x, z, ry, index) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      root.add(g);
      // local front faces +Z before rotation
      addBox(g, cabDark, 0.82, 1.84, 1.0, 0, 0.92, 0);
      // side art
      const artMat = new THREE.MeshStandardMaterial({ color: cabColors[index % cabColors.length], roughness: 0.6, emissive: cabColors[index % cabColors.length], emissiveIntensity: 0.12 });
      addBox(g, artMat, 0.03, 1.46, 0.88, -0.42, 0.98, 0.03);
      addBox(g, artMat, 0.03, 1.46, 0.88, 0.42, 0.98, 0.03);
      // screen bezel
      addBox(g, blackMat, 0.76, 0.86, 0.15, 0, 1.43, 0.5, { rx: -0.13 });
      const sm = new THREE.MeshBasicMaterial({ map: makeScreenTexture(index), toneMapped: false });
      sm.color.setScalar(1.55);
      const screen = addPlane(g, sm, 0.62, 0.6, 0, 1.44, 0.585, 0, -0.13, { receive: false });
      arcadeScreens.push({ mat: sm, base: 1.55, seed: index * 3.1 + 1, flicker: index % 3 === 2 ? 0.75 : 0.12 });
      // marquee
      const titles = ['GALAXY RAID', 'TURBO DRIFT', 'DEAD SIGNAL', 'GHOST MAZE', 'COMET POP', 'VOID RUN'];
      const mm = basicSignMat(titles[index % titles.length], { color: '#fff0d6', glow: '#ff4fc3', bg: '#1a0a22', titleSize: 120, w: 0.8, h: 0.24, intensity: 1.8 });
      addBox(g, frameMat, 0.84, 0.28, 0.14, 0, 2.02, 0.44);
      addPlane(g, mm, 0.76, 0.22, 0, 2.02, 0.515, 0, 0, { receive: false });
      // control deck
      addBox(g, cabDark, 0.84, 0.14, 0.34, 0, 0.99, 0.63, { rx: 0.15 });
      addCyl(g, paleMetal, 0.022, 0.022, 0.16, -0.22, 1.11, 0.66, 8);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), new THREE.MeshStandardMaterial({ color: 0xd8342b, roughness: 0.35 }));
      knob.position.set(-0.22, 1.2, 0.66);
      g.add(knob);
      for (const [bx, bc] of [[0.02, 0xe6c536], [0.15, 0x3ed6e8], [0.28, 0xe84c8f]]) {
        addCyl(g, new THREE.MeshStandardMaterial({ color: bc, roughness: 0.4, emissive: bc, emissiveIntensity: 0.3 }), 0.042, 0.042, 0.035, bx, 1.085, 0.68, 10);
      }
      // coin door
      addBox(g, frameMat, 0.36, 0.38, 0.05, 0, 0.42, 0.51);
      addBox(g, redGlowMat, 0.05, 0.05, 0.02, 0.1, 0.5, 0.54, { cast: false });
    }
    for (let i = 0; i < 6; i++) {
      arcadeCabinet(13.92, -3.2 + i * 1.42, -PI / 2, i);
    }
    addBoxCollider(13.42, 14.5, -3.95, 5.9, { name: 'arcadeCabinets' });
    // one cabinet on the north wall facing the room
    arcadeCabinet(9.1, -3.72, 0, 3);
    addBoxCollider(8.6, 9.6, -4.2, -3.2, { name: 'arcadeCabinetNorth' });

    // air hockey table
    const ahx = 10.35;
    const ahz = 9.25;
    addBox(root, new THREE.MeshStandardMaterial({ color: 0x203a55, roughness: 0.35, metalness: 0.2 }), 1.25, 0.9, 2.25, ahx, 0.45, ahz);
    addBox(root, new THREE.MeshStandardMaterial({ color: 0x6f8aa5, roughness: 0.25, metalness: 0.3 }), 1.33, 0.07, 2.35, ahx, 0.94, ahz);
    addBox(root, new THREE.MeshBasicMaterial({ color: 0xe9f7ff, toneMapped: false }), 0.06, 0.02, 2.05, ahx, 0.985, ahz);
    addCyl(root, redGlowMat, 0.14, 0.14, 0.02, ahx - 0.3, 0.99, ahz + 0.4, 16);
    addCyl(root, redGlowMat, 0.14, 0.14, 0.02, ahx + 0.3, 0.99, ahz - 0.4, 16);
    addBoxCollider(ahx - 0.68, ahx + 0.68, ahz - 1.2, ahz + 1.2, { name: 'airHockey' });

    // back-wall glow signs
    placedSign(3.0, 0.9, 14.48, 3.3, 2.5, -PI / 2, 'OPEN FOREVER', { sub: 'NO CLOSING TIME', color: '#a9f8ff', glow: '#2bd7ff', bg: '#070a15', border: '#ff3fa6', titleSize: 130, subSize: 30, w: 3.0, h: 0.9, intensity: 1.9 });
    placedSign(2.2, 0.7, 10.8, 3.25, 11.47, PI, 'PRIZE COUNTER', { sub: 'WIN BIG', color: '#ffe5a8', glow: '#ff8f3a', bg: '#160a12', titleSize: 120, subSize: 28, w: 2.2, h: 0.7, intensity: 1.5 });
    // prize shelf
    addBox(root, woodDark, 2.6, 1.15, 0.5, 11.3, 0.575, 11.2);
    addBoxCollider(10.0, 12.6, 10.85, 11.5, { name: 'prizeShelf' });
    // prize plush blobs
    const prizeCols = [0xb5423c, 0x3f6d8f, 0xc4a341, 0x7a4d8f, 0x4f8a5a, 0xc2743c];
    for (let i = 0; i < 9; i++) {
      const pm = new THREE.MeshStandardMaterial({ color: prizeCols[i % prizeCols.length], roughness: 0.95 });
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.11 + (i % 3) * 0.02, 10, 8), pm);
      p.position.set(10.15 + i * 0.28, 1.24 + (i % 2) * 0.02, 11.14);
      p.scale.y = 1.15;
      p.castShadow = true;
      root.add(p);
    }
    addPointLight(0xff3fae, 22, 9, 11.4, 2.7, 1.2, { flicker: true, amount: 0.38, speed: 6.2, seed: 31 });
    addPointLight(0x33d6ff, 17, 8.5, 10.3, 2.5, 7.2, { flicker: true, amount: 0.45, speed: 5.1, seed: 32 });
  }

  // ==== WORLD PART 6 CONTINUES BELOW ====

  /* ================================================================ */
  /*  SECURITY OFFICE                                                 */
  /* ================================================================ */
  let secLight;
  let secTubeMat;
  {
    // desk
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x3b3f3e, roughness: 0.58, metalness: 0.35 });
    addBox(root, deskMat, 2.05, 0.08, 6.1, 13.4, 0.82, -21.6);
    addBox(root, woodDark, 2.0, 0.74, 0.12, 13.4, 0.42, -24.5);
    addBox(root, woodDark, 2.0, 0.74, 0.12, 13.4, 0.42, -18.7);
    addBox(root, woodDark, 0.12, 0.74, 5.7, 14.32, 0.42, -21.6);
    addBox(root, frameMat, 1.9, 0.2, 0.1, 13.42, 0.12, -24.45);
    addBox(root, frameMat, 1.9, 0.2, 0.1, 13.42, 0.12, -18.75);
    addBoxCollider(12.3, 14.5, -24.7, -18.5, { name: 'securityDesk' });

    // monitors
    const screenMats = [];
    const monPos = [[12.56, -22.45, 0], [12.56, -21.25, 1], [12.56, -20.05, 3], [13.2, -19.0, 2]];
    for (const [mx, mz, idx] of monPos) {
      addBox(root, blackMat, 0.14, 0.68, 1.05, mx + 0.08, 1.32, mz);
      addBox(root, frameMat, 0.06, 0.6, 0.8, mx + 0.04, 1.0, mz);
      addBox(root, blackMat, 0.3, 0.04, 0.45, mx + 0.1, 0.9, mz);
      const sm = new THREE.MeshBasicMaterial({ map: makeScreenTexture(idx + 4), toneMapped: false });
      sm.color.setScalar(0.035);
      addPlane(root, sm, 0.88, 0.54, mx - 0.005, 1.34, mz, -PI / 2, 0, { receive: false });
      poweredMaterials.push({ mat: sm, off: 0.035, on: idx === 2 ? 2.3 : 1.65 });
      screenMats.push(sm);
    }
    // keyboard and desk phone
    addBox(root, new THREE.MeshStandardMaterial({ color: 0x202221, roughness: 0.6 }), 0.38, 0.035, 0.85, 12.7, 0.875, -21.4);
    addBox(root, blackMat, 0.24, 0.09, 0.34, 13.1, 0.91, -23.2);
    addBox(root, blackMat, 0.08, 0.2, 0.12, 13.05, 0.99, -23.2);
    // desk lamp
    addCyl(root, darkMetal, 0.12, 0.14, 0.035, 13.8, 0.885, -19.3, 14);
    addLimb(root, darkMetal, [13.8, 0.89, -19.3], [13.55, 1.3, -19.3], 0.018, 0.018);
    addCyl(root, new THREE.MeshStandardMaterial({ color: 0x24513a, roughness: 0.5 }), 0.07, 0.19, 0.22, 13.46, 1.34, -19.3, 14, { rz: -0.9 });
    const lampBulbMat = new THREE.MeshBasicMaterial({ color: 0x0e1411, toneMapped: false });
    addCyl(root, lampBulbMat, 0.06, 0.06, 0.06, 13.36, 1.3, -19.3, 12, { rz: -0.9, cast: false });
    poweredMaterials.push({ mat: lampBulbMat, off: 0.04, on: 2.2 });

    // office chair
    const chairG = new THREE.Group();
    chairG.position.set(11.55, 0, -23.1);
    chairG.rotation.y = 0.7;
    root.add(chairG);
    addCyl(chairG, frameMat, 0.3, 0.34, 0.05, 0, 0.07, 0, 12);
    addCyl(chairG, frameMat, 0.04, 0.04, 0.36, 0, 0.28, 0, 8);
    addBox(chairG, fabricMat(0x24282c, 0.8), 0.52, 0.09, 0.5, 0, 0.48, 0);
    addBox(chairG, fabricMat(0x24282c, 0.8), 0.5, 0.62, 0.08, 0, 0.82, -0.24, { rx: -0.1 });
    addCircleCollider(11.55, -23.1, 0.38, { name: 'officeChair' });

    // filing cabinets along the north wall
    const fileMat = new THREE.MeshStandardMaterial({ color: 0x515b5a, roughness: 0.5, metalness: 0.5 });
    for (let i = 0; i < 3; i++) {
      const fx = 8.2 + i * 1.08;
      addBox(root, fileMat, 0.95, 1.42, 0.62, fx, 0.71, -25.82);
      for (let k = 0; k < 4; k++) {
        addBox(root, frameMat, 0.82, 0.3, 0.025, fx, 0.22 + k * 0.33, -25.5);
        addBox(root, handleMat, 0.24, 0.03, 0.04, fx, 0.3 + k * 0.33, -25.47);
      }
    }
    addBoxCollider(7.6, 11.2, -26.1, -25.45, { name: 'filingCabinets' });
    // evidence / notice board on the south wall
    const board = basicSignMat('CASE 11-09', { sub: 'MERIDIAN MALL · MISSING PERSONS', color: '#e8d8b4', glow: '#b78f52', bg: '#2a2118', titleSize: 92, subSize: 23, border: '#6d5536', w: 2.6, h: 1.15, intensity: 0.72 });
    addPlane(root, board, 2.6, 1.18, 9.1, 2.05, -16.02, 0, 0, { receive: false });
    addBox(root, woodDark, 2.76, 1.32, 0.06, 9.1, 2.05, -16.07, { cast: false });

    // tube light on ceiling
    addBox(root, frameMat, 1.5, 0.08, 0.35, 10.2, 3.25, -21.0, { cast: false });
    secTubeMat = new THREE.MeshBasicMaterial({ color: 0x0b0e0d, toneMapped: false });
    addBox(root, secTubeMat, 1.35, 0.05, 0.16, 10.2, 3.19, -21.0, { cast: false });
    poweredMaterials.push({ mat: secTubeMat, off: 0.15, on: 2.2 });

    secLight = new THREE.PointLight(0xc4efe2, 0, 11, 1.9);
    secLight.position.set(10.3, 3.0, -21.0);
    scene.add(secLight);
    poweredLights.push({ light: secLight, off: 0, on: 32 });
    addPointLight(0xff4a30, 5.5, 7.5, 10.8, 2.7, -21.2, { flicker: true, amount: 0.6, speed: 9, seed: 41 });
  }

  /* ================================================================ */
  /*  STOCKROOM                                                       */
  /* ================================================================ */
  {
    const steel = new THREE.MeshStandardMaterial({ color: 0x6d7472, roughness: 0.55, metalness: 0.6 });
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x7f8179, roughness: 0.7, metalness: 0.35 });
    // west-wall shelving unit
    for (const z of [17.2, 19.4, 21.6]) {
      addBox(root, steel, 0.06, 2.35, 0.06, -13.68, 1.175, z);
      addBox(root, steel, 0.06, 2.35, 0.06, -14.48, 1.175, z);
    }
    for (const y of [0.3, 0.86, 1.34, 1.9, 2.32]) {
      addBox(root, shelfMat, 0.88, 0.045, 4.46, -14.08, y, 19.4);
      addCyl(root, steel, 0.022, 0.022, 4.42, -13.68, y - 0.012, 19.4, 6, { rx: PI / 2 });
    }
    addBoxCollider(-14.56, -13.62, 17.12, 21.68, { name: 'stockShelfWest' });
    // fuse tray on shelf
    addBox(root, woodMat, 0.36, 0.035, 0.72, -13.6, 1.365, 19.25);
    // clutter on shelves
    const boxCols = [0x7a5a3c, 0x8c6a45, 0x6b5338, 0x9a7b55, 0x5a4a3a, 0x807158];
    let bseed = 1;
    function cardboardBox(w, h, d, x, y, z, ry = 0) {
      const col = boxCols[bseed % boxCols.length];
      bseed++;
      const mat = new THREE.MeshStandardMaterial({ color: col, roughness: 0.92 });
      const g = new THREE.Group();
      g.position.set(x, y, z);
      g.rotation.y = ry;
      root.add(g);
      addBox(g, mat, w, h, d, 0, 0, 0);
      addBox(g, new THREE.MeshStandardMaterial({ color: 0xb9ad8e, roughness: 0.7 }), w * 0.95, 0.012, 0.09, 0, h / 2 + 0.008, 0, { cast: false });
      addBox(g, new THREE.MeshStandardMaterial({ color: 0xc7bda2, roughness: 0.9 }), w * 0.28, h * 0.5, 0.012, w * 0.12, 0, d / 2 + 0.007, { cast: false });
      return g;
    }
    // shelf boxes (non-colliding, on shelf)
    cardboardBox(0.55, 0.36, 0.52, -14.02, 0.55 + 0.18, 17.7, 0.1);
    cardboardBox(0.55, 0.28, 0.42, -14.05, 0.55 + 0.14, 18.4, -0.08);
    cardboardBox(0.56, 0.4, 0.5, -14.02, 1.365, 20.5, 0.06);
    cardboardBox(0.5, 0.3, 0.44, -14.08, 1.32, 21.2, 0.12);
    cardboardBox(0.54, 0.35, 0.5, -14.03, 1.925, 18.0, -0.05);
    cardboardBox(0.5, 0.27, 0.46, -14.08, 1.885, 20.9, 0.08);
    // shelf along the south wall
    addBox(root, shelfMat, 4.9, 0.05, 0.8, -10.6, 0.95, 22.85);
    addBox(root, shelfMat, 4.9, 0.05, 0.8, -10.6, 1.85, 22.85);
    for (const x of [-13.02, -10.6, -8.18]) {
      addBox(root, steel, 0.06, 2.1, 0.06, x, 1.05, 22.5);
      addBox(root, steel, 0.06, 2.1, 0.06, x, 1.05, 23.2);
    }
    addBoxCollider(-13.1, -8.12, 22.42, 23.28, { name: 'stockShelfSouth' });
    cardboardBox(0.68, 0.42, 0.58, -12.2, 1.17, 22.85, 0.03);
    cardboardBox(0.56, 0.32, 0.5, -11.2, 1.13, 22.85, -0.05);
    cardboardBox(0.62, 0.38, 0.52, -9.2, 1.16, 22.85, 0.04);
    cardboardBox(0.64, 0.38, 0.56, -12.3, 2.07, 22.85, -0.03);
    cardboardBox(0.48, 0.3, 0.44, -9.1, 2.03, 22.85, 0.07);
    // floor crates near the south wall
    cardboardBox(0.92, 0.78, 0.86, -9.7, 0.39, 21.45, 0.1);
    cardboardBox(0.74, 0.55, 0.72, -9.72, 1.055, 21.42, -0.14);
    cardboardBox(0.8, 0.62, 0.78, -8.95, 0.31, 20.55, 0.3);
    addBoxCollider(-10.3, -8.45, 20.05, 22.0, { name: 'stockCrates' });
    // wooden pallet
    addBox(root, woodMat, 1.3, 0.08, 1.05, -11.7, 0.06, 18.8, { ry: 0.24 });
    // hanging red work light
    addLimb(root, blackMat, [-10.3, 3.38, 18.2], [-10.3, 2.72, 18.2], 0.014, 0.014, { cast: false });
    addCyl(root, darkMetal, 0.24, 0.14, 0.18, -10.3, 2.67, 18.2, 14, { cast: false });
    const redBulb = new THREE.MeshBasicMaterial({ color: 0xff3a24, toneMapped: false });
    redBulb.color.multiplyScalar(2.0);
    addCyl(root, redBulb, 0.08, 0.07, 0.12, -10.3, 2.54, 18.2, 12, { cast: false });
    addPointLight(0xff3a26, 13, 9.5, -10.3, 2.45, 18.2, { flicker: true, amount: 0.42, speed: 8.5, seed: 51, decay: 1.9 });
    // metal shelving near the door
    addBox(root, steel, 0.08, 2.0, 0.08, -7.5, 1.0, 21.0);
    addBox(root, steel, 0.08, 2.0, 0.08, -7.5, 1.0, 22.4);
    for (const y of [0.4, 1.0, 1.6]) addBox(root, shelfMat, 0.7, 0.04, 1.5, -7.75, y, 21.7);
    addBoxCollider(-8.15, -7.35, 20.9, 22.5, { name: 'stockShelfSmall' });
  }

  // ==== WORLD PART 7 CONTINUES BELOW ====

  /* ================================================================ */
  /*  MERIDIAN & CO. DEPARTMENT STORE                                 */
  /* ================================================================ */
  {
    const clothColors = [0x5c2c2c, 0x2b3d4a, 0x4a4436, 0x6d6354, 0x27342c, 0x3b3048, 0x5a3628, 0x2f3f57, 0x51453f, 0x6a4a3d, 0x343a40, 0x4c2f3a];
    const railMat = new THREE.MeshStandardMaterial({ color: 0x8b8f8b, roughness: 0.35, metalness: 0.85 });
    function clothingRack(x, z, len, { alongX = false, hideId = null, skipCenter = false } = {}) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      if (alongX) g.rotation.y = PI / 2;
      root.add(g);
      // frame: local Z is long axis
      addCyl(g, railMat, 0.032, 0.032, len, 0, 1.74, 0, 10, { rx: PI / 2 });
      for (const zz of [-len / 2 + 0.04, len / 2 - 0.04]) {
        addCyl(g, railMat, 0.03, 0.03, 1.74, 0, 0.87, zz, 8);
        addBox(g, railMat, 0.62, 0.055, 0.07, 0, 0.03, zz);
      }
      const n = Math.floor((len - 0.26) / 0.16);
      for (let i = 0; i < n; i++) {
        const zz = -len / 2 + 0.16 + i * 0.16;
        if (skipCenter && Math.abs(zz) < 0.35) continue;
        const r1 = rand();
        const r2 = rand();
        const c = clothColors[(i * 5 + Math.floor(r1 * 7)) % clothColors.length];
        const mat = new THREE.MeshStandardMaterial({ color: c, roughness: 0.94 });
        const h = 0.86 + r2 * 0.38;
        const xx = (r1 - 0.5) * 0.1;
        addBox(g, mat, 0.46 + r1 * 0.05, h, 0.085, xx, 1.56 - h / 2, zz);
        // sleeves
        addBox(g, mat, 0.1, h * 0.62, 0.08, xx - 0.27, 1.53 - h * 0.31, zz);
        addBox(g, mat, 0.1, h * 0.62, 0.08, xx + 0.27, 1.53 - h * 0.31, zz);
        // hanger hook
        addBox(g, railMat, 0.025, 0.16, 0.02, xx, 1.64, zz);
      }
      // collider
      if (alongX) addBoxCollider(x - len / 2, x + len / 2, z - 0.42, z + 0.42, { name: hideId || 'rack' });
      else addBoxCollider(x - 0.42, x + 0.42, z - len / 2, z + len / 2, { name: hideId || 'rack' });
      if (hideId) {
        hideSpots.push({
          id: hideId, type: 'rack', label: 'CLOTHING RACK',
          stand: new THREE.Vector3(x, 1.0, z), radius: 2.55,
          anchor: { x, z, yaw: -PI / 2, eye: 1.36 },
        });
      }
      return g;
    }

    // Hide racks
    clothingRack(-11.7, 5.6, 2.5, { hideId: 'rackA', skipCenter: true });
    clothingRack(-14.25, -1.55, 2.5, { hideId: 'rackB', skipCenter: true });
    // Filler racks
    clothingRack(-9.6, 11.2, 2.7, { alongX: true });
    clothingRack(-15.8, 10.55, 2.5);

    // Mannequins
    const manMat = new THREE.MeshStandardMaterial({ color: 0xb8b1a2, roughness: 0.58, metalness: 0.03 });
    const manMatDark = new THREE.MeshStandardMaterial({ color: 0x777168, roughness: 0.66 });
    function mannequin(x, z, ry, headTilt = 0, armPose = 0) {
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      root.add(g);
      addCyl(g, frameMat, 0.32, 0.35, 0.07, 0, 0.035, 0, 18);
      addBox(g, clothColors[3 + Math.floor(rand() * 3)] ? new THREE.MeshStandardMaterial({ color: 0x4a4436, roughness: 0.9 }) : manMat, 0.44, 0.72, 0.3, 0, 0.98, 0); // skirt-like block
      addCyl(g, manMat, 0.065, 0.075, 0.72, -0.09, 0.44, 0, 10);
      addCyl(g, manMat, 0.065, 0.075, 0.72, 0.09, 0.44, 0, 10);
      addBox(g, manMat, 0.36, 0.2, 0.24, 0, 1.42, 0);
      const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.34, 5, 12), manMat);
      torso.position.set(0, 1.42, 0);
      torso.scale.set(1.2, 1, 0.78);
      torso.castShadow = true;
      g.add(torso);
      // arms
      const sh = 1.62;
      addLimb(g, manMat, [-0.24, sh, 0], [-0.29, 1.22, 0.05 + armPose * 0.2], 0.045, 0.052);
      addLimb(g, manMat, [-0.29, 1.22, 0.05 + armPose * 0.2], [-0.28, 0.92, 0.12 + armPose * 0.5], 0.036, 0.044);
      addLimb(g, manMat, [0.24, sh, 0], [0.29, 1.22, 0.05 - armPose * 0.2], 0.045, 0.052);
      addLimb(g, manMat, [0.29, 1.22, 0.05 - armPose * 0.2], [0.28, 0.92, 0.12 - armPose * 0.4], 0.036, 0.044);
      // neck & head
      addCyl(g, manMat, 0.05, 0.06, 0.12, 0, 1.77, 0, 10);
      const head = new THREE.Group();
      head.position.set(0, 1.92, 0.02);
      head.rotation.z = headTilt;
      g.add(head);
      const skull = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 14), manMat);
      skull.scale.set(0.86, 1.16, 0.94);
      skull.castShadow = true;
      head.add(skull);
      // subtle brow / nose ridge
      addBox(head, manMatDark, 0.11, 0.028, 0.04, 0, 0.02, 0.1);
      addBox(head, manMat, 0.035, 0.07, 0.05, 0, -0.035, 0.105);
      addCircleCollider(x, z, 0.34, { name: 'mannequin' });
      return { g, head };
    }
    mannequin(-8.55, 0.9, 0.7, 0.14, 0.4);
    mannequin(-15.0, 0.5, -1.3, -0.32, 0.8);
    mannequin(-12.3, 9.75, 2.7, 0.42, 0.6);

    // central display table
    addBox(root, woodDark, 1.75, 0.86, 1.1, -12.45, 0.43, 1.85);
    addBox(root, woodMat, 1.9, 0.07, 1.25, -12.45, 0.895, 1.85);
    addBoxCollider(-13.4, -11.5, 1.22, 2.48, { name: 'displayTable' });
    for (let i = 0; i < 5; i++) {
      addBox(root, new THREE.MeshStandardMaterial({ color: clothColors[i * 2], roughness: 0.94 }), 0.42, 0.08 + (i % 2) * 0.04, 0.32, -13.05 + i * 0.3, 0.97 + (i % 2) * 0.02, 1.7 + (i % 2) * 0.28, { ry: 0.1 * i });
    }

    // wrap-around cash counter on the west wall
    addBox(root, woodDark, 1.65, 1.02, 5.6, -16.65, 0.51, 5.4);
    addBox(root, new THREE.MeshStandardMaterial({ color: 0xb1a58e, roughness: 0.42, metalness: 0.05 }), 1.82, 0.1, 5.8, -16.6, 1.06, 5.4);
    addBoxCollider(-17.5, -15.7, 2.5, 8.3, { name: 'deptCounter' });
    // old cash register
    addBox(root, darkMetal, 0.62, 0.38, 0.7, -16.5, 1.3, 6.2);
    addBox(root, new THREE.MeshStandardMaterial({ color: 0x1b1d1c, roughness: 0.3, metalness: 0.4 }), 0.55, 0.26, 0.12, -16.42, 1.58, 6.2, { rz: 0.35 });
    // wall shelves behind the counter
    for (let i = 0; i < 4; i++) addBox(root, woodMat, 0.42, 0.05, 5.0, -17.25, 1.5 + i * 0.55, 5.4);
    for (let i = 0; i < 12; i++) {
      const z = 3.2 + i * 0.42;
      addBox(root, new THREE.MeshStandardMaterial({ color: clothColors[(i * 3 + 1) % clothColors.length], roughness: 0.9 }), 0.36, 0.28, 0.3, -17.2, 1.67 + (i % 4) * 0.55, z);
    }
    // mirror wall on the north side of the store
    addBox(root, frameMat, 4.6, 2.75, 0.08, -12.2, 1.95, -7.42);
    addPlane(root, glassMat.clone(), 4.3, 2.45, -12.2, 1.95, -7.36, 0, 0);
    placedSign(3.2, 0.72, -12.2, 4.0, -7.46, 0, 'MERIDIAN & CO.', { sub: 'FINE GOODS · SINCE 1987', color: '#ead9bd', glow: '#d2a66a', bg: '#15110d', titleSize: 122, subSize: 28, w: 3.2, h: 0.72, intensity: 1.05 });

    // lights
    for (const [px, pz, inten] of [[-11.3, 2.2, 20], [-12.0, 9.2, 11]]) {
      addLimb(root, frameMat, [px, 4.32, pz], [px, 3.7, pz], 0.018, 0.018, { cast: false });
      addCyl(root, darkMetal, 0.2, 0.38, 0.26, px, 3.6, pz, 14, { cast: false });
      addCyl(root, new THREE.MeshBasicMaterial({ color: 0xffcf94, toneMapped: false }), 0.12, 0.12, 0.05, px, 3.46, pz, 12, { cast: false });
    }
    addPointLight(0xffbf7a, 24, 12, -11.2, 3.3, 2.2, { flicker: true, amount: 0.38, speed: 6.5, seed: 61, decay: 1.9 });
    addPointLight(0xffb56c, 12, 9, -12.0, 3.25, 9.2, { flicker: true, amount: 0.48, speed: 7.3, seed: 62, decay: 1.9 });
    addPointLight(0x8a86b8, 5, 7, -15.4, 2.4, 11.6, { flicker: true, amount: 0.3, speed: 2.1, seed: 63 });
  }

  // ==== WORLD PART 8 CONTINUES BELOW ====

  /* ================================================================ */
  /*  ATRIUM: FOUNTAIN, PLANTERS, BENCHES                             */
  /* ================================================================ */
  {
    const fx = 0;
    const fz = -6.2;
    // fountain tiers
    addCyl(root, stoneMat, 2.08, 2.3, 0.5, fx, 0.25, fz, 36);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(2.14, 0.17, 12, 44), stoneMat);
    rim.position.set(fx, 0.54, fz);
    rim.rotation.x = PI / 2;
    rim.castShadow = true;
    rim.receiveShadow = true;
    root.add(rim);
    const waterMat = new THREE.MeshStandardMaterial({ color: 0x071014, roughness: 0.06, metalness: 0.82 });
    addCyl(root, waterMat, 1.96, 1.96, 0.025, fx, 0.575, fz, 36, { cast: false });
    addCyl(root, stoneMat, 0.56, 0.8, 1.5, fx, 1.3, fz, 18);
    addCyl(root, stoneMat, 1.28, 0.42, 0.32, fx, 2.14, fz, 28);
    addCyl(root, waterMat, 1.12, 1.12, 0.025, fx, 2.305, fz, 28, { cast: false });
    addCyl(root, stoneMat, 0.27, 0.48, 0.86, fx, 2.75, fz, 16);
    addCyl(root, stoneMat, 0.6, 0.2, 0.22, fx, 3.22, fz, 22);
    // moss streaks
    const mossMat = new THREE.MeshStandardMaterial({ color: 0x2b3b24, roughness: 0.98 });
    addCyl(root, mossMat, 2.095, 2.3, 0.12, fx, 0.56, fz, 36, { open: true, cast: false });
    // petrified tree growing out of the fountain
    addCyl(root, deadBranchMat, 0.15, 0.27, 1.45, fx, 3.95, fz, 10);
    const branches = [
      [[0, 4.55, -6.2], [-1.25, 5.45, -6.6], 0.1, 0.16],
      [[-0.7, 5.0, -6.45], [-1.85, 5.55, -6.2], 0.045, 0.075],
      [[0.05, 4.7, -6.2], [1.15, 5.85, -5.85], 0.085, 0.14],
      [[0.65, 5.3, -6.0], [1.75, 5.8, -6.55], 0.04, 0.065],
      [[0.0, 4.8, -6.2], [0.35, 6.35, -6.0], 0.07, 0.12],
      [[0.2, 5.65, -6.1], [-0.35, 6.6, -5.55], 0.03, 0.05],
      [[-0.25, 4.9, -6.25], [-0.95, 5.95, -5.45], 0.055, 0.09],
      [[0.0, 5.3, -6.15], [0.75, 6.45, -6.75], 0.035, 0.06],
    ];
    for (const [a, b, r1, r2] of branches) addLimb(root, deadBranchMat, a, b, r1, r2, { seg: 6 });
    // coins in the dry basin
    const coinMats = [goldMat, new THREE.MeshStandardMaterial({ color: 0x9c7a3a, roughness: 0.45, metalness: 0.85 }), new THREE.MeshStandardMaterial({ color: 0xa8a9a0, roughness: 0.4, metalness: 0.9 })];
    for (let i = 0; i < 26; i++) {
      const a = rand() * PI * 2;
      const r = 0.5 + rand() * 1.35;
      addCyl(root, coinMats[i % 3], 0.032, 0.032, 0.012, fx + Math.cos(a) * r, 0.595, fz + Math.sin(a) * r, 10, { cast: false });
    }
    addCircleCollider(fx, fz, 2.36, { name: 'fountain' });

    // caution tape around the fountain
    const tapeMat = new THREE.MeshStandardMaterial({ color: 0xd2b124, roughness: 0.7, side: THREE.DoubleSide });
    for (const a of [0.25, 2.35, 4.4]) {
      addCyl(root, darkMetal, 0.025, 0.03, 1.05, Math.cos(a) * 3.15, 0.525, fz + Math.sin(a) * 3.15, 8);
    }
    addLimb(root, tapeMat, [Math.cos(0.25) * 3.15, 0.96, fz + Math.sin(0.25) * 3.15], [Math.cos(2.35) * 3.15, 0.9, fz + Math.sin(2.35) * 3.15], 0.025, 0.025, { seg: 4, cast: false });
    addLimb(root, tapeMat, [Math.cos(2.35) * 3.15, 0.9, fz + Math.sin(2.35) * 3.15], [Math.cos(4.4) * 3.15, 0.97, fz + Math.sin(4.4) * 3.15], 0.025, 0.025, { seg: 4, cast: false });

    // planters with dead shrubs
    function planter(x, z) {
      addBox(root, stoneMat, 1.65, 0.72, 1.65, x, 0.36, z);
      addBox(root, new THREE.MeshStandardMaterial({ color: 0x1e1812, roughness: 0.98 }), 1.4, 0.06, 1.4, x, 0.715, z);
      addBox(root, frameMat, 1.75, 0.1, 1.75, x, 0.07, z);
      addLimb(root, deadBranchMat, [x, 0.72, z], [x + 0.12, 1.85, z - 0.06], 0.09, 0.055, { seg: 6 });
      const twigs = [
        [[x + 0.1, 1.55, z - 0.04], [x + 0.62, 2.25, z + 0.25], 0.05, 0.028],
        [[x + 0.08, 1.7, z - 0.05], [x - 0.55, 2.4, z + 0.2], 0.05, 0.03],
        [[x + 0.11, 1.88, z - 0.06], [x + 0.2, 2.72, z - 0.32], 0.045, 0.026],
        [[x - 0.25, 2.02, z + 0.08], [x - 0.82, 2.3, z - 0.14], 0.032, 0.02],
        [[x + 0.38, 2.02, z + 0.13], [x + 0.86, 2.55, z - 0.1], 0.03, 0.018],
        [[x + 0.16, 2.35, z - 0.18], [x + 0.45, 2.82, z - 0.5], 0.028, 0.016],
      ];
      for (const [a, b, r1, r2] of twigs) addLimb(root, deadBranchMat, a, b, r1, r2, { seg: 5 });
      addBoxCollider(x - 0.86, x + 0.86, z - 0.86, z + 0.86, { name: 'planter' });
    }
    planter(-4.85, 0.85);
    planter(4.85, 0.85);
    planter(-4.85, -12.0);
    planter(4.85, -12.0);

    // benches
    const benchWood = new THREE.MeshStandardMaterial({ map: withRepeat(T.wood, 1, 2), color: 0x8b6b4e, roughness: 0.74 });
    function bench(x, z) {
      for (let i = 0; i < 4; i++) addBox(root, benchWood, 0.13, 0.055, 2.2, x - 0.21 + i * 0.14, 0.47, z);
      for (const zz of [-0.82, 0.82]) {
        addBox(root, darkMetal, 0.56, 0.07, 0.08, x, 0.41, z + zz);
        addBox(root, darkMetal, 0.07, 0.42, 0.08, x - 0.22, 0.21, z + zz);
        addBox(root, darkMetal, 0.07, 0.42, 0.08, x + 0.22, 0.21, z + zz);
      }
      addBoxCollider(x - 0.36, x + 0.36, z - 1.16, z + 1.16, { name: 'bench' });
    }
    bench(-5.65, -2.5);
    bench(-5.65, -9.8);
    bench(5.65, -9.8);

    // misc debris: fallen bin, scattered boxes, puddles
    const fallenBin = new THREE.Group();
    fallenBin.position.set(4.1, 0.27, -4.1);
    fallenBin.rotation.set(PI / 2, 0, 0.9);
    root.add(fallenBin);
    addCyl(fallenBin, darkMetal, 0.26, 0.22, 0.72, 0, 0, 0, 14);

    const puddleMat = new THREE.MeshStandardMaterial({ color: 0x05090c, roughness: 0.04, metalness: 0.92, transparent: true, opacity: 0.72 });
    const puddleGeo = new THREE.CircleGeometry(1, 24);
    for (const [px, pz, sx, sz] of [[-2.9, 1.2, 1.3, 0.7], [2.8, -10.9, 1.0, 1.6], [1.7, 5.8, 1.4, 0.6], [-3.4, -24.5, 0.8, 1.2], [2.6, 15.5, 1.1, 0.6]]) {
      const m = new THREE.Mesh(puddleGeo, puddleMat);
      m.rotation.x = -PI / 2;
      m.rotation.z = rand() * 2;
      m.position.set(px, 0.018, pz);
      m.scale.set(sx, sz, 1);
      root.add(m);
    }
    addPointLight(0xff3b2c, 6, 9, -6.0, 5.2, -13.0, { flicker: true, amount: 0.35, speed: 1.7, seed: 71, decay: 2 });
  }

  /* ================================================================ */
  /*  CORRIDOR CEILING LIGHTS & DUCTS                                 */
  /* ================================================================ */
  {
    const fixtureMat = new THREE.MeshStandardMaterial({ color: 0x262a2b, roughness: 0.55, metalness: 0.6 });
    function ceilingLight(z, opts = {}) {
      const { lit = true, color = 0xd6e4ff, intensity = 24, amount = 0.3, speed = 6, seed = 1, broken = false } = opts;
      addBox(root, fixtureMat, 0.42, 0.13, 2.35, 0, HIP - 0.1, z, { cast: false });
      addLimb(root, frameMat, [-0.35, HIP, z - 0.8], [0, HIP - 0.04, z - 0.8], 0.015, 0.015, { cast: false, seg: 4 });
      addLimb(root, frameMat, [0.35, HIP, z + 0.8], [0, HIP - 0.04, z + 0.8], 0.015, 0.015, { cast: false, seg: 4 });
      const tubeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      tubeMat.color.setScalar(lit ? 1.8 : 0.035);
      addBox(root, tubeMat, 0.13, 0.035, 2.05, -0.13, HIP - 0.185, z, { cast: false });
      addBox(root, tubeMat, 0.13, 0.035, 2.05, 0.13, HIP - 0.185, z, { cast: false });
      if (lit) {
        addPointLight(color, intensity, 16, 0, 5.72, z, {
          flicker: true, amount, speed, seed, mat: tubeMat, matBase: 1.8, broken, decay: 1.9,
        });
      }
    }
    ceilingLight(36.2, { lit: true, color: 0xffd8a6, intensity: 22, amount: 0.32, speed: 4.6, seed: 101 });
    ceilingLight(29.0, { lit: false });
    ceilingLight(21.5, { lit: true, color: 0xd3e2ff, intensity: 27, amount: 0.5, speed: 7.7, seed: 103 });
    ceilingLight(10.2, { lit: true, color: 0xd3e2ff, intensity: 21, amount: 0.2, speed: 9.2, seed: 104 });
    ceilingLight(-18.0, { lit: true, color: 0xcddfff, intensity: 25, amount: 0.6, speed: 8.4, seed: 105 });
    ceilingLight(-26.0, { lit: false });
    ceilingLight(-34.2, { lit: true, color: 0xa9c3ff, intensity: 15, amount: 0.92, speed: 10.5, seed: 107, broken: true });
    ceilingLight(-39.4, { lit: false });

    // exposed ducts & pipes near the ceiling edges
    const ductMat = new THREE.MeshStandardMaterial({ color: 0x3b4042, roughness: 0.52, metalness: 0.65 });
    addCyl(root, ductMat, 0.16, 0.16, 27.4, 5.62, 5.95, -28.1, 12, { rx: PI / 2, cast: false });
    addCyl(root, ductMat, 0.16, 0.16, 39.6, 5.62, 5.95, 22.1, 12, { rx: PI / 2, cast: false });
    addCyl(root, ductMat, 0.1, 0.1, 27.4, -5.72, 6.02, -28.1, 10, { rx: PI / 2, cast: false });
    addCyl(root, ductMat, 0.13, 0.13, 39.6, -5.62, 5.95, 22.1, 10, { rx: PI / 2, cast: false });
    for (const z of [-38, -32, -26, -20, -16, 6, 12, 18, 26, 34, 40]) {
      addBox(root, frameMat, 0.5, 0.08, 0.1, 5.62, 6.08, z, { cast: false });
    }
  }

  /* ================================================================ */
  /*  SCATTERED PAPERS                                                */
  /* ================================================================ */
  {
    const paperGeo = new THREE.PlaneGeometry(0.28, 0.37);
    for (let i = 0; i < 52; i++) {
      const m = new THREE.Mesh(paperGeo, paperMat);
      const inRoom = rand() > 0.7;
      let px, pz;
      if (inRoom) {
        const r = rand();
        if (r < 0.4) { px = 8.2 + rand() * 8.0; pz = 18.5 + rand() * 13; }
        else if (r < 0.75) { px = -16.2 + rand() * 8.5; pz = -5.5 + rand() * 16; }
        else { px = 8 + rand() * 5.5; pz = -2.5 + rand() * 12; }
      } else {
        px = -5.6 + rand() * 11.2;
        pz = -40 + rand() * 79;
      }
      m.position.set(px, 0.026 + (i % 5) * 0.001, pz);
      m.rotation.set(-PI / 2, 0, rand() * PI * 2);
      m.receiveShadow = true;
      root.add(m);
    }
  }

  /* ================================================================ */
  /*  DUST MOTES                                                      */
  /* ================================================================ */
  const dustCount = 620;
  const dustBase = new Float32Array(dustCount * 3);
  const dustSeeds = new Float32Array(dustCount);
  const dustPos = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i++) {
    dustBase[i * 3] = (rand() - 0.5) * 12.4;
    dustBase[i * 3 + 1] = 0.25 + rand() * 5.6;
    dustBase[i * 3 + 2] = -43 + rand() * 85;
    dustSeeds[i] = rand() * 100;
    dustPos[i * 3] = dustBase[i * 3];
    dustPos[i * 3 + 1] = dustBase[i * 3 + 1];
    dustPos[i * 3 + 2] = dustBase[i * 3 + 2];
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    map: GLOW, color: 0xcfd9e6, size: 0.052, transparent: true, opacity: 0.42, depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true, toneMapped: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  // ==== WORLD PART 9 (LOGIC) CONTINUES BELOW ====

  /* ================================================================ */
  /*  STATE, ANIMATION & PUBLIC API                                   */
  /* ================================================================ */
  const installedFuse = new THREE.Group();
  installedFuse.position.set(6.2, 1.6, 9.86);
  installedFuse.visible = false;
  root.add(installedFuse);
  {
    const fm = new THREE.MeshStandardMaterial({ color: 0xd8d2bc, roughness: 0.35, metalness: 0.1, emissive: 0x6a5218, emissiveIntensity: 0.7 });
    addCyl(installedFuse, fm, 0.055, 0.055, 0.26, 0, 0, 0, 12);
    addCyl(installedFuse, paleMetal, 0.065, 0.065, 0.055, 0, 0.15, 0, 12);
    addCyl(installedFuse, paleMetal, 0.065, 0.065, 0.055, 0, -0.15, 0, 12);
    addCyl(installedFuse, new THREE.MeshStandardMaterial({ color: 0xd06a22, roughness: 0.5 }), 0.06, 0.06, 0.055, 0, 0.03, 0, 12);
  }

  const state = {
    power: false,
    powerLevel: 0,
    stockOpen: false,
    exitOpen: false,
    shutterAmount: 0,
    exitAmount: 0,
  };

  const pickupMap = {};
  for (const p of pickupAnims) {
    pickupMap[p.id] = p;
    p.baseRotY = p.group.rotation.y;
    p.baseRotX = p.group.rotation.x;
    p.baseRotZ = p.group.rotation.z;
  }

  const clamp01 = (v) => Math.max(0, Math.min(1, v));

  function flickerFactor(t, seed, amount = 0.35, broken = false) {
    const n1 = Math.sin(t * 13.7 + seed * 1.37) * 0.5 + 0.5;
    const n2 = Math.sin(t * 47.3 + seed * 2.11) * 0.5 + 0.5;
    let f = 1 - amount * (0.55 * n1 + 0.45 * n2);
    if (broken) {
      const gate = Math.sin(t * 1.9 + seed * 0.7) > 0.15 ? 1 : 0.08;
      const stutter = Math.sin(t * 31.0 + seed) > 0.72 ? 0.22 : 1;
      f *= gate * stutter;
    } else if (n2 > 0.985 - amount * 0.06) {
      f *= 0.35;
    }
    return Math.max(0.035, f);
  }

  function removePickup(id) {
    const p = pickupMap[id];
    if (p) p.group.visible = false;
  }

  function unlockStockDoor() {
    state.stockOpen = true;
    stockDoorCol.active = false;
  }

  function setPowerOn() {
    state.power = true;
    installedFuse.visible = true;
    fuseSlotGlow.material.color.setRGB(0.2, 1.0, 0.55);
    fuseSlotGlow.material.color.multiplyScalar(1.6);
    fuseboxLampMat.color.set(0x3dff88);
    fuseboxLampMat.emissive.set(0x20ff70);
    fuseboxLampMat.emissiveIntensity = 2.6;
    const secLamp = interactPoints._securityLampMat.mat;
    secLamp.color.set(0x45ff92);
    secLamp.emissive.set(0x20ff70);
    secLamp.emissiveIntensity = 2.6;
    securitySign.off = false;
    securitySign.flicker = true;
    audio.powerOn();
  }

  function openExitGate() {
    state.exitOpen = true;
    exitGateCol.active = false;
    exitLock.visible = false;
    exitChain.visible = false;
  }

  function update(dt, time) {
    // sign, fluorescent and emergency-light flicker
    for (const f of flickers) {
      const fac = flickerFactor(time, f.seed ?? 1, f.amount ?? 0.35, f.broken ?? false);
      if (f.kind === 'sign') {
        if (f.off) f.mat.color.setScalar(0.07);
        else f.mat.color.setScalar(f.base * fac);
      } else {
        if (f.mat) f.mat.color.setScalar(f.matBase * fac);
        if (f.light) f.light.intensity = f.base * fac;
      }
    }

    // power restoration ramp
    const pTarget = state.power ? 1 : 0;
    state.powerLevel += (pTarget - state.powerLevel) * Math.min(1, dt * 1.25);
    const pl = state.powerLevel;
    for (const p of poweredLights) {
      p.light.intensity = p.off + (p.on - p.off) * pl * (0.95 + 0.05 * Math.sin(time * 29.0));
    }
    for (const m of poweredMaterials) {
      const s = 0.86 + 0.14 * Math.sin(time * 37.0 + 1.3) * Math.sin(time * 3.1);
      m.mat.color.setScalar(m.off + (m.on - m.off) * pl * s);
    }

    // stockroom door
    const doorTarget = state.stockOpen ? -1.94 : 0;
    const dd = doorTarget - stockDoorPivot.rotation.y;
    if (Math.abs(dd) > 0.0005) {
      stockDoorPivot.rotation.y += Math.sign(dd) * Math.min(Math.abs(dd), dt * 2.1);
    }

    // security shutter
    const shTarget = state.power ? 1 : 0;
    if (state.shutterAmount !== shTarget) {
      state.shutterAmount = clamp01(state.shutterAmount + Math.sign(shTarget - state.shutterAmount) * dt / 2.3);
      const e = state.shutterAmount * state.shutterAmount * (3 - 2 * state.shutterAmount);
      securityShutter.position.y = e * 4.08;
    }

    // exit gate
    const exTarget = state.exitOpen ? 1 : 0;
    if (state.exitAmount !== exTarget) {
      state.exitAmount = clamp01(state.exitAmount + Math.sign(exTarget - state.exitAmount) * dt / 2.6);
      const e = state.exitAmount * state.exitAmount * (3 - 2 * state.exitAmount);
      exitGate.position.y = e * 4.1;
      exitLight.intensity = 14 + e * 36;
    }

    // fusebox lever
    const leverTarget = state.power ? -0.85 : 0.85;
    fuseLever.rotation.x += (leverTarget - fuseLever.rotation.x) * Math.min(1, dt * 5);

    // floating pickups
    for (const p of pickupAnims) {
      if (!p.group.visible) continue;
      p.group.position.y = p.baseY + Math.sin(time * 1.8 + p.phase) * p.bob;
      p.group.rotation.y = p.baseRotY + time * p.spin;
      if (p.glow) {
        const pulse = 0.85 + 0.15 * Math.sin(time * 3.2 + p.phase);
        p.glow.material.opacity = 0.55 + 0.22 * Math.sin(time * 2.6 + p.phase);
        p.glow.scale.setScalar((p.type === 'item' ? 0.65 : 0.95) * pulse);
      }
      if (p.light) p.light.intensity = (p.type === 'key' ? 3.6 : 2.8) * (0.82 + 0.18 * Math.sin(time * 2.4 + p.phase));
    }

    // arcade screens
    for (const s of arcadeScreens) {
      const n = Math.sin(time * 23.0 + s.seed * 7) * Math.sin(time * 7.3 + s.seed);
      const drop = Math.sin(time * 1.7 + s.seed * 2.3) > 0.88 ? 0.3 : 1;
      s.mat.color.setScalar(s.base * (1 - s.flicker * (0.5 + 0.5 * n)) * drop);
    }

    // dust drift
    for (let i = 0; i < dustCount; i++) {
      const ph = dustSeeds[i];
      dustPos[i * 3] = dustBase[i * 3] + Math.sin(time * 0.17 + ph) * 0.42;
      dustPos[i * 3 + 1] = dustBase[i * 3 + 1] + Math.sin(time * 0.24 + ph * 1.7) * 0.32;
      dustPos[i * 3 + 2] = dustBase[i * 3 + 2] + Math.cos(time * 0.12 + ph * 0.6) * 0.5;
    }
    dustGeo.attributes.position.needsUpdate = true;
  }

  return {
    root,
    colliders,
    interactPoints,
    hideSpots,
    state,
    points: {
      brassKey: interactPoints.brassKey,
      fuse: interactPoints.fuse,
      exitKey: interactPoints.exitKey,
      fusebox: new THREE.Vector3(6.05, 1.5, 10.0),
      stockDoor: new THREE.Vector3(-6.2, 1.5, 16.0),
      security: new THREE.Vector3(6.25, 1.6, -20.5),
      exitGate: new THREE.Vector3(0, 1.5, -41.5),
    },
    removePickup,
    unlockStockDoor,
    setPowerOn,
    openExitGate,
    update,
    updatePickup: null,
  };
}
