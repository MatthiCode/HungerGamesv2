// Rendu pixel-art 2D vue du dessus. Tous les sprites sont générés par code (aucun fichier image).
// Le canvas a une petite résolution « virtuelle » étirée en CSS (image-rendering: pixelated).
import { CFG, PLAYER_COLORS } from './config.js';
import { T, hash } from './world.js';

const TS = CFG.TILE;
const MM = 44; // demi-largeur (cases) de la mini-carte

// ---------- Police pixel 3x5 ----------
const FONT_SRC = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110', E: '111100110100111',
  F: '111100110100100', G: '011100101101011', H: '101101111101101', I: '111010010010111', J: '001001001101010',
  K: '101101110101101', L: '100100100100111', M: '101111111101101', N: '110101101101101', O: '010101101101010',
  P: '110101110100100', Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101', Y: '101101010010010',
  Z: '111001010100111', 0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010', 8: '111101111101111',
  9: '111101111001110', '-': '000000111000000', '.': '000000000000010', '!': '010010010000010', '?': '110001010000010',
  '+': '000010111010000', ':': '000010000010000', ' ': '000000000000000', '/': '001001010100100',
};
const FONT = {};
for (const k in FONT_SRC) FONT[k] = FONT_SRC[k];

// Quantification des positions sur la grille de pixels RÉELS de l'écran (mouvement fluide, pixels nets)
let QS = 1;
export function setScale(v) { QS = v; }
const q = (v) => Math.round(v * QS) / QS;

export function textWidth(s) { return s.length * 4 - 1; }
export function drawText(ctx, s, x, y, col = '#fff', align = 'left', shadow = '#000') {
  s = String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
  if (align === 'center') x -= Math.floor(textWidth(s) / 2);
  else if (align === 'right') x -= textWidth(s);
  x = q(x); y = q(y);
  for (let pass = shadow ? 0 : 1; pass < 2; pass++) {
    ctx.fillStyle = pass === 0 ? shadow : col;
    const ox = pass === 0 ? 1 : 0, oy = pass === 0 ? 1 : 0;
    for (let i = 0; i < s.length; i++) {
      const g = FONT[s[i]] || FONT['?'];
      for (let b = 0; b < 15; b++) if (g[b] === '1') ctx.fillRect(x + i * 4 + (b % 3) + ox, y + ((b / 3) | 0) + oy, 1, 1);
    }
  }
}

// ---------- Outils de sprites ----------
function mk(w, h, fn) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false; fn(g, w, h); return c;
}
function rect(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
function px(g, x, y, c) { g.fillStyle = c; g.fillRect(x, y, 1, 1); }
function line(g, x0, y0, x1, y1, c) {
  g.fillStyle = c; let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1, e = dx + dy;
  for (;;) { g.fillRect(x0, y0, 1, 1); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } }
}
function disc(g, cx, cy, r, c) {
  g.fillStyle = c;
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) g.fillRect(cx + x, cy + y, 1, 1);
}
/** Ajoute un contour sombre d'1px autour des pixels opaques. */
function outline(c, col = [22, 20, 36]) {
  const g = c.getContext('2d'); const w = c.width, h = c.height;
  const src = g.getImageData(0, 0, w, h); const dst = g.createImageData(w, h); dst.data.set(src.data);
  const a = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : src.data[(y * w + x) * 4 + 3];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (a(x, y) > 40) continue;
    if (a(x - 1, y) > 40 || a(x + 1, y) > 40 || a(x, y - 1) > 40 || a(x, y + 1) > 40) {
      const i = (y * w + x) * 4; dst.data[i] = col[0]; dst.data[i + 1] = col[1]; dst.data[i + 2] = col[2]; dst.data[i + 3] = 255;
    }
  }
  g.putImageData(dst, 0, 0); return c;
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, Math.round(r * f))); g = Math.max(0, Math.min(255, Math.round(g * f))); b = Math.max(0, Math.min(255, Math.round(b * f)));
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

