// Génération déterministe du monde (même seed => même carte chez tous les joueurs).
// IMPORTANT : on n'utilise ici que + - * / sqrt floor (exacts en IEEE-754) pour que
// Safari (iPhone/iPad) et les autres navigateurs obtiennent exactement la même carte.
import { CFG } from './config.js';

export const T = { WATER: 0, SAND: 1, GRASS: 2, BUSH: 3, TREE: 4, ROCK: 5 };

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(x, y, s) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function vnoise(x, y, s) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, s), b = hash(x0 + 1, y0, s), c = hash(x0, y0 + 1, s), d = hash(x0 + 1, y0 + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s) {
  return vnoise(x, y, s) * 0.65 + vnoise(x * 2.1 + 17.3, y * 2.1 + 9.1, s + 7) * 0.35;
}

/** Positions des îles privées (calculées par l'hôte, envoyées aux clients). */
export function islandPositions(n) {
  const out = [];
  const c = CFG.MAP / 2, ring = 74;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i / n) * Math.PI * 2;
    out.push([Math.round((c + Math.cos(a) * ring) * 2) / 2, Math.round((c + Math.sin(a) * ring) * 2) / 2]);
  }
  return out;
}

export class World {
  constructor(seed, isl) {
    const W = CFG.MAP, H = CFG.MAP, TS = CFG.TILE;
    this.seed = seed; this.W = W; this.H = H;
    this.tiles = new Uint8Array(W * H);
    this.vari = new Uint8Array(W * H);
    this.region = new Int8Array(W * H).fill(-1);
    const cx = W / 2, cy = H / 2;
    this.arena = { cx, cy, R: 30, clear: 4, px: cx * TS, py: cy * TS, zoneR: 30 * TS };
    this.islands = isl.map(([x, y]) => ({ cx: x, cy: y, R: 9.5, clear: 3.2, px: x * TS, py: y * TS }));
    const regions = [this.arena, ...this.islands];
    this.regions = regions;

    // 1. Forme des îles
    for (let ri = 0; ri < regions.length; ri++) {
      const r = regions[ri];
      const ext = Math.ceil(r.R * 1.35);
      for (let y = Math.max(0, Math.floor(r.cy - ext)); y < Math.min(H, Math.ceil(r.cy + ext)); y++) {
        for (let x = Math.max(0, Math.floor(r.cx - ext)); x < Math.min(W, Math.ceil(r.cx + ext)); x++) {
          const dx = x + 0.5 - r.cx, dy = y + 0.5 - r.cy;
          const d = Math.sqrt(dx * dx + dy * dy) / r.R;
          const nz = fbm(x * 0.12, y * 0.12, seed + ri * 13);
          const m = d + (nz - 0.5) * 0.55;
          if (m < 0.9) {
            const i = y * W + x;
            this.tiles[i] = m > 0.74 ? T.SAND : T.GRASS;
            this.region[i] = ri;
          }
        }
      }
    }

    // 2. Décor (arbres, rochers, hautes herbes = cachettes)
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        this.vari[i] = Math.floor(hash(x, y, seed + 9) * 4);
        const ri = this.region[i];
        if (ri < 0) continue;
        const r = regions[ri];
        const dx = x + 0.5 - r.cx, dy = y + 0.5 - r.cy;
        const d = Math.sqrt(dx * dx + dy * dy);
        if (d < r.clear) { this.tiles[i] = T.GRASS; continue; }
        const rr = hash(x, y, seed + 5), rb = hash(x, y, seed + 6);
        if (this.tiles[i] === T.SAND) { if (rr < 0.012) this.tiles[i] = T.ROCK; continue; }
        const f1 = fbm(x * 0.11, y * 0.11, seed + 101);
        const f2 = fbm(x * 0.16, y * 0.16, seed + 202);
        if (ri === 0) {
          if (f1 > 0.58 && rr < 0.6) this.tiles[i] = T.TREE;
          else if (f2 > 0.56 && rb < 0.82) this.tiles[i] = T.BUSH;
          else if (rr < 0.022) this.tiles[i] = T.ROCK;
          else if (rr > 0.975) this.tiles[i] = T.TREE;
        } else {
          if (rr < 0.055) this.tiles[i] = T.TREE;
          else if (rr < 0.08) this.tiles[i] = T.ROCK;
          else if (f2 > 0.64 && rb < 0.55) this.tiles[i] = T.BUSH;
        }
      }
    }

    // 3. Supprime les zones inaccessibles (transformées en arbres)
    const seen = new Uint8Array(W * H);
    for (const r of regions) {
      const sx = Math.floor(r.cx), sy = Math.floor(r.cy);
      const stack = [sy * W + sx]; seen[stack[0]] = 1;
      while (stack.length) {
        const i = stack.pop(); const x = i % W, y = (i / W) | 0;
        if (x > 0) this._f(i - 1, seen, stack);
        if (x < W - 1) this._f(i + 1, seen, stack);
        if (y > 0) this._f(i - W, seen, stack);
        if (y < H - 1) this._f(i + W, seen, stack);
      }
    }
    for (let i = 0; i < W * H; i++) {
      if (this.tiles[i] !== T.WATER && !this.isSolidTile(this.tiles[i]) && !seen[i]) this.tiles[i] = T.TREE;
    }

    // 4. Listes de cases libres par région + somme de contrôle
    this.free = regions.map(() => []);
    let ck = 0;
    for (let i = 0; i < W * H; i++) {
      const t = this.tiles[i];
      ck = (ck + t * ((i % 97) + 1)) % 2147483647;
      if (t !== T.WATER && !this.isSolidTile(t) && this.region[i] >= 0) this.free[this.region[i]].push(i);
    }
    this.checksum = ck;
  }

  _f(i, seen, stack) {
    if (seen[i]) return;
    const t = this.tiles[i];
    if (t === T.WATER || this.isSolidTile(t)) return;
    seen[i] = 1; stack.push(i);
  }

  isSolidTile(t) { return t === T.WATER || t === T.TREE || t === T.ROCK; }

  tileAt(tx, ty) {
    if (tx < 0 || ty < 0 || tx >= this.W || ty >= this.H) return T.WATER;
    return this.tiles[ty * this.W + tx];
  }

  /** Collision boîte (x±r, y±r) en pixels. */
  blocked(x, y, r) {
    const S = CFG.TILE;
    const x0 = Math.floor((x - r) / S), x1 = Math.floor((x + r) / S);
    const y0 = Math.floor((y - r) / S), y1 = Math.floor((y + r) / S);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (this.isSolidTile(this.tileAt(tx, ty))) return true;
    }
    return false;
  }

  isBush(x, y) { return this.tileAt(Math.floor(x / CFG.TILE), Math.floor(y / CFG.TILE)) === T.BUSH; }

  /** Centre en pixels d'une case de la liste free[region]. */
  tileCenter(i) { return [(i % this.W) * CFG.TILE + CFG.TILE / 2, ((i / this.W) | 0) * CFG.TILE + CFG.TILE / 2]; }

  /** Déplacement avec glissement le long des obstacles. */
  move(x, y, dx, dy, r) {
    let nx = x + dx, ny = y;
    if (this.blocked(nx, ny, r)) nx = x;
    ny = y + dy;
    if (this.blocked(nx, ny, r)) ny = y;
    return [nx, ny];
  }
}
