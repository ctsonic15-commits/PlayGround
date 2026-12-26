import * as THREE from 'three';

/* ------------------------------------------------------------------ */
/*  Deterministic helpers                                              */
/* ------------------------------------------------------------------ */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function toTexture(canvas, { srgb = true, repeat = [1, 1], aniso = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function grain(ctx, w, h, amount, rand, alpha = 0.25) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rand() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(img, 0, 0);
  if (alpha > 0) {
    ctx.save();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < 1200; i++) {
      const x = rand() * w;
      const y = rand() * h;
      const r = rand() * 2.2 + 0.3;
      ctx.fillStyle = rand() > 0.5 ? '#000' : '#fff';
      ctx.fillRect(x, y, r, r);
    }
    ctx.restore();
  }
}

function blotches(ctx, w, h, rand, count, colors, maxR = 120, alpha = 0.25) {
  for (let i = 0; i < count; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const r = 10 + rand() * maxR;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = colors[(rand() * colors.length) | 0];
    g.addColorStop(0, col.replace('ALPHA', (alpha * (0.5 + rand())).toFixed(3)));
    g.addColorStop(1, col.replace('ALPHA', '0'));
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/* ------------------------------------------------------------------ */
/*  Surface textures                                                   */
/* ------------------------------------------------------------------ */
function makeFloor(aniso) {
  const S = 1024;
  const R = rng(11);
  const [c, x] = makeCanvas(S, S);
  const [rc, rx] = makeCanvas(S, S);
  const [bc, bx] = makeCanvas(S, S);
  const n = 4;
  const t = S / n;
  const cA = '#8f8d82';
  const cB = '#3d4746';
  const rA = '#6e6e6e';
  const rB = '#5a5a5a';
  x.fillStyle = '#2a2b28';
  x.fillRect(0, 0, S, S);
  rx.fillStyle = '#d0d0d0';
  rx.fillRect(0, 0, S, S);
  bx.fillStyle = '#1a1a1a';
  bx.fillRect(0, 0, S, S);

  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const light = (i + j) % 2 === 0;
      const px = i * t;
      const py = j * t;
      const g = x.createLinearGradient(px, py, px + t, py + t);
      if (light) {
        g.addColorStop(0, '#9b998d');
        g.addColorStop(0.55, cA);
        g.addColorStop(1, '#77786f');
      } else {
        g.addColorStop(0, '#4a5553');
        g.addColorStop(0.55, cB);
        g.addColorStop(1, '#2d3635');
      }
      x.fillStyle = g;
      x.fillRect(px + 2, py + 2, t - 4, t - 4);

      // marble / terrazzo veins on each tile
      x.save();
      x.beginPath();
      x.rect(px + 3, py + 3, t - 6, t - 6);
      x.clip();
      for (let v = 0; v < 5; v++) {
        x.strokeStyle = light ? `rgba(60,62,58,${0.05 + R() * 0.1})` : `rgba(190,200,190,${0.04 + R() * 0.08})`;
        x.lineWidth = 1 + R() * 3;
        x.beginPath();
        let vx = px + R() * t;
        let vy = py;
        x.moveTo(vx, vy);
        for (let k = 0; k < 4; k++) {
          vx += (R() - 0.5) * 90;
          vy += t / 4;
          x.lineTo(vx, vy);
        }
        x.stroke();
      }
      x.restore();

      rx.fillStyle = light ? rA : rB;
      rx.fillRect(px + 3, py + 3, t - 6, t - 6);
      bx.fillStyle = '#b8b8b8';
      bx.fillRect(px + 3, py + 3, t - 6, t - 6);

      // bevels
      x.strokeStyle = 'rgba(255,255,255,0.09)';
      x.lineWidth = 3;
      x.strokeRect(px + 4, py + 4, t - 8, t - 8);
    }
  }

  // grout lines
  x.strokeStyle = 'rgba(12,13,12,0.85)';
  x.lineWidth = 4;
  rx.strokeStyle = '#f0f0f0';
  rx.lineWidth = 5;
  bx.strokeStyle = '#000';
  bx.lineWidth = 6;
  for (let i = 0; i <= n; i++) {
    for (const ctx of [x, rx, bx]) {
      ctx.beginPath();
      ctx.moveTo(i * t, 0);
      ctx.lineTo(i * t, S);
      ctx.moveTo(0, i * t);
      ctx.lineTo(S, i * t);
      ctx.stroke();
    }
  }

  blotches(x, S, S, R, 28, ['rgba(20,16,10,ALPHA)', 'rgba(50,40,24,ALPHA)', 'rgba(10,14,12,ALPHA)'], 170, 0.34);
  blotches(rx, S, S, R, 28, ['rgba(245,245,245,ALPHA)', 'rgba(180,180,180,ALPHA)'], 150, 0.5);
  // dirty drag marks
  for (let i = 0; i < 18; i++) {
    x.strokeStyle = `rgba(12,10,8,${0.05 + R() * 0.14})`;
    x.lineWidth = 2 + R() * 12;
    x.beginPath();
    const sx = R() * S;
    const sy = R() * S;
    x.moveTo(sx, sy);
    x.bezierCurveTo(sx + 40, sy + R() * 80, sx + 140, sy + R() * 50, sx + 180 + R() * 220, sy + R() * 120);
    x.stroke();
  }
  // small cracks
  for (let i = 0; i < 10; i++) {
    let cx = R() * S;
    let cy = R() * S;
    x.strokeStyle = 'rgba(8,8,7,0.55)';
    x.lineWidth = 1.4;
    x.beginPath();
    x.moveTo(cx, cy);
    for (let k = 0; k < 7; k++) {
      cx += (R() - 0.5) * 44;
      cy += (R() - 0.5) * 44;
      x.lineTo(cx, cy);
    }
    x.stroke();
  }
  grain(x, S, S, 20, R, 0.25);
  grain(rx, S, S, 35, R, 0);

  return {
    map: toTexture(c, { repeat: [1, 1], aniso }),
    roughnessMap: toTexture(rc, { srgb: false, repeat: [1, 1], aniso }),
    bumpMap: toTexture(bc, { srgb: false, repeat: [1, 1], aniso }),
  };
}