// ---------- Icônes d'objets (12x12) ----------
export const ICONS = {};
function makeIcons() {
  const I = (name, fn) => { ICONS[name] = outline(mk(14, 14, (g) => { g.translate(1, 1); fn(g); })); };
  I('fist', g => { rect(g, 3, 3, 7, 6, '#f2c9a0'); rect(g, 3, 8, 7, 2, '#d9a77a'); for (let i = 0; i < 4; i++) px(g, 3 + i * 2, 3, '#d9a77a'); rect(g, 9, 5, 2, 3, '#f2c9a0'); });
  I('sword', g => { line(g, 3, 8, 10, 1, '#dfe6ee'); line(g, 4, 8, 10, 2, '#9aa5b4'); line(g, 1, 6, 5, 10, '#f2c230'); line(g, 2, 9, 0, 11, '#8a5a2b'); px(g, 0, 11, '#5a3a1a'); });
  I('spear', g => { line(g, 1, 11, 9, 3, '#8a5a2b'); line(g, 2, 11, 10, 3, '#6b4220'); rect(g, 9, 0, 3, 3, '#dfe6ee'); px(g, 11, 0, '#fff'); px(g, 9, 2, '#9aa5b4'); px(g, 8, 4, '#d63c3c'); });
  I('bow', g => { for (const [x, y] of [[4, 0], [6, 1], [7, 3], [8, 5], [8, 7], [7, 9], [6, 11], [4, 12]]) rect(g, x, y, 2, 1, '#8a5a2b'); line(g, 4, 1, 4, 11, '#eaeaea'); line(g, 2, 6, 9, 6, '#b8c0cc'); px(g, 1, 5, '#d63c3c'); px(g, 1, 7, '#d63c3c'); });
  I('arw', g => { for (const o of [0, 3, 6]) { line(g, 1 + o / 2, 10 - o / 2, 9 + o / 2, 2 - o / 2 + (o ? 0 : 0), '#b8c0cc'); } px(g, 1, 10, '#d63c3c'); px(g, 3, 11, '#d63c3c'); px(g, 5, 12, '#d63c3c'); px(g, 10, 1, '#fff'); });
  const armor = (c1, c2) => g => { rect(g, 3, 2, 6, 9, c1); rect(g, 0, 2, 3, 4, c1); rect(g, 9, 2, 3, 4, c1); rect(g, 4, 2, 4, 2, c2); rect(g, 3, 8, 6, 1, c2); px(g, 5, 5, c2); px(g, 6, 5, c2); };
  I('ar1', armor('#a8743c', '#6b4220')); I('ar2', armor('#aab4c2', '#6d7787'));
  I('mask', g => { disc(g, 6, 5, 4, '#7a8494'); rect(g, 2, 3, 3, 3, '#8fe08a'); rect(g, 7, 3, 3, 3, '#8fe08a'); px(g, 3, 3, '#fff'); px(g, 8, 3, '#fff'); rect(g, 4, 8, 4, 4, '#454d5c'); rect(g, 5, 9, 2, 2, '#46b04a'); });
  I('pot', g => { rect(g, 5, 0, 3, 1, '#8a5a2b'); rect(g, 5, 1, 3, 3, '#dfe6ee'); rect(g, 2, 5, 9, 7, '#d63c3c'); rect(g, 3, 4, 7, 1, '#d63c3c'); rect(g, 3, 6, 2, 3, '#ff8a8a'); rect(g, 2, 10, 9, 2, '#8e2020'); });
  I('rep', g => { rect(g, 3, 3, 6, 9, '#3a74d8'); rect(g, 3, 6, 6, 3, '#f2c230'); rect(g, 4, 1, 4, 2, '#b8c0cc'); px(g, 9, 1, '#fff'); px(g, 10, 0, '#fff'); px(g, 5, 7, '#222'); px(g, 7, 7, '#222'); rect(g, 4, 3, 1, 3, '#8fb4ff'); });
}

// ---------- Tuiles ----------
const tileSets = { water: [], sand: [], grass: [], bush: [], bushFront: [], tree: [], rock: [], rockSand: [] };
function makeTiles() {
  const rnd = (s) => { let a = s; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; };
  for (let v = 0; v < 4; v++) {
    const r = rnd(1000 + v * 77);
    // eau (2 frames)
    for (let f = 0; f < 2; f++) tileSets.water.push(mk(TS, TS, g => {
      rect(g, 0, 0, TS, TS, '#2d6cb4');
      const rr = rnd(500 + v);
      for (let i = 0; i < 5; i++) { const x = Math.floor(rr() * 12), y = Math.floor(rr() * 14); const ox = f ? 2 : 0; rect(g, (x + ox) % 14, y, 3, 1, '#4b8fd2'); }
      for (let i = 0; i < 3; i++) { const x = Math.floor(rr() * 14), y = Math.floor(rr() * 14); px(g, x, y, '#255d9e'); }
    }));
    // sable
    tileSets.sand.push(mk(TS, TS, g => {
      rect(g, 0, 0, TS, TS, '#e8d29b');
      for (let i = 0; i < 9; i++) px(g, Math.floor(r() * 16), Math.floor(r() * 16), '#d6bd7c');
      for (let i = 0; i < 5; i++) px(g, Math.floor(r() * 16), Math.floor(r() * 16), '#f4e5b8');
    }));
    // herbe
    const grass = (g) => {
      rect(g, 0, 0, TS, TS, '#5fae4a');
      for (let i = 0; i < 12; i++) px(g, Math.floor(r() * 16), Math.floor(r() * 16), '#549c40');
      for (let i = 0; i < 7; i++) { const x = Math.floor(r() * 15), y = Math.floor(r() * 14); px(g, x, y, '#79c761'); px(g, x, y + 1, '#4a8f39'); }
      if (v === 1) { px(g, 4, 5, '#fff'); px(g, 5, 5, '#f2d230'); }
      if (v === 3) { px(g, 11, 10, '#ff7a9a'); px(g, 11, 11, '#4a8f39'); }
    };
    tileSets.grass.push(mk(TS, TS, grass));
    // hautes herbes (cachette) : herbe + touffes sombres
    tileSets.bush.push(mk(TS, TS, g => {
      grass(g);
      const rr = rnd(900 + v);
      for (let i = 0; i < 16; i++) {
        const x = Math.floor(rr() * 15), y = 3 + Math.floor(rr() * 12);
        line(g, x, y, x + (rr() < 0.5 ? -1 : 1), y - 4, '#2f7a30'); px(g, x, y - 5, '#2a6a2c');
        px(g, x + 1, y, '#3f9a3c');
      }
    }));
    // avant-plan des hautes herbes (recouvre les jambes d'un joueur caché)
    tileSets.bushFront.push(mk(TS, TS, g => {
      const rr = rnd(1300 + v);
      for (let i = 0; i < 14; i++) {
        const x = Math.floor(rr() * 15), y = 8 + Math.floor(rr() * 8);
        line(g, x, y, x + (rr() < 0.5 ? -1 : 1), y - 5, '#2f7a30'); line(g, x + 1, y, x + 1, y - 3, '#46a443');
      }
      rect(g, 0, 14, TS, 2, '#2a6a2c');
    }));
    // arbre
    tileSets.tree.push(mk(TS, TS, g => {
      grass(g);
      rect(g, 6, 11, 4, 5, '#6b4220'); rect(g, 7, 11, 1, 5, '#8a5a2b');
      g.globalAlpha = 0.25; rect(g, 2, 13, 12, 3, '#000'); g.globalAlpha = 1;
      disc(g, 8, 6, 6, '#2c7a35'); disc(g, 5, 7, 4, '#2c7a35'); disc(g, 11, 7, 4, '#2c7a35');
      disc(g, 8, 4, 4, '#3a9a43'); disc(g, 6, 4, 2, '#4cb552');
      px(g, 10, 7, '#215f2a'); px(g, 9, 9, '#215f2a'); px(g, 5, 9, '#215f2a'); px(g, 8, 3, '#7ad07a');
      if (v % 2) { px(g, 10, 4, '#d63c3c'); px(g, 5, 6, '#d63c3c'); }
    }));
    // rocher
    const rock = (base) => mk(TS, TS, g => {
      base(g);
      g.globalAlpha = 0.25; rect(g, 2, 12, 12, 3, '#000'); g.globalAlpha = 1;
      disc(g, 8, 8, 5, '#838c9a'); disc(g, 7, 7, 3, '#a1abb8'); rect(g, 10, 10, 3, 2, '#6a7381'); px(g, 5, 5, '#c9d1da'); px(g, 11, 6, '#6a7381');
      if (v === 2) { px(g, 4, 10, '#4cb552'); px(g, 5, 11, '#4cb552'); }
    });
    tileSets.rock.push(rock(grass));
    tileSets.rockSand.push(rock((g) => { rect(g, 0, 0, TS, TS, '#e8d29b'); for (let i = 0; i < 6; i++) px(g, Math.floor(r() * 16), Math.floor(r() * 16), '#d6bd7c'); }));
  }
}

