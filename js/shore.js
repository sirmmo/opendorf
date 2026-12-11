// Where the open sea meets land: the beach (or river mouth) the view lays along a sea tile's side,
// and the measuring that makes sure every join is drawn without a step.
//
// The KayKit tiles are slabs: a top surface, and walls down to y -1. Grass sits at 0 with its rim
// bevelled down to -0.05 at the edges; a river runs at -0.10 between banks at -0.05; the sea is
// flat at -0.20. A coast tile's beach leaves a land edge as grass for half its length, then drops
// to sand at -0.10 and slopes to the water at the corner where the sea begins. These meshes join
// cleanly to their own kind (tests/shore.test.mjs measures every pair the rules allow), but the
// open sea next to land or a river would show a step: so a sea tile is drawn here, from what lies
// around it. Along a side that meets land (or a river) its surface starts at the land's own edge,
// height for height, and runs down to the water as a strip of sand (or as the river's water),
// rounding off round the corners; elsewhere it is flat water.
//
// Everything is in a tile's own frame: edge k faces angle 60k from +x towards +z, at distance 1
// from the middle; a point along edge k is t from its middle (t from -HALF to HALF, positive
// towards corner k, which sits between edge k and edge k+1).

import { BASES } from './tiles.js';

export const SEA = -0.2;
export const SAND = -0.1;
export const BOTTOM = -1;
export const HALF = 1 / Math.sqrt(3);

// The beach's cross-section, by distance in from the land: a short bank down to the sand (A), flat
// sand (to C), then a slope into the water (to B), where the open sea starts.
export const BANK = 0.04;
export const FLAT = 0.14;
export const BEACH = 0.34;
const RINGS = [0, BANK, 0.09, FLAT, 0.23, BEACH];
// Below this the beach counts as under water (its colour turns to the sea's).
const WATERLINE = SEA + 0.006;

// Where along an edge the KayKit tiles change slope (measured from every hex model: the tests check
// every edge vertex falls on one), each step split in two a hair apart so a sheer step (grass to
// sand at 0, bank to river at 0.462) stays sheer; with the beach's own breaks near the corners,
// where it rounds off. Symmetric, so a neighbour's stops are ours mirrored.
const EPS = 0.002;
const STEP_AT = [0, 0.462];
const BENDS = [0.154, 0.192, 0.25];
export const STOPS = (() => {
  const half = new Set([HALF, ...BENDS]);
  for (const s of STEP_AT) {
    if (s) half.add(s - EPS).add(s + EPS);
    else half.add(EPS);
  }
  // Past a corner, the beach of the next edge carries on across this one: its breaks cross
  // this edge at r / sin 60 from the corner.
  for (const r of RINGS.slice(1)) half.add(HALF - (2 * r) / Math.sqrt(3));
  const pos = [...half].map((x) => Math.round(x * 1e6) / 1e6).sort((a, b) => a - b);
  return [...pos.map((x) => -x).reverse(), ...pos];
})();

const dir = (k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)];

// The point at t along edge k, `inset` in from it.
export function edgePoint(k, t, inset = 0) {
  const [c, s] = dir(k);
  const d = 1 - inset;
  return [d * c - t * s, d * s + t * c];
}