function makeWall(aniso) {
  const S = 512;
  const R = rng(22);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#77786d';
  x.fillRect(0, 0, S, S);
  // uneven paint patches
  for (let i = 0; i < 70; i++) {
    const px = R() * S;
    const py = R() * S;
    const r = 20 + R() * 90;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    const tone = R() > 0.5 ? '150,148,132' : '75,82,74';
    g.addColorStop(0, `rgba(${tone},${0.08 + R() * 0.22})`);
    g.addColorStop(1, `rgba(${tone},0)`);
    x.fillStyle = g;
    x.fillRect(px - r, py - r, r * 2, r * 2);
  }
  // peeling plaster exposing darker underlayer
  for (let i = 0; i < 12; i++) {
    const px = R() * S;
    const py = R() * S;
    const w = 18 + R() * 60;
    const h = 14 + R() * 46;
    x.fillStyle = `rgba(63,55,46,${0.4 + R() * 0.3})`;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + w * (0.6 + R() * 0.4), py + R() * 10);
    x.lineTo(px + w, py + h * (0.5 + R() * 0.5));
    x.lineTo(px + w * 0.5, py + h);
    x.lineTo(px - R() * 8, py + h * (0.4 + R() * 0.4));
    x.closePath();
    x.fill();
    x.strokeStyle = 'rgba(180,176,160,0.25)';
    x.lineWidth = 2;
    x.stroke();
  }
  // water streaks
  for (let i = 0; i < 46; i++) {
    const sx = R() * S;
    const sy = R() * S * 0.5;
    const len = 60 + R() * 250;
    const g = x.createLinearGradient(sx, sy, sx, sy + len);
    g.addColorStop(0, `rgba(30,26,20,${0.02 + R() * 0.1})`);
    g.addColorStop(0.4, `rgba(35,28,20,${0.06 + R() * 0.19})`);
    g.addColorStop(1, 'rgba(35,28,20,0)');
    x.fillStyle = g;
    x.fillRect(sx, sy, 2 + R() * 15, len);
  }
  // hairline cracks
  for (let i = 0; i < 7; i++) {
    let cx = R() * S;
    let cy = R() * S;
    x.strokeStyle = 'rgba(24,22,18,0.38)';
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(cx, cy);
    for (let k = 0; k < 9; k++) {
      cx += (R() - 0.5) * 35;
      cy += (R() - 0.5) * 35;
      x.lineTo(cx, cy);
    }
    x.stroke();
  }
  blotches(x, S, S, R, 9, ['rgba(45,55,38,ALPHA)', 'rgba(28,24,18,ALPHA)'], 85, 0.3);
  grain(x, S, S, 22, R, 0.35);
  return toTexture(c, { repeat: [1, 1], aniso });
}