// ---------- Sprites de personnages ----------
const playerCache = new Map();
function makePlayerSprite(col, dir, frame, hurt) {
  const key = col + dir + frame + (hurt ? 1 : 0);
  if (playerCache.has(key)) return playerCache.get(key);
  const hairs = { '#e74c3c': '#4a2a1a', '#3498db': '#222', '#2ecc71': '#8a5a2b', '#f1c40f': '#c9a227', '#9b59b6': '#2b1d3a', '#e67e22': '#5a3a1a', '#fd79a8': '#e8e0d0', '#1abc9c': '#333' };
  const hair = hairs[col] || '#333';
  const skin = '#f2c9a0';
  const c = outline(mk(16, 16, g => {
    const bob = frame === 1 ? 1 : 0;
    // jambes
    const legA = frame === 0 ? 0 : (frame === 1 ? 1 : -1);
    if (dir === 'l' || dir === 'r') {
      rect(g, 6, 12 - bob, 2, 3, '#44485a'); rect(g, 8 + legA, 12, 2, 3, '#3a3d4c');
    } else { rect(g, 5, 12 + (frame === 1 ? -1 : 0), 2, 3, '#44485a'); rect(g, 9, 12 + (frame === 2 ? -1 : 0), 2, 3, '#3a3d4c'); }
    // corps
    rect(g, 4, 6 - bob * 0, 8, 6, col); rect(g, 4, 10, 8, 1, shade(col, 0.7)); rect(g, 5, 7, 2, 2, shade(col, 1.25));
    // bras
    if (dir === 'd' || dir === 'u') { rect(g, 3, 7, 1, 4, skin); rect(g, 12, 7, 1, 4, skin); }
    else { rect(g, dir === 'l' ? 3 : 11, 7, 2, 4, skin); }
    // tête
    rect(g, 5, 1, 6, 6, skin);
    if (dir === 'u') { rect(g, 5, 1, 6, 5, hair); }
    else if (dir === 'd') { rect(g, 5, 1, 6, 2, hair); px(g, 5, 3, hair); px(g, 10, 3, hair); px(g, 6, 4, '#222'); px(g, 9, 4, '#222'); }
    else { rect(g, 5, 1, 6, 2, hair); rect(g, dir === 'l' ? 8 : 5, 3, 3, 3, hair); px(g, dir === 'l' ? 6 : 9, 4, '#222'); }
    if (hurt) { g.globalCompositeOperation = 'source-atop'; rect(g, 0, 0, 16, 16, 'rgba(255,255,255,0.75)'); }
  }));
  playerCache.set(key, c); return c;
}

function makeSpiderSprites() {
  const out = [];
  for (let f = 0; f < 2; f++) out.push(outline(mk(16, 12, g => {
    const legs = f ? [[2, 3], [1, 5], [2, 8], [4, 10], [13, 3], [14, 5], [13, 8], [11, 10]] : [[1, 4], [2, 6], [3, 9], [5, 10], [14, 4], [13, 6], [12, 9], [10, 10]];
    for (const [x, y] of legs) { line(g, x, y, x < 8 ? 6 : 9, 6, '#3a2a4a'); }
    disc(g, 8, 6, 4, '#2a1a3a'); disc(g, 8, 5, 2, '#4a2f66'); rect(g, 6, 3, 1, 1, '#ff3030'); rect(g, 9, 3, 1, 1, '#ff3030'); px(g, 8, 8, '#ff7a30');
  })));
  return out;
}