// Height of the top of a mesh at (x, z): the highest upward-facing triangle there, or null.
// `pos` is a flat array of x, y, z; `index` a list of corners (or null for a plain list).
export function topHeight(pos, index, x, z) {
  const n = index ? index.length : pos.length / 3;
  let best = null;
  for (let i = 0; i < n; i += 3) {
    const a = 3 * (index ? index[i] : i);
    const b = 3 * (index ? index[i + 1] : i + 1);
    const c = 3 * (index ? index[i + 2] : i + 2);
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const bx = pos[b], by = pos[b + 1], bz = pos[b + 2];
    const cx = pos[c], cy = pos[c + 1], cz = pos[c + 2];
    // Upward-facing only (the walls and the underside don't count).
    const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    const len = Math.hypot(
      (by - ay) * (cz - az) - (bz - az) * (cy - ay), ny, (bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
    if (!len || Math.abs(ny) / len < 0.05) continue;
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-12) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const y = l1 * ay + l2 * by + l3 * cy;
    if (best === null || y > best) best = y;
  }
  return best;
}

// A mesh's height along edge k at each of STOPS, a hair inside the tile. Only the triangles
// that reach the edge can hold those points, so the rest are left out first.
export function edgeProfile(pos, index, k, stops = STOPS) {
  const [c, s] = dir(k);
  const n = index ? index.length : pos.length / 3;
  const near = [];
  for (let i = 0; i < n; i += 3) {
    let reach = -Infinity;
    for (let j = i; j < i + 3; j++) {
      const v = 3 * (index ? index[j] : j);
      reach = Math.max(reach, pos[v] * c + pos[v + 2] * s);
    }
    if (reach > 1 - 1e-3) for (let j = i; j < i + 3; j++) near.push(index ? index[j] : j);
  }
  return stops.map((t) => {
    const [x, z] = edgePoint(k, t * (1 - 1e-4), 1e-4);
    return topHeight(pos, near, x, z);
  });
}

// A neighbour's profile as this tile sees it along the shared edge: the same points, from the
// other end.
export const mirrored = (h) => [...h].reverse();

function along(h, t) {
  if (t <= STOPS[0]) return h[0];
  for (let i = 1; i < STOPS.length; i++) {
    if (t <= STOPS[i]) {
      const f = (t - STOPS[i - 1]) / (STOPS[i] - STOPS[i - 1]);
      return h[i - 1] + (h[i] - h[i - 1]) * f;
    }
  }
  return h[h.length - 1];
}

// How high the beach laid against edge k stands at (x, z), and whether it is water (a river's
// mouth) rather than sand there. `side` = { h: heights at STOPS, river: true for a river's edge }.
function beachAt(side, k, x, z) {
  const [c, s] = dir(k);
  const t = -x * s + z * c;
  const tc = Math.max(-HALF, Math.min(HALF, t));
  // Distance in from the edge's line: past the edge's ends the beach carries straight on (as
  // the beach of the sea tile across the next edge does too, so the two meet in a mitre).
  const d = Math.max(0, 1 - (x * c + z * s));
  const h0 = Math.max(SEA, along(side.h, tc));
  const m = Math.min(h0, SAND);
  let y;
  if (d <= 0) y = h0;
  else if (d < BANK) y = h0 + (m - h0) * (d / BANK);
  else if (d < FLAT) y = m;
  else if (d < BEACH) y = m + (SEA - m) * ((d - FLAT) / (BEACH - FLAT));
  else y = SEA;
  return { y, wet: side.river && h0 < -0.075 };
}

// The sea's surface at (x, z) for the given sides (one per edge: null, or a side as above).
export function seaHeight(sides, x, z) {
  let y = SEA;
  let wet = true;
  sides.forEach((side, k) => {
    if (!side) return;
    const b = beachAt(side, k, x, z);
    if (b.y > y + 1e-9) {
      y = b.y;
      wet = b.wet;
    }
  });
  return { y, wet: wet || y <= SEA + 0.002 };
}

// How light a river mouth's water is at (x, z), 0 to 1: a KayKit river is pale along its banks
// and sea blue down the middle, and the mouth carries that on, fading to the sea's blue.
export function riverShade(sides, x, z) {
  let shade = 0;
  sides.forEach((side, k) => {
    if (!side || !side.river) return;
    const [c, s] = dir(k);
    const t = Math.abs(-x * s + z * c);
    const d = Math.max(0, 1 - (x * c + z * s));
    const across = Math.min(1, Math.max(0, (t - 0.154) / (0.462 - 0.154)));
    shade = Math.max(shade, across * Math.max(0, 1 - d / BEACH));
  });
  return shade;
}

// What the sea tile shows at (x, z): 'sea', 'sand' or 'river' (a river's water running down
// into the sea).
function cover(sides, x, z) {
  const c = seaHeight(sides, x, z);
  if (c.y <= SEA + 0.002) return 'sea';
  return c.wet ? 'river' : 'sand';
}

// The sea tile's geometry, as plain triangle lists (no index, so each triangle takes one colour):
// `top`, each { p: [[x, y, z] x3], cover }, facing up; and `walls`, each { k, p: [4 corners],
// cover }, facing out, down to BOTTOM along every edge (the view hides those that stand against
// a neighbour). A side with nothing to lay is flat water.
export function seaGeometry(sides) {
  const top = [];
  const at = (x, z) => [x, seaHeight(sides, x, z).y, z];
  const put = (pts, wet) => {
    // Face up: (q - p) x (r - p) must point to +y.
    const [p, q, r] = pts;
    const ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
    if (Math.abs(ny) < 1e-12) return;
    let c = 'sea';
    if (!wet) {
      c = cover(sides, (p[0] + q[0] + r[0]) / 3, (p[2] + q[2] + r[2]) / 3);
      if (c === 'sea') c = 'sand';
    }
    top.push({ p: ny > 0 ? [p, q, r] : [p, r, q], cover: c });
  };
  // A triangle the waterline crosses is cut along it (where the surface, taken as flat across
  // the triangle, comes down to the water), so the shore runs smooth rather than in steps.
  const tri = (p, q, r) => {
    const pts = [p, q, r];
    const above = pts.map((v) => v[1] > WATERLINE);
    const n = above.filter(Boolean).length;
    if (n === 0 || n === 3) return put(pts, n === 0);
    const cut = (a, b) => {
      const f = (WATERLINE - a[1]) / (b[1] - a[1]);
      return [a[0] + (b[0] - a[0]) * f, WATERLINE, a[2] + (b[2] - a[2]) * f];
    };
    // The odd one out, and the other two in order round the triangle.
    const i = above.findIndex((x) => x === (n === 1));
    const a = pts[i];
    const b = pts[(i + 1) % 3];
    const c = pts[(i + 2) % 3];
    const ab = cut(a, b);
    const ac = cut(a, c);
    put([a, ab, ac], n !== 1);
    put([ab, b, c], n === 1);
    put([ab, c, ac], n === 1);
  };
  const O = [0, SEA, 0];
  for (let k = 0; k < 6; k++) {
    // Sector k (the triangle from the middle to edge k) in two halves, from the middle of the
    // edge to each of its corners. A half is laid in strips along the beach that shapes it, so
    // the shore runs straight: its own edge's, or else the next edge's past the corner (the beach
    // carrying on in a mitre), or else it is flat water.
    for (const sgn of [-1, 1]) {
      const next = sgn > 0 ? (k + 1) % 6 : (k + 5) % 6;
      if (sides[k]) {
        // Rings in from the edge, through the points along it (so the halves and the sectors
        // share their seams), then flat water in the middle.
        const ts = [0, ...STOPS.filter((t) => t * sgn > 0)].sort((a, b) => a - b);
        const rows = RINGS.map((d) => ts.map((t) => at(...edgePoint(k, t * (1 - d), d))));
        for (let i = 0; i + 1 < rows.length; i++) {
          for (let j = 0; j + 1 < ts.length; j++) {
            const [a, b, c, d] = [rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]];
            tri(a, d, b);
            tri(b, d, c);
          }
        }
        const inner = rows[rows.length - 1];
        for (let j = 0; j + 1 < ts.length; j++) tri(O, inner[j], inner[j + 1]);
        continue;
      }
      const C = edgePoint(k, sgn * HALF);
      const M = edgePoint(k, 0);
      if (!sides[next]) {
        tri(O, [M[0], SEA, M[1]], [C[0], SEA, C[1]]);
        continue;
      }
      // The next edge's beach, past its end at corner C: strips parallel to that edge, d in
      // from it, which crosses C-M (this edge, half as far in) and C-O (the middle, 1 in).
      const onEdge = (d) => at(C[0] + (M[0] - C[0]) * 2 * d, C[1] + (M[1] - C[1]) * 2 * d);
      const onSpoke = (d) => at(C[0] * (1 - d), C[1] * (1 - d));
      let prev = null;
      for (const d of RINGS) {
        const row = [onEdge(d), onSpoke(d)];
        if (!prev) tri(row[0], row[1], at(C[0], C[1]));
        else {
          tri(prev[0], row[0], row[1]);
          tri(prev[0], row[1], prev[1]);
        }
        prev = row;
      }
      tri(prev[0], prev[1], O);
      tri(prev[0], O, [M[0], SEA, M[1]]);
    }
  }
  const out = [];
  for (let k = 0; k < 6; k++) {
    const rim = STOPS.map((t) => at(...edgePoint(k, t)));
    for (let j = 0; j + 1 < STOPS.length; j++) {
      const p = rim[j];
      const q = rim[j + 1];
      const [mx, mz] = edgePoint(k, (STOPS[j] + STOPS[j + 1]) / 2, 1e-3);
      let quad = [p, [p[0], BOTTOM, p[2]], [q[0], BOTTOM, q[2]], q];
      // Face out: (b - a) x (c - a) along the edge's own direction.
      const [a, b, c] = quad;
      const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
      const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
      const [ex, ez] = dir(k);
      if (nx * ex + nz * ez < 0) quad = quad.reverse();
      out.push({ k, p: quad, cover: cover(sides, mx, mz) });
    }
  }
  return { top, walls: out };
}

// The sides a sea tile lays a beach along, in its own frame: for each of its edges, the land or
// river across it ({ h, river, key: which mesh edge it is }), or null (more sea, a coast's water side, or nothing).
// `across(j)` is the tile across world edge j, or null; `profile(base, k)` a base's heights along
// its own edge k at STOPS (measured from its mesh).
export function seaSides(tile, across, profile) {
  const sides = [];
  for (let j = 0; j < 6; j++) {
    const w = (j + tile.rot) % 6;
    const o = across(w);
    const back = (w + 3) % 6;
    const k = o && (((back - o.rot) % 6) + 6) % 6;
    const e = o && BASES[o.base].edges[k];
    sides.push(e === 'L' || e === 'W' ? { h: mirrored(profile(o.base, k)), river: e === 'W', key: `${BASES[o.base].model}:${k}` } : null);
  }
  return sides;
}