function makeConcrete(aniso) {
  const S = 512;
  const R = rng(33);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#555754';
  x.fillRect(0, 0, S, S);
  blotches(x, S, S, R, 36, ['rgba(28,28,26,ALPHA)', 'rgba(120,118,108,ALPHA)'], 100, 0.35);
  for (let i = 0; i < 22; i++) {
    x.strokeStyle = `rgba(18,18,17,${0.15 + R() * 0.25})`;
    x.lineWidth = 1 + R() * 2;
    let cx = R() * S;
    let cy = R() * S;
    x.beginPath();
    x.moveTo(cx, cy);
    for (let k = 0; k < 5; k++) {
      cx += (R() - 0.5) * 60;
      cy += (R() - 0.5) * 60;
      x.lineTo(cx, cy);
    }
    x.stroke();
  }
  grain(x, S, S, 42, R, 0.4);
  return toTexture(c, { aniso });
}

function makeShutter(aniso) {
  const S = 512;
  const R = rng(44);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#4c5250';
  x.fillRect(0, 0, S, S);
  const rib = 24;
  for (let i = 0; i < S / rib; i++) {
    const y = i * rib;
    const g = x.createLinearGradient(0, y, 0, y + rib);
    g.addColorStop(0, '#262b2a');
    g.addColorStop(0.28, '#7b827e');
    g.addColorStop(0.55, '#565d5a');
    g.addColorStop(0.85, '#313635');
    g.addColorStop(1, '#1b1f1e');
    x.fillStyle = g;
    x.fillRect(0, y, S, rib);
  }
  // grime and rust blooms
  blotches(x, S, S, R, 22, ['rgba(88,45,18,ALPHA)', 'rgba(30,22,16,ALPHA)', 'rgba(12,14,12,ALPHA)'], 95, 0.45);
  for (let i = 0; i < 28; i++) {
    const sx = R() * S;
    const g = x.createLinearGradient(0, 0, 0, 120 + R() * 280);
    g.addColorStop(0, `rgba(58,32,14,${0.18 + R() * 0.3})`);
    g.addColorStop(1, 'rgba(58,32,14,0)');
    x.fillStyle = g;
    x.fillRect(sx, 0, 2 + R() * 10, 400);
  }
  // spray tag
  x.save();
  x.translate(70, 300);
  x.rotate(-0.11);
  x.font = '900 84px Impact, "Arial Black", sans-serif';
  x.lineWidth = 3;
  x.strokeStyle = 'rgba(190,40,36,0.72)';
  x.fillStyle = 'rgba(185,42,38,0.52)';
  x.strokeText('NO WAY OUT', 0, 0);
  x.fillText('NO WAY OUT', 0, 0);
  x.restore();
  x.fillStyle = 'rgba(200,200,190,0.35)';
  x.font = '700 26px "Courier New", monospace';
  x.fillText('MALL SECURITY SEAL 11/09', 140, 462);
  grain(x, S, S, 22, R, 0.3);
  return toTexture(c, { aniso });
}

function makeCarpet(aniso) {
  const S = 512;
  const R = rng(55);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#1b1730';
  x.fillRect(0, 0, S, S);
  // 80s arcade confetti shapes
  const cols = ['#e83f8f', '#38d6d0', '#f2c84b', '#7a56e8', '#e8762f'];
  for (let i = 0; i < 70; i++) {
    x.save();
    x.translate(R() * S, R() * S);
    x.rotate(R() * Math.PI * 2);
    x.globalAlpha = 0.25 + R() * 0.45;
    x.fillStyle = cols[(R() * cols.length) | 0];
    const k = R();
    if (k < 0.33) {
      x.beginPath();
      x.moveTo(0, -22);
      x.lineTo(16, 12);
      x.lineTo(-16, 12);
      x.closePath();
      x.fill();
    } else if (k < 0.66) {
      x.beginPath();
      x.arc(0, 0, 10 + R() * 10, 0, Math.PI * 2);
      x.fill();
    } else {
      x.fillRect(-18, -5, 36, 10);
    }
    x.restore();
  }
  // worn dark patches
  blotches(x, S, S, R, 26, ['rgba(8,6,12,ALPHA)', 'rgba(10,8,14,ALPHA)'], 110, 0.6);
  grain(x, S, S, 40, R, 0.4);
  return toTexture(c, { aniso });
}