function makeCrates() {
  const crate = (rare, bag) => outline(mk(16, 16, g => {
    if (bag) {
      disc(g, 8, 10, 4, '#b08a55'); rect(g, 6, 5, 4, 3, '#b08a55'); rect(g, 5, 6, 6, 1, '#6b4220'); px(g, 7, 4, '#6b4220'); px(g, 9, 4, '#6b4220'); rect(g, 6, 9, 2, 2, '#d1a96a');
      return;
    }
    g.globalAlpha = 0.3; rect(g, 2, 13, 12, 2, '#000'); g.globalAlpha = 1;
    const a = rare ? '#b078f0' : '#b9803c', b = rare ? '#7a44c0' : '#8a5a2b', c = rare ? '#ffe45a' : '#d9a443';
    rect(g, 2, 4, 12, 9, a); rect(g, 2, 4, 12, 2, c); rect(g, 2, 11, 12, 2, b); rect(g, 2, 4, 2, 9, b); rect(g, 12, 4, 2, 9, b);
    rect(g, 7, 7, 2, 3, rare ? '#fff' : '#f2c230'); px(g, 7, 8, '#6b4220');
  }));
  return { crate: crate(false), rare: crate(true), bag: crate(false, true) };
}

// ---------- Moteur de rendu ----------
export class Renderer {
  constructor(canvas) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.g.imageSmoothingEnabled = false;
    this.vw = 200; this.vh = 150; this.dpr = 1;
    this.S = 2; makeTiles(); makeIcons();
    this.spiderSprites = makeSpiderSprites(); this.crates = makeCrates();
    this.mini = null; this.miniWorld = null;
    this.resize();
  }

  /** Canvas = pixels CSS de l'écran ; chaque « pixel d'art » = S pixels CSS (entier => bords nets).
   *  La caméra et les sprites sont placés au pixel d'écran près => déplacement fluide. */
  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const S = Math.max(2, Math.round(Math.min(w, h) / 190));
    this.S = S; setScale(S);
    this.cv.width = w; this.cv.height = h;
    this.cv.style.width = w + 'px'; this.cv.style.height = h + 'px';
    this.vw = w / S; this.vh = h / S;
    this.g.imageSmoothingEnabled = false; this._vig = null;
  }

  waterFrame(t) { return Math.floor(t * 1.6) & 1; }

  drawTile(g, world, tx, ty, t, x, y, wf) {
    const i = ty * world.W + tx; const tt = tx < 0 || ty < 0 || tx >= world.W || ty >= world.H ? T.WATER : world.tiles[i];
    const v = tt === T.WATER && (tx < 0 || ty < 0 || tx >= world.W || ty >= world.H) ? ((tx & 1) + ((ty & 1) << 1)) : world.vari[i];
    switch (tt) {
      case T.WATER: g.drawImage(tileSets.water[v * 2 + wf], x, y); break;
      case T.SAND: g.drawImage(tileSets.sand[v], x, y); break;
      case T.GRASS: g.drawImage(tileSets.grass[v], x, y); break;
      case T.BUSH: g.drawImage(tileSets.bush[v], x, y); break;
      case T.TREE: g.drawImage(tileSets.tree[v], x, y); break;
      case T.ROCK: g.drawImage(this._sandRock(world, tx, ty) ? tileSets.rockSand[v] : tileSets.rock[v], x, y); break;
    }
    // écume
    if (tt === T.WATER) {
      const L = (a, b) => { const k = a < 0 || b < 0 || a >= world.W || b >= world.H ? 0 : world.tiles[b * world.W + a]; return k !== T.WATER; };
      const off = wf;
      g.fillStyle = '#a8d8f5';
      if (L(tx, ty - 1)) g.fillRect(x, y, TS, 1 + off);
      if (L(tx, ty + 1)) g.fillRect(x, y + TS - 1 - off, TS, 1 + off);
      if (L(tx - 1, ty)) g.fillRect(x, y, 1 + off, TS);
      if (L(tx + 1, ty)) g.fillRect(x + TS - 1 - off, y, 1 + off, TS);
    }
  }
  _sandRock(world, tx, ty) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const t = world.tileAt(tx + dx, ty + dy); if (t === T.SAND || t === T.WATER) return true; }
    return false;
  }

  /** Dessine une scène de menu animée (carte statique + caméra qui se déplace). */
  drawMenu(world, t) {
    const g = this.g; const a = world.arena;
    const cx = a.px + Math.cos(t * 0.12) * 150, cy = a.py + Math.sin(t * 0.09) * 120;
    this.drawWorld(g, world, cx, cy, t, null);
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = 'rgba(8,20,40,0.18)'; g.fillRect(0, 0, this.cv.width, this.cv.height);
  }

  drawWorld(g, world, camx, camy, t, state) {
    const S = this.S;
    const ox = camx - this.vw / 2, oy = camy - this.vh / 2;
    g.setTransform(S, 0, 0, S, -Math.round(ox * S), -Math.round(oy * S));
    const tx0 = Math.floor(ox / TS), ty0 = Math.floor(oy / TS);
    const tx1 = Math.floor((ox + this.vw) / TS), ty1 = Math.floor((oy + this.vh) / TS);
    const wf = this.waterFrame(t);
    const a = world.arena;
    const flood = state && state.phase === 2 ? state.zoneR : 1e9;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      this.drawTile(g, world, tx, ty, t, tx * TS, ty * TS, wf);
      if (flood < 1e8) {
        const dx = tx * TS + 8 - a.px, dy = ty * TS + 8 - a.py;
        if (dx * dx + dy * dy > flood * flood && world.tileAt(tx, ty) !== T.WATER) {
          g.globalAlpha = 0.82; g.drawImage(tileSets.water[(world.vari[ty * world.W + tx] * 2 + wf) % 8], tx * TS, ty * TS); g.globalAlpha = 1;
        }
      }
    }
    return { ox, oy, tx0, ty0, tx1, ty1 };
  }

  draw(cl, t) {
    const g = this.g; const world = cl.world;
    let camx = cl.cam.x, camy = cl.cam.y;
    if (cl.shake > 0) { camx += (Math.random() - 0.5) * cl.shake * 2; camy += (Math.random() - 0.5) * cl.shake * 2; }
    const view = this.drawWorld(g, world, camx, camy, t, cl);
    const { ox, oy } = view;
    const me = cl.me;
    const inView = (x, y, m = 24) => x > ox - m && x < ox + this.vw + m && y > oy - m && y < oy + this.vh + m;

    // ombres/avertissements au sol
    for (const h of cl.hazards) {
      if (h[1] === 1) { // éclair : cercle d'alerte
        const warn = h[5];
        if (warn > 0) {
          const r = 24, p = 1 - warn / 1.1;
          g.strokeStyle = (Math.floor(t * 10) & 1) ? '#ff4a3a' : '#ffd0c0'; g.lineWidth = 1;
          this.pixelCircle(g, h[2], h[3], r, g.strokeStyle);
          this.pixelCircle(g, h[2], h[3], r * (1 - p), '#ff4a3a');
          g.globalAlpha = 0.18 + p * 0.2; disc(g, q(h[2]), q(h[3]), r, '#ff2a1a'); g.globalAlpha = 1;
        }
      } else if (h[1] === 2) { // ravitaillement
        const warn = h[5]; const p = Math.max(0, warn / 5);
        this.pixelCircle(g, h[2], h[3], 14, '#7ec8ff');
        g.globalAlpha = 0.25; disc(g, q(h[2]), q(h[3]), 12, '#7ec8ff'); g.globalAlpha = 1;
        // parachute qui descend
        const y = h[3] - p * 90 - 8;
        g.drawImage(this.crates.rare, q(h[2] - 8), q(y));
        disc(g, q(h[2]), q(y - 8), 7, '#f4f4f8'); rect(g, q(h[2] - 7), q(y - 8), 14, 2, '#d63c3c'); rect(g, q(h[2] - 2), q(y - 14), 4, 6, '#d63c3c');
        line(g, q(h[2] - 6), q(y - 6), q(h[2] - 3), q(y + 4), '#ddd'); line(g, q(h[2] + 6), q(y - 6), q(h[2] + 3), q(y + 4), '#ddd');
      }
    }
    // caisses
    for (const c of cl.crates) {
      if (!inView(c[1], c[2])) continue;
      const spr = c[3] === 2 ? this.crates.rare : c[3] === 1 ? this.crates.bag : this.crates.crate;
      const bob = c[3] === 2 ? q(Math.sin(t * 4) * 1.2) : 0;
      g.drawImage(spr, q(c[1] - 8), q(c[2] - 10 + bob));
      // progression d'ouverture + flèche indiquant la caisse à portée
      if (c[4] > 0) { const bx = q(c[1] - 8), by = q(c[2] - 18); rect(g, bx - 1, by - 1, 18, 5, '#000'); rect(g, bx, by, 16, 3, '#4a3a10'); rect(g, bx, by, Math.max(1, Math.round(16 * c[4])), 3, '#ffd34a'); }
      else if (me.al && (c[1] - me.x) ** 2 + (c[2] - me.y) ** 2 < 15 * 15) { const ay = q(c[2] - 16 + Math.sin(t * 8) * 1.5), ax = q(c[1]); rect(g, ax - 2, ay, 5, 1, '#ffd34a'); rect(g, ax - 1, ay + 1, 3, 1, '#ffd34a'); rect(g, ax, ay + 2, 1, 1, '#ffd34a'); }
      if (c[3] === 2 && (Math.floor(t * 6) & 1)) { px(g, q(c[1] + 4), q(c[2] - 10), '#fff'); px(g, q(c[1] - 6), q(c[2] - 4), '#ffe45a'); }
    }

    // entités triées par y
    const ents = [];
    for (const s of cl.spiders.values()) ents.push({ y: s.y, s });
    for (const p of cl.players.values()) ents.push({ y: p.y, p });
    ents.sort((a, b) => a.y - b.y);
    for (const e of ents) { if (e.s) this.drawSpider(g, e.s, t); else this.drawPlayer(g, cl, e.p, t); }

    // avant-plan des hautes herbes : cache les jambes
    for (let ty = view.ty0; ty <= view.ty1; ty++) for (let tx = view.tx0; tx <= view.tx1; tx++) {
      if (world.tileAt(tx, ty) === T.BUSH) g.drawImage(tileSets.bushFront[world.vari[ty * world.W + tx]], tx * TS, ty * TS);
    }

    // projectiles
    for (const a of cl.projs) {
      const l = Math.hypot(a[2], a[3]) || 1; const dx = a[2] / l, dy = a[3] / l;
      line(g, q(a[0] - dx * 5), q(a[1] - dy * 5), q(a[0]), q(a[1]), '#e8dcc0');
      px(g, q(a[0]), q(a[1]), '#fff');
    }
    this.drawAim(g, cl, t);
    // fumée toxique
    for (const h of cl.hazards) {
      if (h[1] !== 0 || !inView(h[2], h[3], h[4] + 10)) continue;
      this.drawSmoke(g, h, t);
    }
    // particules
    for (const p of cl.particles) { g.globalAlpha = Math.min(1, p.life * 3); rect(g, q(p.x), q(p.y), 2, 2, p.col); }
    g.globalAlpha = 1;
    // éclairs
    for (const h of cl.hazards) {
      if (h[1] === 1 && h[5] <= 0) {
        const f = h[6]; const x = q(h[2]), y = q(h[3]);
        if (f > 0) {
          let cx = x + 4, cy = y - 150;
          g.fillStyle = '#fffbd0';
          while (cy < y) { const nx = x + Math.round((hash(cy, x, 3) - 0.5) * 14), ny = cy + 12; line(g, cx, cy, nx, ny, '#fffbd0'); line(g, cx + 1, cy, nx + 1, ny, '#ffe45a'); cx = nx; cy = ny; }
          g.globalAlpha = Math.min(1, f * 3); disc(g, x, y, 14, '#fffbd0'); g.globalAlpha = 1;
        }
      }
    }
    // textes flottants
    for (const tx of cl.texts) {
      const col = { gold: '#ffe45a', green: '#7dff7d', red: '#ff6a5a', blue: '#7ec8ff' }[tx.col] || '#fff';
      drawText(g, tx.s, tx.x, tx.y, col, 'center');
    }
    // noms
    for (const p of cl.players.values()) {
      if (p.id === cl.id && !cl.me.al) continue;
      const nm = cl.names.get(p.id) || '';
      const hid = (p.fl & 2) && p.id !== cl.id;
      if (hid) continue;
      drawText(g, nm, p.x, p.y - 17, p.id === cl.id ? '#fff' : (cl.cols.get(p.id) || '#fff'), 'center');
      // barre de vie des autres
      if (p.id !== cl.id) { const w = 12; rect(g, q(p.x - 6), q(p.y - 11), w, 2, '#000'); rect(g, q(p.x - 6), q(p.y - 11), Math.max(1, Math.round(w * p.hp / 100)), 1, p.hp > 50 ? '#5fe05f' : p.hp > 25 ? '#f2c230' : '#ff4a3a'); }
    }

    // ----- Écran (coordonnées écran) -----
    g.setTransform(this.S, 0, 0, this.S, 0, 0);
    if (cl.storm) { g.fillStyle = 'rgba(10,14,40,0.28)'; g.fillRect(0, 0, this.vw, this.vh); }
    // zone mortelle : ambiance rouge sur les bords quand on est dehors
    if (cl.phase === 2) {
      const a = world.arena; const d = Math.hypot(me.x - a.px, me.y - a.py);
      if (d > cl.zoneR && me.al) { g.fillStyle = 'rgba(40,120,255,0.22)'; g.fillRect(0, 0, this.vw, this.vh); }
    }
    // fumée : teinte verte quand on est dedans
    for (const h of cl.hazards) if (h[1] === 0 && h[5] <= 0 && Math.hypot(me.x - h[2], me.y - h[3]) < h[4] * 0.9 && me.al) {
      g.fillStyle = me.mk > 0 ? 'rgba(120,200,120,0.10)' : 'rgba(80,200,60,0.30)'; g.fillRect(0, 0, this.vw, this.vh); break;
    }
    if (cl.hurtFlash > 0) { g.fillStyle = `rgba(255,30,30,${cl.hurtFlash * 1.2})`; g.fillRect(0, 0, this.vw, this.vh); }
    if (cl.flash > 0) { g.globalAlpha = Math.min(1, cl.flash); g.fillStyle = cl.flashCol; g.fillRect(0, 0, this.vw, this.vh); g.globalAlpha = 1; }
    // vignette
    this.drawVignette(g);
  }

  /** Aperçu de la trajectoire de l'arc : même logique de visée assistée que le serveur. */
  drawAim(g, cl, t) {
    const me = cl.me;
    if (!me.al || cl.phase !== 2 || me.cur !== 3) return;
    let fx = me.fx, fy = me.fy; const fl = Math.hypot(fx, fy) || 1; fx /= fl; fy /= fl;
    const base = Math.atan2(fy, fx);
    let target = null, td = 1e9;
    const consider = (e) => {
      const dx = e.x - me.x, dy = e.y - me.y, d = Math.hypot(dx, dy);
      if (d >= 154 || d >= td) return;
      let a = Math.atan2(dy, dx) - base; while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI;
      if (Math.abs(a) <= 0.7) { target = e; td = d; }
    };
    for (const p of cl.players.values()) if (p.id !== cl.id) consider(p);
    for (const s of cl.spiders.values()) if (!(s.em > 0)) consider(s);
    let dx = fx, dy = fy;
    if (target) { const l = Math.hypot(target.x - me.x, target.y - me.y) || 1; dx = (target.x - me.x) / l; dy = (target.y - me.y) / l; }
    const ox = me.x, oy = me.y - 3;
    let len = 0;
    for (let d = 8; d <= 172; d += 3) { if (cl.world.blocked(ox + dx * d, oy + dy * d, 1)) break; len = d; }
    if (target) len = Math.min(len, td + 2);
    const has = me.aw > 0;
    const col = !has ? '#8a8a8a' : target ? '#ff5a4a' : '#ffffff';
    g.globalAlpha = 0.9; g.fillStyle = col;
    const march = (t * 24) % 4;
    for (let d = 10 + march; d <= len; d += 5) {
      const X = q(ox + dx * d), Y = q(oy + dy * d);
      g.globalAlpha = 0.95 - 0.4 * (d / 172);
      g.fillStyle = '#10142a'; g.fillRect(X - 1, Y - 1, 3, 3);
      g.fillStyle = col; g.fillRect(X, Y, 2, 2) ;
    }
    g.fillStyle = col;
    g.globalAlpha = 0.95;
    const ex = q(ox + dx * len), ey = q(oy + dy * len);
    rect(g, ex - 4, ey - 1, 9, 3, '#10142a'); rect(g, ex - 1, ey - 4, 3, 9, '#10142a'); rect(g, ex - 3, ey, 7, 1, col); rect(g, ex, ey - 3, 1, 7, col);
    if (target) { this.pixelCircle(g, target.x, target.y - 3, 8 + Math.sin(t * 10), '#ff5a4a'); }
    if (!has) drawText(g, 'PLUS DE FLECHES', ox, oy - 22, '#ff8a7a', 'center');
    g.globalAlpha = 1;
  }

  drawVignette(g) {
    const W = this.cv.width, H = this.cv.height;
    if (!this._vig || this._vig.width !== W || this._vig.height !== H) {
      this._vig = mk(W, H, (c) => {
        const gr = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
        gr.addColorStop(0, 'rgba(0,0,20,0)'); gr.addColorStop(1, 'rgba(0,0,20,0.5)');
        c.fillStyle = gr; c.fillRect(0, 0, W, H);
      });
    }
    g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(this._vig, 0, 0);
  }

  pixelCircle(g, cx, cy, r, col) {
    g.fillStyle = col; const n = Math.max(16, Math.round(r * 3));
    for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; g.fillRect(q(cx) + Math.round(Math.cos(a) * r), q(cy) + Math.round(Math.sin(a) * r), 1, 1); }
  }

  drawSmoke(g, h, t) {
    const x = h[2], y = h[3], r = h[4], warn = h[5], life = h[6];
    if (warn > 0) {
      this.pixelCircle(g, x, y, r * 0.9, (Math.floor(t * 6) & 1) ? '#8fd14f' : '#d0ff90');
      g.globalAlpha = 0.12; disc(g, Math.round(x), Math.round(y), Math.round(r * 0.9), '#8fd14f'); g.globalAlpha = 1;
      return;
    }
    const grow = Math.min(1, (21 - Math.min(life, 21)) * 0.6 + 0.4) * Math.min(1, life * 0.8);
    const R = r * Math.max(0.4, Math.min(1, grow));
    const n = Math.max(6, Math.round(R / 5));
    for (let pass = 0; pass < 2; pass++) {
      g.globalAlpha = pass === 0 ? 0.42 : 0.5;
      for (let i = 0; i < n * (pass ? 1 : 2); i++) {
        const a = i * 2.399 + (pass ? 1.7 : 0) + t * (pass ? -0.3 : 0.25);
        const d = Math.sqrt((i + 0.5) / (n * (pass ? 1 : 2))) * R * 0.85;
        const pr = (pass ? 9 : 13) + Math.sin(t * 2 + i) * 2;
        disc(g, q(x + Math.cos(a) * d), q(y + Math.sin(a) * d + Math.sin(t * 1.5 + i) * 2), Math.round(pr), pass ? '#5a9e2c' : '#7cc23a');
      }
    }
    g.globalAlpha = 1;
  }

  drawSpider(g, s, t) {
    const spr = this.spiderSprites[Math.floor(s.anim) & 1];
    let y = s.y;
    if (s.em > 0) {
      // sort de terre
      const p = Math.min(1, s.em / 1.2);
      g.fillStyle = '#3a2a1a'; g.fillRect(q(s.x - 5), q(s.y - 1), 10, 3);
      g.save(); g.beginPath(); g.rect(q(s.x - 9), q(s.y - 20), 18, 20 + 1); g.clip();
      g.drawImage(spr, q(s.x - 8), q(s.y - 8 + p * 8)); g.restore();
      return;
    }
    g.globalAlpha = 0.3; rect(g, q(s.x - 5), q(y + 3), 10, 2, '#000'); g.globalAlpha = 1;
    g.drawImage(spr, q(s.x - 8), q(y - 8 + (s.moving ? Math.sin(s.anim * 2) * 0.5 : 0)));
    if (s.fl) { g.globalAlpha = 0.6; rect(g, q(s.x - 4), q(y - 4), 8, 7, '#fff'); g.globalAlpha = 1; }
  }

  drawPlayer(g, cl, p, t) {
    const fl = p.fl || 0; const isMe = p.id === cl.id;
    const col = cl.cols.get(p.id) || PLAYER_COLORS[0];
    const fx = isMe ? cl.me.fx : p.fx, fy = isMe ? cl.me.fy : p.fy;
    const dir = Math.abs(fx) > Math.abs(fy) ? (fx < 0 ? 'l' : 'r') : (fy < 0 ? 'u' : 'd');
    const frame = p.moving ? (Math.floor(p.anim) % 4 === 1 ? 1 : Math.floor(p.anim) % 4 === 3 ? 2 : 0) : 0;
    let spr = makePlayerSprite(col, dir === 'r' ? 'l' : dir, frame, !!(fl & 8));
    const x = q(p.x), y = q(p.y);
    const hidden = fl & 2;
    // ombre
    g.globalAlpha = 0.3; rect(g, x - 5, y + 4, 10, 3, '#000'); g.globalAlpha = 1;
    if (hidden) g.globalAlpha = isMe ? 0.5 : 0.7;
    const bobY = p.moving && (frame === 1 || frame === 2) ? -1 : 0;
    const swing = (fl & 4) ? 1 : 0;
    // arme tenue (derrière si on regarde vers le haut)
    const wk = p.wk; const wname = ['fist', 'sword', 'spear', 'bow'][wk] || 'fist';
    const drawWeapon = () => {
      if (wname === 'fist' && !swing) return;
      const ic = ICONS[wname === 'fist' ? 'fist' : wname];
      let wx = x + fx * 8, wy = y - 2 + fy * 6 + bobY;
      if (swing) { wx = x + fx * 14; wy = y - 2 + fy * 11; }
      g.save(); g.translate(q(wx), q(wy));
      if (dir === 'l') g.scale(-1, 1);
      g.drawImage(ic, -7, -7);
      g.restore();
    };
    if (dir === 'u') drawWeapon();
    if (dir === 'r') { g.save(); g.translate(x, 0); g.scale(-1, 1); g.drawImage(spr, -8, y - 12 + bobY); g.restore(); }
    else g.drawImage(spr, x - 8, y - 12 + bobY);
    if (dir !== 'u') drawWeapon();
    g.globalAlpha = 1;
    // arc de frappe
    if (swing && wname !== 'bow') {
      const base = Math.atan2(fy, fx); const r = wname === 'spear' ? 28 : wname === 'sword' ? 20 : 14;
      g.fillStyle = '#fff'; const arc = wname === 'spear' ? 0.25 : 1.0;
      for (let i = -6; i <= 6; i++) { const a = base + (i / 6) * arc; g.globalAlpha = 1 - Math.abs(i) / 8; g.fillRect(x + Math.round(Math.cos(a) * r), y - 3 + Math.round(Math.sin(a) * r), 1, 1); g.fillRect(x + Math.round(Math.cos(a) * (r - 1)), y - 3 + Math.round(Math.sin(a) * (r - 1)), 1, 1); }
      g.globalAlpha = 1;
    }
    // bouclier d'invulnérabilité
    if (fl & 64) { this.pixelCircle(g, x, y - 3, 9 + Math.sin(t * 8), (Math.floor(t * 8) & 1) ? '#9ee7ff' : '#fff'); }
    // répulsif
    if (fl & 128) { g.globalAlpha = 0.5; this.pixelCircle(g, x, y - 2, 12, '#7ea8ff'); g.globalAlpha = 1; }
  }

  /** Mini-carte de l'arène (canvas séparé). */
  drawMinimap(cv, cl) {
    const world = cl.world; if (!world) return;
    if (this.miniWorld !== world) {
      this.miniWorld = world;
      const a = world.arena; const R = MM;
      this.mini = mk(R * 2, R * 2, g => {
        for (let y = 0; y < R * 2; y++) for (let x = 0; x < R * 2; x++) {
          const t = world.tileAt(Math.floor(a.cx - R + x), Math.floor(a.cy - R + y));
          g.fillStyle = t === T.WATER ? '#245d9e' : t === T.SAND ? '#d9c38a' : t === T.TREE ? '#2c7a35' : t === T.BUSH ? '#3f9a3c' : t === T.ROCK ? '#838c9a' : '#5fae4a';
          g.fillRect(x, y, 1, 1);
        }
      });
    }
    const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
    const S = cv.width / (MM * 2);
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(this.mini, 0, 0, cv.width, cv.height);
    const a = world.arena; const px_ = (wx) => ((wx / TS) - (a.cx - MM)) * S, py_ = (wy) => ((wy / TS) - (a.cy - MM)) * S;
    // zone sûre
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.beginPath(); g.arc(px_(a.px), py_(a.py), (cl.zoneR / TS) * S, 0, Math.PI * 2); g.stroke();
    if (cl.phase === 2) { g.fillStyle = 'rgba(30,90,200,0.35)'; g.beginPath(); g.rect(0, 0, cv.width, cv.height); g.arc(px_(a.px), py_(a.py), (cl.zoneR / TS) * S, 0, Math.PI * 2, true); g.fill('evenodd'); }
    for (const m of cl.markers) { g.fillStyle = (Math.floor(performance.now() / 300) & 1) ? '#ffe45a' : '#fff'; g.fillRect(px_(m[0]) - 1.5, py_(m[1]) - 1.5, 3, 3); }
    for (const h of cl.hazards) if (h[1] === 0) { g.fillStyle = 'rgba(120,255,60,0.6)'; g.beginPath(); g.arc(px_(h[2]), py_(h[3]), Math.max(2, (h[4] / TS) * S), 0, 6.28); g.fill(); }
    const me = cl.me; g.fillStyle = cl.cols.get(cl.id) || '#fff'; g.fillRect(px_(me.x) - 2, py_(me.y) - 2, 4, 4); g.strokeStyle = '#000'; g.strokeRect(px_(me.x) - 2.5, py_(me.y) - 2.5, 5, 5);
  }
}