function makeWood(aniso) {
  const S = 512;
  const R = rng(66);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#4a2f1f';
  x.fillRect(0, 0, S, S);
  const plank = 64;
  for (let i = 0; i < S / plank; i++) {
    const g = x.createLinearGradient(0, i * plank, 0, (i + 1) * plank);
    const v = 50 + R() * 35;
    g.addColorStop(0, `rgb(${v + 34},${v + 8},${v - 14})`);
    g.addColorStop(0.5, `rgb(${v + 20},${v - 2},${v - 20})`);
    g.addColorStop(1, `rgb(${v + 8},${v - 12},${v - 28})`);
    x.fillStyle = g;
    x.fillRect(0, i * plank, S, plank - 2);
    // grain
    for (let k = 0; k < 16; k++) {
      x.strokeStyle = `rgba(20,10,4,${0.08 + R() * 0.16})`;
      x.lineWidth = 1 + R();
      x.beginPath();
      const yy = i * plank + R() * plank;
      x.moveTo(0, yy);
      x.bezierCurveTo(150, yy + (R() - 0.5) * 16, 350, yy + (R() - 0.5) * 16, S, yy + (R() - 0.5) * 8);
      x.stroke();
    }
    x.fillStyle = 'rgba(8,8,8,0.65)';
    x.fillRect(0, i * plank + plank - 2, S, 2);
  }
  blotches(x, S, S, R, 16, ['rgba(15,10,6,ALPHA)', 'rgba(120,105,80,ALPHA)'], 80, 0.25);
  grain(x, S, S, 18, R, 0.2);
  return toTexture(c, { aniso });
}

function makeTerrazzo(aniso) {
  const S = 512;
  const R = rng(77);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#7e7667';
  x.fillRect(0, 0, S, S);
  const cols = ['#d8cfb8', '#3a3c37', '#9a4a35', '#5d7a7a', '#e2d7c4', '#2a2b29'];
  for (let i = 0; i < 2800; i++) {
    x.fillStyle = cols[(R() * cols.length) | 0];
    x.globalAlpha = 0.3 + R() * 0.5;
    const px = R() * S;
    const py = R() * S;
    const r = 1 + R() * 5;
    x.beginPath();
    x.ellipse(px, py, r * (0.6 + R()), r * (0.5 + R() * 0.6), R() * 3, 0, Math.PI * 2);
    x.fill();
  }
  x.globalAlpha = 1;
  blotches(x, S, S, R, 20, ['rgba(25,20,12,ALPHA)', 'rgba(20,14,8,ALPHA)'], 100, 0.4);
  x.strokeStyle = 'rgba(20,18,14,0.65)';
  x.lineWidth = 3;
  x.strokeRect(0, 0, S, S);
  grain(x, S, S, 26, R, 0.25);
  return toTexture(c, { aniso });
}

function makeCeiling(aniso) {
  const S = 256;
  const R = rng(88);
  const [c, x] = makeCanvas(S, S);
  x.fillStyle = '#2f302d';
  x.fillRect(0, 0, S, S);
  x.strokeStyle = '#131413';
  x.lineWidth = 6;
  x.strokeRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = `rgba(10,10,9,${0.1 + R() * 0.2})`;
    x.beginPath();
    x.arc(R() * S, R() * S, 1 + R() * 2, 0, Math.PI * 2);
    x.fill();
  }
  blotches(x, S, S, R, 8, ['rgba(70,50,24,ALPHA)', 'rgba(8,8,8,ALPHA)'], 70, 0.45);
  grain(x, S, S, 18, R, 0.2);
  return toTexture(c, { aniso });
}

function makeBlobShadow() {
  const [c, x] = makeCanvas(128, 128);
  const g = x.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, 'rgba(0,0,0,0.82)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return t;
}

/* ------------------------------------------------------------------ */
/*  Signs, posters and screens                                         */
/* ------------------------------------------------------------------ */
export function makeTextTexture({
  width = 1024,
  height = 256,
  bg = '#08090a',
  title = '',
  sub = '',
  color = '#e9e2cf',
  glow = '#ffd9a0',
  border = null,
  font = '800',
  titleSize = 150,
  subSize = 42,
  stripes = false,
  bgAlpha = 1,
}) {
  const [c, x] = makeCanvas(width, height);
  x.clearRect(0, 0, width, height);
  if (bgAlpha > 0) {
    x.fillStyle = bg;
    x.globalAlpha = bgAlpha;
    x.fillRect(0, 0, width, height);
    x.globalAlpha = 1;
  }
  if (stripes) {
    x.save();
    x.globalAlpha = 0.12;
    x.fillStyle = glow;
    for (let i = -height; i < width; i += 46) {
      x.beginPath();
      x.moveTo(i, height);
      x.lineTo(i + 22, height);
      x.lineTo(i + 22 + height, 0);
      x.lineTo(i + height, 0);
      x.closePath();
      x.fill();
    }
    x.restore();
  }
  if (border) {
    x.strokeStyle = border;
    x.lineWidth = Math.max(4, height * 0.025);
    x.strokeRect(14, 14, width - 28, height - 28);
  }
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const cy = sub ? height * 0.43 : height * 0.52;
  x.save();
  x.font = `${font} ${titleSize}px "Barlow Condensed", "Arial Narrow", Impact, sans-serif`;
  x.shadowColor = glow;
  x.shadowBlur = height * 0.11;
  x.fillStyle = color;
  x.fillText(title, width / 2, cy);
  x.shadowBlur = height * 0.035;
  x.fillText(title, width / 2, cy);
  x.restore();
  if (sub) {
    x.save();
    x.font = `500 ${subSize}px "IBM Plex Mono", "Courier New", monospace`;
    x.fillStyle = glow;
    x.globalAlpha = 0.9;
    x.letterSpacing = '6px';
    x.fillText(sub, width / 2, height * 0.8);
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function makePosterTexture(kind, seed = 1) {
  const W = 512;
  const H = 720;
  const R = rng(seed * 97 + 13);
  const [c, x] = makeCanvas(W, H);
  x.fillStyle = '#d9d1bd';
  x.fillRect(0, 0, W, H);
  if (kind === 'missing') {
    x.fillStyle = '#191a19';
    x.fillRect(0, 0, W, 150);
    x.fillStyle = '#e8e0c8';
    x.textAlign = 'center';
    x.font = '900 108px "Barlow Condensed", Impact, sans-serif';
    x.fillText('MISSING', W / 2, 112);
    // eerie silhouette portrait
    x.fillStyle = '#232420';
    x.fillRect(96, 180, 320, 330);
    const g = x.createRadialGradient(256, 310, 10, 256, 320, 180);
    g.addColorStop(0, 'rgba(160,155,135,0.8)');
    g.addColorStop(0.5, 'rgba(60,62,56,0.8)');
    g.addColorStop(1, 'rgba(10,11,10,1)');
    x.fillStyle = g;
    x.fillRect(96, 180, 320, 330);
    x.fillStyle = '#0b0c0b';
    x.beginPath();
    x.ellipse(256, 318, 70, 86, 0, 0, Math.PI * 2);
    x.fill();
    x.beginPath();
    x.moveTo(150, 510);
    x.quadraticCurveTo(256, 380, 362, 510);
    x.closePath();
    x.fill();
    x.fillStyle = 'rgba(235,225,205,0.9)';
    x.beginPath();
    x.arc(230, 312, 14, 0, Math.PI * 2);
    x.arc(282, 312, 14, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#0c0d0c';
    x.beginPath();
    x.arc(230, 314, 7, 0, Math.PI * 2);
    x.arc(282, 314, 7, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = '#161716';
    x.textAlign = 'center';
    x.font = '900 48px "Barlow Condensed", Impact, sans-serif';
    x.fillText('MALL SECURITY GUARD', W / 2, 575);
    x.font = '600 27px "IBM Plex Mono", monospace';
    x.fillText('LAST SEEN: NORTH CONCOURSE', W / 2, 615);
    x.fillStyle = '#7a1c18';
    x.font = '700 24px "IBM Plex Mono", monospace';
    x.fillText('DO NOT APPROACH. DO NOT CALL OUT.', W / 2, 660);
    x.fillStyle = '#2c2a26';
    x.font = '500 20px "IBM Plex Mono", monospace';
    x.fillText('MERIDIAN MALL · 11.09', W / 2, 696);
  } else if (kind === 'sale') {
    x.fillStyle = '#a52620';
    x.fillRect(0, 0, W, 220);
    x.fillStyle = '#f4e6ca';
    x.textAlign = 'center';
    x.font = '900 180px "Barlow Condensed", Impact, sans-serif';
    x.fillText('FINAL', W / 2, 125);
    x.fillText('DAYS', W / 2, 250);
    x.fillStyle = '#26231f';
    x.font = '800 66px "Barlow Condensed", Impact, sans-serif';
    x.fillText('EVERYTHING MUST GO', W / 2, 360);
    x.font = '600 33px "IBM Plex Mono", monospace';
    x.fillText('UP TO', W / 2, 430);
    x.fillStyle = '#a52620';
    x.font = '900 170px "Barlow Condensed", Impact, sans-serif';
    x.fillText('90% OFF', W / 2, 560);
    x.fillStyle = '#2a2722';
    x.font = '500 24px "IBM Plex Mono", monospace';
    x.fillText('MERIDIAN MALL · CLOSING SALE', W / 2, 650);
    x.fillText('NO REFUNDS · NO RETURNS', W / 2, 688);
  } else if (kind === 'notice') {
    x.fillStyle = '#1c2326';
    x.fillRect(0, 0, W, 130);
    x.fillStyle = '#e8dcc0';
    x.textAlign = 'center';
    x.font = '900 82px "Barlow Condensed", Impact, sans-serif';
    x.fillText('NOTICE TO TENANTS', W / 2, 88);
    x.fillStyle = '#2e2c27';
    x.textAlign = 'left';
    x.font = '600 27px "IBM Plex Mono", monospace';
    const lines = [
      'RE: PERMANENT CLOSURE',
      '',
      'The Meridian Mall is closed to the',
      'public effective immediately.',
      '',
      'All exterior doors have been sealed.',
      'Do not remain in the building after',
      'dusk. Do not respond to knocking.',
      '',
      'Building services will continue',
      'nightly maintenance rounds.',
      '',
      '— MERIDIAN MANAGEMENT',
    ];
    lines.forEach((l, i) => x.fillText(l, 50, 190 + i * 37));
    x.strokeStyle = '#8e2a23';
    x.lineWidth = 7;
    x.save();
    x.translate(370, 560);
    x.rotate(-0.2);
    x.strokeRect(-115, -36, 230, 72);
    x.fillStyle = '#8e2a23';
    x.font = '900 42px "Barlow Condensed", Impact, sans-serif';
    x.fillText('CONDEMNED', -100, 14);
    x.restore();
  } else {
    // kids drawing / mall directory
    x.fillStyle = '#d8cfb7';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#24342f';
    x.fillRect(0, 0, W, 110);
    x.fillStyle = '#e6dcc4';
    x.textAlign = 'center';
    x.font = '900 70px "Barlow Condensed", Impact, sans-serif';
    x.fillText('MERIDIAN MALL', W / 2, 76);
    x.strokeStyle = '#2b2e2b';
    x.lineWidth = 8;
    x.strokeRect(70, 165, 372, 380);
    x.fillStyle = '#b5ab94';
    x.fillRect(228, 165, 56, 380);
    x.fillRect(70, 330, 372, 56);
    x.fillStyle = '#8a2f28';
    x.fillRect(70, 480, 372, 65);
    x.fillStyle = '#e6dcc4';
    x.font = '700 26px "IBM Plex Mono", monospace';
    x.fillText('NORTH EXIT', W / 2, 522);
    x.fillStyle = '#2e2c27';
    x.font = '600 28px "IBM Plex Mono", monospace';
    x.textAlign = 'left';
    x.fillText('FOOD COURT', 280, 250);
    x.fillText('ARCADE', 280, 300);
    x.fillText('SECURITY', 280, 430);
    x.fillText('STOCKROOM', 86, 280);
    x.fillText('DEPARTMENT STORE', 86, 450);
    x.fillStyle = '#8a2f28';
    x.font = '800 38px "Barlow Condensed", Impact, sans-serif';
    x.textAlign = 'center';
    x.fillText('YOU ARE HERE', W / 2, 600);
    x.fillStyle = '#2e2c27';
    x.beginPath();
    x.arc(W / 2, 632, 12, 0, Math.PI * 2);
    x.fill();
    x.font = '500 22px "IBM Plex Mono", monospace';
    x.fillText('SOUTH ENTRANCE · CONCOURSE', W / 2, 688);
  }
  // age / stains
  blotches(x, W, H, R, 22, ['rgba(40,28,14,ALPHA)', 'rgba(20,16,10,ALPHA)', 'rgba(80,60,26,ALPHA)'], 140, 0.35);
  for (let i = 0; i < 26; i++) {
    x.strokeStyle = `rgba(28,22,15,${0.04 + R() * 0.15})`;
    x.lineWidth = 1 + R() * 2;
    x.beginPath();
    const px = R() * W;
    const py = R() * H;
    x.moveTo(px, py);
    x.lineTo(px + (R() - 0.5) * 90, py + (R() - 0.5) * 40);
    x.stroke();
  }
  grain(x, W, H, 22, R, 0.3);
  // torn corner
  x.fillStyle = '#111';
  x.beginPath();
  x.moveTo(W, H);
  x.lineTo(W - 40 - R() * 30, H);
  x.lineTo(W, H - 50 - R() * 20);
  x.closePath();
  x.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A tiny glowing CRT / arcade screen. */
export function makeScreenTexture(index = 0) {
  const W = 256;
  const H = 256;
  const [c, x] = makeCanvas(W, H);
  const palettes = [
    ['#050816', '#35f2ff', '#ff3c9e', '#f8e14a'],
    ['#10051a', '#ff4fc3', '#4fffe1', '#ffe26a'],
    ['#04120c', '#6dff6a', '#ffd23f', '#ff5a36'],
    ['#0d0614', '#b38cff', '#3ee0ff', '#ff6f91'],
  ];
  const [bg, a, b, d] = palettes[index % palettes.length];
  x.fillStyle = bg;
  x.fillRect(0, 0, W, H);
  // stars
  for (let i = 0; i < 50; i++) x.fillStyle = i % 3 ? b : a, x.fillRect((i * 73) % W, (i * 41) % H, 2, 2);
  const R = rng(index * 5 + 3);
  if (index % 4 === 0) {
    // space shooter
    x.fillStyle = d;
    x.beginPath();
    x.moveTo(128, 160);
    x.lineTo(150, 218);
    x.lineTo(128, 204);
    x.lineTo(106, 218);
    x.closePath();
    x.fill();
    x.fillStyle = a;
    x.font = '700 22px "IBM Plex Mono", monospace';
    x.fillText('INSERT COIN', 45, 36);
    x.fillStyle = b;
    for (let i = 0; i < 7; i++) x.fillRect(30 + i * 31, 70 + ((i * 37) % 60), 18, 12);
    x.fillStyle = '#fff';
    x.fillRect(90, 100, 32, 8);
    x.fillStyle = 'rgba(255,255,255,0.08)';
    for (let y = 0; y < H; y += 4) x.fillRect(0, y, W, 1);
  } else if (index % 4 === 1) {
    // race game
    x.fillStyle = '#1a0b2a';
    x.beginPath();
    x.moveTo(20, H);
    x.lineTo(110, 95);
    x.lineTo(146, 95);
    x.lineTo(236, H);
    x.closePath();
    x.fill();
    x.strokeStyle = b;
    x.lineWidth = 10;
    x.setLineDash([26, 20]);
    x.beginPath();
    x.moveTo(128, 100);
    x.lineTo(128, H);
    x.stroke();
    x.setLineDash([]);
    x.fillStyle = d;
    x.fillRect(104, 185, 48, 36);
    x.fillStyle = a;
    x.fillRect(0, 0, W, 70);
    x.fillStyle = '#0a0a12';
    x.font = '900 46px "Barlow Condensed", Impact, sans-serif';
    x.fillText('TURBO', 16, 52);
    x.fillStyle = '#fff';
    x.font = '700 22px "IBM Plex Mono", monospace';
    x.fillText('1UP 004500', 130, 90);
    x.fillStyle = 'rgba(255,255,255,0.07)';
    for (let y = 0; y < H; y += 4) x.fillRect(0, y, W, 1);
  } else if (index % 4 === 2) {
    // broken static screen
    x.fillStyle = '#0b1512';
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 900; i++) {
      const v = (R() * 70) | 0;
      x.fillStyle = `rgba(${120 + v},${255},${170 + v * 0.3},${0.15 + R() * 0.4})`;
      x.fillRect(R() * W, R() * H, 2 + R() * 6, 1 + R() * 2);
    }
    x.fillStyle = 'rgba(0,0,0,0.5)';
    x.fillRect(0, 110, W, 48);
    x.fillStyle = '#d6ffe1';
    x.font = '700 26px "IBM Plex Mono", monospace';
    x.fillText('NO SIGNAL', 72, 142);
    for (let y = 0; y < H; y += 4) {
      x.fillStyle = 'rgba(0,0,0,0.25)';
      x.fillRect(0, y, W, 1);
    }
  } else {
    // ghost maze
    x.fillStyle = '#07051a';
    x.fillRect(0, 0, W, H);
    x.strokeStyle = '#3c5cff';
    x.lineWidth = 5;
    for (let i = 0; i < 6; i++) {
      x.strokeRect(24 + (i % 3) * 72, 70 + ((i / 3) | 0) * 62, 56, 46);
    }
    x.fillStyle = d;
    x.beginPath();
    x.arc(128, 140, 20, Math.PI, 0);
    x.lineTo(148, 168);
    x.lineTo(108, 168);
    x.closePath();
    x.fill();
    x.fillStyle = '#0a0a1a';
    x.beginPath();
    x.arc(120, 138, 4, 0, Math.PI * 2);
    x.arc(136, 138, 4, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = a;
    x.font = '700 24px "IBM Plex Mono", monospace';
    x.fillText('HIGH SCORE 9999', 26, 36);
    x.fillStyle = 'rgba(255,255,255,0.07)';
    for (let y = 0; y < H; y += 4) x.fillRect(0, y, W, 1);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/* ------------------------------------------------------------------ */
/*  Creature skin                                                      */
/* ------------------------------------------------------------------ */
function makeSkin(aniso) {
  const S = 512;
  const R = rng(666);
  const [c, x] = makeCanvas(S, S);
  const [bc, bx] = makeCanvas(S, S);
  x.fillStyle = '#9c9b90';
  x.fillRect(0, 0, S, S);
  bx.fillStyle = '#808080';
  bx.fillRect(0, 0, S, S);
  // mottled bruised skin
  blotches(x, S, S, R, 46, ['rgba(64,70,74,ALPHA)', 'rgba(126,108,107,ALPHA)', 'rgba(58,44,48,ALPHA)', 'rgba(181,178,160,ALPHA)'], 95, 0.42);
  blotches(bx, S, S, R, 30, ['rgba(30,30,30,ALPHA)', 'rgba(220,220,220,ALPHA)'], 70, 0.5);
  // dark veins
  for (let i = 0; i < 34; i++) {
    let vx = R() * S;
    let vy = R() * S;
    x.strokeStyle = `rgba(38,32,48,${0.25 + R() * 0.3})`;
    x.lineWidth = 0.8 + R() * 2.2;
    x.beginPath();
    x.moveTo(vx, vy);
    for (let k = 0; k < 8; k++) {
      vx += (R() - 0.5) * 55;
      vy += (R() - 0.45) * 55;
      x.lineTo(vx, vy);
    }
    x.stroke();
  }
  // pores and scabs
  for (let i = 0; i < 600; i++) {
    x.fillStyle = R() > 0.7 ? 'rgba(48,26,24,0.5)' : 'rgba(40,42,40,0.25)';
    x.beginPath();
    x.arc(R() * S, R() * S, 0.5 + R() * 2.4, 0, Math.PI * 2);
    x.fill();
  }
  grain(x, S, S, 28, R, 0.3);
  grain(bx, S, S, 45, R, 0);
  return {
    map: toTexture(c, { aniso }),
    bumpMap: toTexture(bc, { srgb: false, aniso }),
  };
}

/* ------------------------------------------------------------------ */
/*  Library factory                                                    */
/* ------------------------------------------------------------------ */
export function createTextureLibrary(renderer) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const floor = makeFloor(aniso);
  const wall = makeWall(aniso);
  const concrete = makeConcrete(aniso);
  const shutter = makeShutter(aniso);
  const carpet = makeCarpet(aniso);
  const wood = makeWood(aniso);
  const terrazzo = makeTerrazzo(aniso);
  const ceiling = makeCeiling(aniso);
  const skin = makeSkin(aniso);
  return {
    floor,
    wall,
    concrete,
    shutter,
    carpet,
    wood,
    terrazzo,
    ceiling,
    skin,
    blobShadow: makeBlobShadow(),
  };
}

export function withRepeat(tex, x, y) {
  const t = tex.clone();
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(x, y);
  t.needsUpdate = true;
  return t;
}
