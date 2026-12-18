// The 3D board: loads the KayKit models, keeps one group per placed tile in step with the
// game state, draws the ghost tile and the spots where it fits, and turns screen points into
// hex cells.

import * as THREE from 'three';
import { GLTFLoader } from '../vendor/jsm/loaders/GLTFLoader.js';
import { BANNERS, BASES, BUILDINGS, PEAK, REGROW, RUIN_LAYOUT_COUNT, ruinLayout } from './tiles.js';
import { edgeAt, featureAt, fits, groups, hasFeature, key, neighbours, tileAt } from './rules.js';
import { BOTTOM, SEA, edgeProfile, riverShade, seaGeometry, seaHeight, seaSides } from './shore.js';

const SQ3 = Math.sqrt(3);
const TAU = Math.PI * 2;
const STEP = Math.PI / 3;
// Fields: the KayKit field stops short of the tile edge with a ragged rim. A flat bed in the
// same straw colour sits under it and runs to the edge wherever the neighbour is a field too,
// so neighbouring fields read as one; elsewhere it tucks in under the model's own rim.
const BED_HEIGHT = 0.2;
const BED_INSET = 0.1;
const BED_BANK = 0.16; // how wide the bank is where a mixed tile's fields meet its village
const bedGeos = new Map();
// `split`: on a mixed tile, the bed covers only the fields' part: from the middle out to the
// corners of its sides (the village keeps sides 0 to split-1).
function fieldBed(mask, split = 0) {
  const key = mask + '/' + split;
  if (bedGeos.has(key)) return bedGeos.get(key);
  const inset = (k) => (mask & (1 << k) ? 0 : BED_INSET);
  const corner = (c) => {
    const a = c * STEP;
    const b = (c + 1) * STEP;
    const r1 = 1 - inset(c);
    const r2 = 1 - inset((c + 1) % 6);
    const det = Math.sin(b - a);
    return [(r1 * Math.sin(b) - r2 * Math.sin(a)) / det, (r2 * Math.cos(a) - r1 * Math.cos(b)) / det];
  };
  const pts = [0, 1, 2, 3, 4, 5].map(corner);
  const top = [];
  const side = [];
  // Side c runs from corner c-1 to corner c. A mixed tile's bed lies only on its fields' sides,
  // and slopes down to the grass in a low bank where it meets the village (each triangle cut
  // finely enough for the bank to curve).
  const K = split ? 8 : 1;
  const height = (x, z) => {
    if (!split) return BED_HEIGHT;
    const { d0, d1 } = splitRays(split);
    const d = Math.max(-(d0[0] * z - d0[1] * x), -(x * d1[1] - z * d1[0]));
    const k = Math.min(1, Math.max(0, d / BED_BANK));
    return 0.01 + (BED_HEIGHT - 0.01) * k * k * (3 - 2 * k);
  };
  const at = (x, z) => [x, height(x, z), z];
  for (let c = 0; c < 6; c++) {
    if (c < split) continue;
    const [x1, z1] = pts[(c + 5) % 6];
    const [x2, z2] = pts[c];
    // The triangle (middle, corner c, corner c-1), cut into K*K smaller ones.
    const P = (i, j) => at((x2 * (i - j) + x1 * j) / K, (z2 * (i - j) + z1 * j) / K);
    for (let i = 0; i < K; i++) {
      for (let j = 0; j <= i; j++) {
        top.push(...P(i, j), ...P(i + 1, j), ...P(i + 1, j + 1));
        if (j < i) top.push(...P(i, j), ...P(i + 1, j + 1), ...P(i, j + 1));
      }
    }
    const h1 = height(x1, z1);
    const h2 = height(x2, z2);
    side.push(x1, h1, z1, x2, h2, z2, x2, 0.01, z2, x1, h1, z1, x2, 0.01, z2, x1, 0.01, z1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([...top, ...side], 3));
  geo.addGroup(0, top.length / 3, 0);
  geo.addGroup(top.length / 3, side.length / 3, 1);
  geo.computeVertexNormals();
  bedGeos.set(mask, geo);
  return geo;
}
const bedMats = [
  new THREE.MeshStandardMaterial({ color: 0xe6b555, roughness: 0.9, side: THREE.DoubleSide }),
  new THREE.MeshStandardMaterial({ color: 0xb9823c, roughness: 0.9, side: THREE.DoubleSide }),
];

// ---------- mixed tiles ----------

// A mixed tile's village lies on its own sides 0 to n-1, the other land on the rest: the hexagon
// is cut along two rays from its centre, to corner 5 (at -30 degrees) and to corner n-1 (at
// 60(n-1)+30). The village's part is a wedge of n sixths, never more than half the tile, so it is
// convex: points p with cross(d0, p) >= 0 and cross(p, d1) >= 0.
const dir = (a) => [Math.cos(a), Math.sin(a)];
// `off`: the angle the model is turned by within the tile (its frame's rays are turned back).
function splitRays(n, off = 0) {
  return { d0: dir(-Math.PI / 6 - off), d1: dir((n - 1) * STEP + Math.PI / 6 - off) };
}
// Is (x, z) inside the village's wedge, at least `m` from its edges (`part` 'village'), or in the
// other land's part, at least `m` from the village's ('other')?
function inPart(x, z, n, part, m = 0, off = 0) {
  const { d0, d1 } = splitRays(n, off);
  const a = d0[0] * z - d0[1] * x;
  const b = x * d1[1] - z * d1[0];
  return part === 'village' ? a >= m && b >= m : a <= -m || b <= -m;
}
// The middle of the village's run (its own angle), and of the other land's, opposite.
const villageMid = (n) => ((n - 1) / 2) * STEP;

// Clipping a model to one part of a mixed tile. Small separate pieces (a tree, a sheaf) are kept
// or dropped whole, by the middle of their footprint; a large piece (the ground of a field) is cut
// exactly along the line, so its edge runs straight beside the village.
function clipConvex(poly, a, b, c) {
  // Keeps the part of polygon `poly` (points [x, y, z, u, v]) where a*x + b*z + c >= 0.
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const fp = a * p[0] + b * p[2] + c;
    const fq = a * q[0] + b * q[2] + c;
    if (fp >= 0) out.push(p);
    if ((fp >= 0) !== (fq >= 0)) {
      const t = fp / (fp - fq);
      out.push(p.map((v, j) => v + (q[j] - v) * t));
    }
  }
  return out;
}
function clipToPart(root, n, part, m, off = 0) {
  const { d0, d1 } = splitRays(n, off);
  // Half-planes as [a, b, c]: a*x + b*z + c >= 0.
  const A = [-d0[1], d0[0], -m]; // cross(d0, p) >= m
  const B = [d1[1], -d1[0], -m]; // cross(p, d1) >= m
  const notA = [d0[1], -d0[0], -m]; // cross(d0, p) <= -m
  const notB = [-d1[1], d1[0], -m];
  const notAm = [-d0[1], d0[0], m]; // cross(d0, p) >= -m (beside notA, without overlap)
  // The village part is A and B; the other part is notA, or (not notA and notB).
  const pieces = part === 'village' ? [[A, B]] : [[notA], [notAm, notB]];
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const pos = g.attributes.position.array;
    const uv = g.attributes.uv?.array;
    const nor = g.attributes.normal?.array;
    const tri = pos.length / 9;
    // Connected pieces, by shared corners.
    const parent = new Int32Array(tri).map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const seen = new Map();
    for (let t = 0; t < tri; t++) {
      for (let j = 0; j < 3; j++) {
        const v = 3 * t + j;
        const k = Math.round(pos[3 * v] * 1e4) + ',' + Math.round(pos[3 * v + 1] * 1e4) + ',' + Math.round(pos[3 * v + 2] * 1e4);
        if (seen.has(k)) parent[find(t)] = find(seen.get(k));
        else seen.set(k, t);
      }
    }
    const box = new Map();
    for (let t = 0; t < tri; t++) {
      const r = find(t);
      if (!box.has(r)) box.set(r, [Infinity, Infinity, -Infinity, -Infinity, Infinity, -Infinity]);
      const bb = box.get(r);
      for (let j = 0; j < 3; j++) {
        const v = 3 * t + j;
        bb[0] = Math.min(bb[0], pos[3 * v]); bb[1] = Math.min(bb[1], pos[3 * v + 2]);
        bb[2] = Math.max(bb[2], pos[3 * v]); bb[3] = Math.max(bb[3], pos[3 * v + 2]);
        bb[4] = Math.min(bb[4], pos[3 * v + 1]); bb[5] = Math.max(bb[5], pos[3 * v + 1]);
      }
    }
    const P = [];
    const U = [];
    const N = [];
    const emit = (poly) => {
      for (let i = 1; i + 1 < poly.length; i++) {
        for (const p of [poly[0], poly[i], poly[i + 1]]) {
          P.push(p[0], p[1], p[2]);
          if (uv) U.push(p[3], p[4]);
          if (nor) N.push(p[5], p[6], p[7]);
        }
      }
    };
    for (let t = 0; t < tri; t++) {
      const bb = box.get(find(t));
      // Ground: wide and low. Anything standing (a tree, a clump of them) is never cut in two.
      const big = (bb[2] - bb[0] > 0.6 || bb[3] - bb[1] > 0.6) && bb[5] - bb[4] < 0.4;
      const poly = [0, 1, 2].map((j) => {
        const v = 3 * t + j;
        return [pos[3 * v], pos[3 * v + 1], pos[3 * v + 2], uv ? uv[2 * v] : 0, uv ? uv[2 * v + 1] : 0,
          nor ? nor[3 * v] : 0, nor ? nor[3 * v + 1] : 1, nor ? nor[3 * v + 2] : 0];
      });
      if (!big) {
        if (inPart((bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2, n, part, m, off)) emit(poly);
        continue;
      }
      for (const planes of pieces) {
        let cut = poly;
        for (const [a, b, c] of planes) if (cut.length >= 3) cut = clipConvex(cut, a, b, c);
        if (cut.length >= 3) emit(cut);
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    if (uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    if (nor) out.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    else out.computeVertexNormals();
    o.geometry = out;
  });
}

// ---------- joins between tiles ----------

// Each KayKit tile is a slab with walls down to y -1. Between two tiles that join cleanly the
// walls stand face to face where no one sees them, but where their tops meet flat (sea against
// sea) the top of one tile's wall shows through the seam as a thin dark line, and taking the
// walls away lets the sky show through any hairline gap instead. So on the sides where a tile
// joins its neighbour as the rules allow, its walls are drawn in the colour of the ground just
// above them and lit as if they faced up: any glimpse of them reads as more of that ground. At
// the edge of the realm, and against a neighbour it does not join (an old realm's cliff), a
// tile keeps its walls as they are.
// A wall drawn so is folded out into a lip: from the rim down and out under the neighbour, so a
// hairline gap between the two surfaces looks onto it rather than onto the sky. Steeper than any
// ground falls away from an edge (the sea's bank is the steepest, 0.05 in 0.04), so it stays
// under the neighbour.
const LIP = { out: 0.03, down: 0.06 };
const onEdge = (x, z, k) => Math.abs(x * Math.cos(k * STEP) + z * Math.sin(k * STEP) - 1) < 1e-3;
const curtainGeos = new Map();
// The texture coordinates of the highest upward-facing triangle at (x, z), or null.
function groundUV(pos, uv, nor, x, z) {
  let best = null;
  for (let i = 0; i < pos.length / 3; i += 3) {
    if (nor[3 * i + 1] < 0.3) continue;
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = pos.slice(3 * i, 3 * i + 9);
    const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(det) < 1e-12) continue;
    const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
    const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
    if (l1 < -1e-6 || l2 < -1e-6 || 1 - l1 - l2 < -1e-6) continue;
    const y = l1 * ay + l2 * by + (1 - l1 - l2) * cy;
    if (!best || y > best.y) best = { y, uv: [uv[2 * i], uv[2 * i + 1]] };
  }
  return best && best.uv;
}

function curtained(geo, mask) {
  if (!mask) return geo;
  const k = geo.uuid + '|' + mask;
  if (!curtainGeos.has(k)) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const pos = g.attributes.position.array;
    const uv = g.attributes.uv.array;
    const nor = g.attributes.normal.array;
    // The top surface's height at each point of its rim (the highest vertex there).
    const ground = new Map();
    const at = (i) => Math.round(pos[3 * i] * 1e3) + ',' + Math.round(pos[3 * i + 2] * 1e3);
    for (let i = 0; i < pos.length / 3; i += 3) {
      if (nor[3 * i + 1] < 0.3) continue;
      for (let j = i; j < i + 3; j++) {
        const was = ground.get(at(j));
        if (!was || pos[3 * j + 1] > was.y) ground.set(at(j), { y: pos[3 * j + 1], u: uv[2 * j], v: uv[2 * j + 1] });
      }
    }
    for (let i = 0; i < pos.length / 3; i += 3) {
      if (Math.abs(nor[3 * i + 1]) > 0.1) continue;
      let e = -1;
      for (let s = 0; s < 6 && e < 0; s++) {
        if ((mask & (1 << s)) && [i, i + 1, i + 2].every((j) => onEdge(pos[3 * j], pos[3 * j + 2], s))) e = s;
      }
      if (e < 0) continue;
      // Its colour: the ground's just inside the rim, above the middle of this piece of wall.
      let mx = 0;
      let mz = 0;
      for (let j = i; j < i + 3; j++) {
        mx += pos[3 * j] / 3;
        mz += pos[3 * j + 2] / 3;
      }
      const col = groundUV(pos, uv, nor, mx * 0.99, mz * 0.99);
      for (let j = i; j < i + 3; j++) {
        const top = ground.get(at(j));
        if (col) {
          uv[2 * j] = col[0];
          uv[2 * j + 1] = col[1];
        }
        if (top) {
          // The foot of the wall tucks under the neighbour instead (see LIP).
          if (pos[3 * j + 1] < top.y - 1e-4) {
            pos[3 * j] += Math.cos(e * STEP) * LIP.out;
            pos[3 * j + 1] = top.y - LIP.down;
            pos[3 * j + 2] += Math.sin(e * STEP) * LIP.out;
          }
        }
        nor[3 * j] = 0;
        nor[3 * j + 1] = 1;
        nor[3 * j + 2] = 0;
      }
    }
    curtainGeos.set(k, g);
  }
  return curtainGeos.get(k);
}

// The open sea is drawn from what lies around it (js/shore.js): a beach along each side that
// meets land, a river mouth where a river runs in, flat water elsewhere. Colours are cells of
// the KayKit palette texture the water and coast tiles use.
const UV = {
  sea: [0.1972, 0.3668], river: [0.1608, 0.3668], sand: [0.5758, 0.5762],
  wall: { sea: [[0.1972, 0.3914], [0.1972, 0.4599]], river: [[0.1972, 0.3914], [0.1972, 0.4599]], sand: [[0.5458, 0.623], [0.5461, 0.7169]] },
};
const RIVER_PALE = 0.273; // v of the pale blue along a KayKit river's banks
const seaGeos = new Map();
function seaMesh(sides, joined, sig) {
  const k = sig + '|' + joined;
  if (!seaGeos.has(k)) {
    const { top, walls } = seaGeometry(sides);
    const pos = [];
    const uv = [];
    for (const t of top) {
      for (const p of t.p) {
        pos.push(...p);
        // A river mouth's water: pale by the banks as the river is, then the sea's blue.
        if (t.cover === 'river') uv.push(UV.river[0], UV.river[1] + (RIVER_PALE - UV.river[1]) * riverShade(sides, p[0], p[2]));
        else uv.push(...UV[t.cover]);
      }
    }
    const curtains = [];
    for (const w of walls) {
      const [a, b, c, d] = w.p;
      const hidden = !!(joined & (1 << w.k));
      const [hi, lo] = hidden ? [UV[w.cover], UV[w.cover]] : UV.wall[w.cover];
      // A hidden wall folds out into a lip under the neighbour, from each rim point.
      const ex = Math.cos(w.k * STEP);
      const ez = Math.sin(w.k * STEP);
      const rimY = (p) => (p === b ? a[1] : p === c ? d[1] : p[1]);
      for (const p of [a, b, c, a, c, d]) {
        const foot = p[1] <= BOTTOM + 1e-6;
        if (hidden) curtains.push(pos.length / 3);
        if (hidden && foot) pos.push(p[0] + ex * LIP.out, rimY(p) - LIP.down, p[2] + ez * LIP.out);
        else pos.push(...p);
        uv.push(...(foot ? lo : hi));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    const nor = g.attributes.normal;
    for (const i of curtains) nor.setXYZ(i, 0, 1, 0);
    seaGeos.set(k, g);
  }
  return seaGeos.get(k);
}

export function hexToWorld(q, r) {
  return new THREE.Vector3(2 * q + r, 0, SQ3 * r);
}

export function worldToHex(x, z) {
  const rf = z / SQ3;
  const qf = (x - rf) / 2;
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  return { q, r };
}

// Facing edge k (angle 60k from +x towards +z) for a model whose front is +z.
const faceEdge = (k) => Math.PI / 2 - k * STEP;

function prng(seed) {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

const MODELS = [
  ...new Set([
    ...Object.values(BASES).map((b) => b.model),
    ...Object.values(BUILDINGS).map((b) => b.model).filter(Boolean),
    'building_grain', 'building_stage_A', 'building_stage_B', 'building_stage_C', 'building_scaffolding',
    'building_home_A_blue', 'building_home_B_blue',
    'trees_A_small', 'trees_A_medium', 'trees_A_large', 'trees_B_small', 'trees_B_medium', 'trees_B_large',
    'mountain_A_grass', 'mountain_B_grass', 'mountain_C_grass', 'mountain_A_grass_trees', 'mountain_C_grass_trees',
    'hill_single_A', 'hill_single_B', 'hill_single_C', 'rock_single_A', 'rock_single_C', 'rock_single_E',
    'tree_single_A', 'tree_single_B',
    'cloud_big', 'cloud_small', 'barrel', 'crate_A_big', 'crate_B_small', 'sack',
    'flag_blue', 'wheelbarrow', 'tent',
    'Gold_Bars_Stack_Large',
    'hills_A', 'hills_B', 'hills_C', 'hills_A_trees', 'hills_B_trees', 'hills_C_trees',
    'building_bridge_A', 'building_bridge_B', 'resource_stone', 'rock_single_B', 'rock_single_D', 'bucket_water',
    // Town walls, pastures, high peaks and clearings.
    'wall_straight', 'wall_straight_gate', 'building_tower_base_blue', 'fence_wood_straight', 'fence_wood_straight_gate',
    'mountain_A', 'mountain_B', 'mountain_C', 'trees_A_cut', 'trees_B_cut', 'tree_single_A_cut', 'tree_single_B_cut',
    'resource_lumber', 'pallet', 'crate_long_A',
  ]),
];

// Kenney's Hexagon Kit and Pirate Kit (CC0; GLB with each kit's Textures/colormap.png, so each keeps
// its own folder): the flock of a pasture, an island and a reef, and the boats, the dock and the
// wreck. Their colours are moved onto KayKit's palette when they load (see kenneyPalette), and
// the Hexagon Kit's pieces, which are whole tiles, lose their ground (`clip`).
const HEXKIT = { 'building-sheep': { ground: 0.2, rim: 0.4 }, 'water-island': { ground: 0.1 }, 'water-rocks': { ground: 0.1 } };
const PIRATE = ['boat-row-small', 'ship-small', 'ship-wreck', 'structure-platform-dock-small', 'crate', 'barrel'];
MODELS.push(...Object.keys(HEXKIT).map((n) => 'hexkit/' + n), ...PIRATE.map((n) => 'pirate/' + n));

// What piles up beside a building, from the KayKit Resource Bits pack: a small, medium or large
// stack as the land that feeds it (or the village it serves) grows. `from` is the group that sets
// the size: for a workshop the biggest group of its land next to it, for a town building its
// village. `at` are the group sizes where the pile turns medium and large.
const PILES = {
  lumbermill: { from: 'forest', at: [6, 12], m: ['Wood_Planks_Stack_Small', 'Wood_Planks_Stack_Medium', 'Wood_Planks_Stack_Large'] },
  mine: { from: 'mountain', at: [2, 4], m: ['Stone_Chunks_Small', 'Stone_Bricks_Stack_Medium', 'Stone_Bricks_Stack_Large'] },
  blacksmith: { from: 'village', at: [8, 12], m: ['Iron_Bars_Stack_Small', 'Iron_Bars_Stack_Medium', 'Iron_Bars_Stack_Large'] },
  market: { from: 'village', at: [9, 12], m: ['Textiles_Stack_Small', 'Textiles_Stack_Large', 'Textiles_Stack_Large_Colored'] },
};
const PILE_SCALE = 0.24; // Resource Bits stacks are about 1.6 across; a house is about 0.8.
for (const p of Object.values(PILES)) MODELS.push(...p.m);

// ---------- Kenney kits ----------

// Marsh plants, camps and caves from Kenney's Nature Kit (GLB, one unit to a tile edge, so about
// KayKit's own scale), and the churchyard from Kenney's Graveyard Kit (GLB with the kit's own
// Textures/colormap.png, so each kit keeps its own folder).
const NATURE = [
  'lily_large', 'lily_small', 'mushroom_redGroup', 'mushroom_tanGroup', 'plant_bush', 'plant_bushSmall',
  'grass_large', 'tent_detailedOpen', 'tent_smallClosed', 'campfire_logs', 'cliff_cave_rock', 'cliff_cave_stone',
];
const GRAVEYARD = ['fence', 'gravestone-cross', 'gravestone-round', 'gravestone-bevel', 'lantern-candle'];
MODELS.push(...NATURE.map((n) => 'nature/' + n), ...GRAVEYARD.map((n) => 'graveyard/' + n));

// The Nature Kit colours its models by named materials in a bright palette of its own. Give
// them KayKit's colours instead (taken from hexagons_medieval.png): its tree greens, a reed green
// a little darker than the grass, its wood, stone and reds.
const NATURE_COLOURS = {
  leafsGreen: 0x14a566, leafsDark: 0x0b7d5c, grass: 0x6f9a35, wood: 0xa0603f, woodDark: 0x74402e,
  stone: 0xa3adb1, dirt: 0x7a736a, colorRed: 0xd65050, colorRedDark: 0xa83c3c, colorTan: 0xe2b27f, _defaultMat: 0xf1e9d8,
};
function restyleNature(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const fix = (m) => {
      const out = m.clone();
      const c = NATURE_COLOURS[m.name];
      if (c !== undefined) out.color = new THREE.Color(c);
      out.roughness = 0.9;
      out.metalness = 0;
      return out;
    };
    o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
  });
}

// The Hexagon Kit's pieces are whole tiles: keep what stands on them (the flock, the island, the
// rocks) and drop the ground (every triangle at or under its top) and, for the flock, its own fence
// round the rim (OpenDorf draws fences where a pasture meets other land).
function clipGround(root, { ground, rim = Infinity }) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    const pos = g.attributes.position.array;
    const keep = [];
    for (let i = 0; i < pos.length / 3; i += 3) {
      const ys = [pos[3 * i + 1], pos[3 * i + 4], pos[3 * i + 7]];
      const cx = (pos[3 * i] + pos[3 * i + 3] + pos[3 * i + 6]) / 3;
      const cz = (pos[3 * i + 2] + pos[3 * i + 5] + pos[3 * i + 8]) / 3;
      if (Math.max(...ys) <= ground + 1e-3 || Math.hypot(cx, cz) > rim) continue;
      keep.push(i, i + 1, i + 2);
    }
    const out = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(g.attributes)) {
      const n = a.itemSize;
      const arr = new Float32Array(keep.length * n);
      keep.forEach((v, j) => { for (let c = 0; c < n; c++) arr[j * n + c] = a.array[v * n + c]; });
      out.setAttribute(k, new THREE.BufferAttribute(arr, n));
    }
    o.geometry = out;
  });
}

// Kenney's colours are brighter than KayKit's: orange and peach wood, teal grass, lilac stone. The
// two kits share one palette of swatches, so each kit's colour map is redrawn with those swatches
// moved onto the colours KayKit's own models use (sampled from its barrels, crates, fences and
// logs, its grass and its stone); the rest (black, white, the sea's blues) stay as they are.
const KENNEY_SWATCHES = [
  [[255, 126, 68], [161, 96, 72]], // orange wood -> KayKit's wood
  [[176, 96, 65], [136, 72, 54]], // dark wood -> its dark wood
  [[242, 191, 153], [224, 185, 137]], // peach (planks, sand) -> its sand
  [[255, 192, 68], [222, 170, 90]], // yellow -> straw
  [[82, 211, 179], [148, 189, 86]], // teal grass -> its grass
  [[97, 203, 139], [140, 178, 80]], // green -> its grass, a shade darker
  [[168, 120, 232], [135, 145, 151]], // lilac stone -> its stone
  [[134, 139, 161], [116, 125, 130]], // blue-grey stone -> its darker stone
  [[243, 120, 240], [190, 124, 89]], // pink (cloth, trim) -> light wood
  [[207, 83, 79], [180, 72, 58]], // red -> a duller red
  [[222, 67, 62], [180, 72, 58]],
];
function kenneyPalette(templates) {
  if (typeof document === 'undefined') return;
  const swap = (r, g, b) => {
    for (const [from, to] of KENNEY_SWATCHES) {
      if (Math.abs(r - from[0]) + Math.abs(g - from[1]) + Math.abs(b - from[2]) <= 24) return to;
    }
    return null;
  };
  for (const kit of ['hexkit/', 'pirate/']) {
    let made = null;
    for (const [name, root] of Object.entries(templates)) {
      if (!name.startsWith(kit)) continue;
      root.traverse((o) => {
        if (!o.isMesh) return;
        const fix = (m) => {
          if (!m.map?.image) return m;
          if (!made) {
            const c = document.createElement('canvas');
            c.width = m.map.image.width;
            c.height = m.map.image.height;
            const x = c.getContext('2d');
            x.drawImage(m.map.image, 0, 0);
            const d = x.getImageData(0, 0, c.width, c.height);
            for (let i = 0; i < d.data.length; i += 4) {
              const to = swap(d.data[i], d.data[i + 1], d.data[i + 2]);
              if (to) [d.data[i], d.data[i + 1], d.data[i + 2]] = to;
            }
            x.putImageData(d, 0, 0);
            made = new THREE.CanvasTexture(c);
            made.flipY = m.map.flipY;
            made.colorSpace = m.map.colorSpace;
            made.magFilter = THREE.NearestFilter;
          }
          const out = m.clone();
          out.map = made;
          out.roughness = 0.9;
          out.metalness = 0;
          return out;
        };
        o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
      });
    }
  }
}

// Snow on a mountain: the faces near the top that look up take the palette's off-white.
const SNOW_UV = [0.13, 0.04];
function snowy(template) {
  const root = template.clone(true);
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.computeBoundingBox();
    const top = g.boundingBox.max.y;
    const pos = g.attributes.position.array;
    const nor = g.attributes.normal.array;
    const uv = g.attributes.uv.array;
    for (let i = 0; i < pos.length / 3; i += 3) {
      const high = Math.min(pos[3 * i + 1], pos[3 * i + 4], pos[3 * i + 7]) > top * 0.62;
      const up = nor[3 * i + 1] + nor[3 * i + 4] + nor[3 * i + 7] > 1.2;
      if (!high || !up) continue;
      for (let j = i; j < i + 3; j++) {
        uv[2 * j] = SNOW_UV[0];
        uv[2 * j + 1] = SNOW_UV[1];
      }
    }
    o.geometry = g;
  });
  return root;
}

// ---------- ruins ----------

// Pieces of the Quaternius Ultimate Modular Ruins Pack (GLB, in metres). KayKit props are about
// 0.2 to the metre (a barrel is 0.21 tall), so the ruins are scaled the same way: a 3.5 m arch
// stands 0.7 tall, a little lower than a house.
const RUIN = 0.2;
const RUIN_PIECES = [
  'Arch_Round', 'Wall_ArchRound', 'Wall_ArchRound_Overgrown_Broken', 'Wall_Broken', 'Wall_Double_Broken', 'Wall',
  'Window_Open', 'Column_Round', 'Column_Round_Short', 'Statue_Fox', 'Statue_Stag',
  'Floor_Squares', 'Floor_Diamond', 'Stairs', 'Bookcase_Full', 'Doors_RoundArch',
  'Pot1', 'Pot1_Broken', 'Pot2_Broken', 'Pot3_Broken', 'Bricks', 'Skull', 'Candles_1', 'Cart', 'Torch',
];
MODELS.push(...RUIN_PIECES.map((n) => 'ruins/' + n));

// The pack's stone is a dark olive grey; KayKit's is light and slightly warm. Recolour the stone
// materials (by name) so the ruins sit in the same palette, and lift the wood a little.
const RUIN_COLOURS = { Main: 0xa8a28f, Highlights: 0xccc5af, Black: 0x655f51, Stone: 0xb7b09c };
function restyleRuin(root) {
  root.traverse((o) => {
    if (!o.isMesh) return;
    const fix = (m) => {
      const c = RUIN_COLOURS[m.name];
      const out = m.clone();
      if (c) out.color = new THREE.Color(c);
      else if (/wood/i.test(m.name)) out.color = m.color.clone().multiplyScalar(1.6);
      return out;
    };
    o.material = Array.isArray(o.material) ? o.material.map(fix) : fix(o.material);
  });
}

// Shapes the ruins pack does not have: a gable roof in KayKit blue with stone gable ends, a
// dome, a stone block, and a patch of dug earth. Each is centred on x/z with its base at y 0.
const MAT = {
  stone: new THREE.MeshStandardMaterial({ color: RUIN_COLOURS.Highlights, roughness: 0.9, flatShading: true }),
  roof: new THREE.MeshStandardMaterial({ color: 0x2a8bd2, roughness: 0.8, flatShading: true }),
  earth: new THREE.MeshStandardMaterial({ color: 0x8a6a45, roughness: 1, flatShading: true }),
  // Marsh water: KayKit's river blue, dulled towards the green of standing water, on a rim of mud.
  pool: new THREE.MeshStandardMaterial({ color: 0x3f9bb0, roughness: 0.35, flatShading: true }),
  mud: new THREE.MeshStandardMaterial({ color: 0x8a7d45, roughness: 1, flatShading: true }),
  bog: new THREE.MeshStandardMaterial({ color: 0x9ba83a, roughness: 1, flatShading: true }),
  wood: new THREE.MeshStandardMaterial({ color: 0x9a5a3e, roughness: 0.9, flatShading: true }),
  darkWood: new THREE.MeshStandardMaterial({ color: 0x6a3a2a, roughness: 0.9, flatShading: true }),
  witchRoof: new THREE.MeshStandardMaterial({ color: 0x6b4f8f, roughness: 0.85, flatShading: true }),
  iron: new THREE.MeshStandardMaterial({ color: 0x33363d, roughness: 0.6, flatShading: true }),
  brew: new THREE.MeshStandardMaterial({ color: 0x8fdc5a, emissive: 0x3f8a1e, roughness: 0.4, flatShading: true }),
  glow: new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0xc98a1e, roughness: 0.6, flatShading: true }),
  fire: new THREE.MeshStandardMaterial({ color: 0xffa13a, emissive: 0xe0601a, roughness: 0.6, flatShading: true }),
  // The dark inside of a cave mouth.
  dark: new THREE.MeshBasicMaterial({ color: 0x15171c }),
  cut: new THREE.MeshStandardMaterial({ color: 0xbcc3c5, roughness: 0.95, flatShading: true }),
};
function gableRoof(w, d, h) {
  const g = new THREE.Group();
  const slope = Math.hypot(d / 2, h);
  const tilt = Math.atan2(h, d / 2);
  for (const side of [-1, 1]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w + 0.08, 0.04, slope + 0.05), MAT.roof);
    m.position.set(0, h / 2, (side * d) / 4);
    m.rotation.x = side * tilt;
    g.add(m);
  }
  const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, h)]);
  const ends = new THREE.ExtrudeGeometry(tri, { depth: w, bevelEnabled: false }).translate(0, 0, -w / 2).rotateY(Math.PI / 2);
  g.add(new THREE.Mesh(ends, MAT.stone));
  return g;
}
function dome(r, drum) {
  const g = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.04, drum, 16), MAT.stone);
  base.position.y = drum / 2;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 8, 0, TAU, 0, Math.PI / 2), MAT.roof);
  cap.position.y = drum;
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.03, r * 0.5, 6), MAT.stone);
  tip.position.y = drum + r + r * 0.2;
  g.add(base, cap, tip);
  return g;
}
const box = (w, h, d, mat) => {
  const g = new THREE.Group();
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.y = h / 2;
  g.add(m);
  return g;
};
// A puddle of marsh water on a rim of mud, w by d, just above the grass.
function pool(w, d) {
  const g = new THREE.Group();
  const mud = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.02, 9), MAT.mud);
  mud.scale.set(w / 2 + 0.05, 1, d / 2 + 0.05);
  mud.position.y = 0.01;
  const water = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.02, 9), MAT.pool);
  water.scale.set(w / 2, 1, d / 2);
  water.position.y = 0.016;
  water.receiveShadow = true;
  g.add(mud, water);
  return g;
}
// Wet ground: a darker, greener hexagon just inside the tile, under the pools.
function bog() {
  // Six segments put the corners at +-z, as on the tiles: flats 0.95 out, a rim of grass beyond.
  const m = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.008, 6), MAT.bog);
  m.position.y = 0.004;
  m.receiveShadow = true;
  const g = new THREE.Group();
  g.add(m);
  return g;
}
// The witch's hut: a round wooden hut on stilts under a tall, leaning purple roof, with a
// lit window and a door facing +z.
function witchHut() {
  const g = new THREE.Group();
  for (const [x, z] of [[-0.17, -0.17], [0.17, -0.17], [-0.17, 0.17], [0.17, 0.17]]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.16, 6), MAT.darkWood);
    post.position.set(x, 0.08, z);
    g.add(post);
  }
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.035, 8), MAT.wood);
  deck.position.y = 0.17;
  const walls = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 0.27, 8), MAT.wood);
  walls.position.y = 0.32;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.44, 8), MAT.witchRoof);
  roof.position.set(0.02, 0.67, -0.01);
  roof.rotation.set(-0.1, 0, 0.14);
  const door = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.15, 0.03), MAT.darkWood);
  door.position.set(0, 0.265, 0.19);
  const win = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.03), MAT.glow);
  win.position.set(0.12, 0.36, 0.15);
  win.rotation.y = 0.6;
  const step = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.02, 0.14), MAT.wood);
  step.position.set(0, 0.09, 0.33);
  step.rotation.x = 0.5;
  g.add(deck, walls, roof, door, win, step);
  return g;
}
// A cauldron on the boil.
function cauldron() {
  const g = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 6, 0, TAU, Math.PI / 2.6, Math.PI - Math.PI / 2.6), MAT.iron);
  pot.position.y = 0.075;
  const brew = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.01, 10), MAT.brew);
  brew.position.y = 0.105;
  g.add(pot, brew);
  for (const a of [0, 2.1, 4.2]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.05, 0.015), MAT.iron);
    leg.position.set(Math.cos(a) * 0.045, 0.02, Math.sin(a) * 0.045);
    g.add(leg);
  }
  return g;
}
// The quarry's cut: pale stone stepped down in three benches, the back one tallest.
function quarryCut() {
  const g = new THREE.Group();
  [[0.62, 0.34, -0.06], [0.5, 0.22, 0.1], [0.36, 0.1, 0.24]].forEach(([w, h, z], i) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2 - i * 0.02), MAT.cut);
    m.position.set(0, h / 2, z - 0.1);
    g.add(m);
  });
  return g;
}
// The dark inside of a cave, a half-disc standing upright facing +z.
function caveDark(r) {
  const m = new THREE.Mesh(new THREE.CircleGeometry(r, 12, 0, Math.PI), MAT.dark);
  const g = new THREE.Group();
  g.add(m);
  return g;
}
const SHAPES = {
  bog,
  pool_a: () => pool(0.5, 0.34),
  pool_b: () => pool(0.36, 0.28),
  pool_c: () => pool(0.26, 0.2),
  witch_hut: witchHut,
  cauldron,
  quarry_cut: quarryCut,
  cave_dark: () => caveDark(0.2),
  flame: () => {
    const g = new THREE.Group();
    const f = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.13, 6), MAT.fire);
    f.position.y = 0.09;
    g.add(f);
    return g;
  },
  bed: () => box(0.34, 0.05, 0.16, MAT.earth),
  roof_society: () => gableRoof(0.78, 0.74, 0.24),
  roof_academy: () => gableRoof(1.06, 0.78, 0.22),
  dome_academy: () => dome(0.19, 0.16),
  slab_society: () => box(0.86, 0.05, 0.8, MAT.stone),
  slab_academy: () => box(1.12, 0.05, 0.86, MAT.stone),
  plinth_society: () => box(0.84, 0.07, 0.78, MAT.stone),
  plinth_academy: () => box(1.12, 0.07, 0.86, MAT.stone),
  pit: () => box(0.46, 0.012, 0.36, MAT.earth),
};

// A ruin piece at (x, z) in some local frame, turned by ry, at RUIN scale times `k`.
const ruin = (name, x, z, ry = 0, more = {}) => ({ m: 'ruins/' + name, x, z, ry, s: RUIN * (more.k || 1), ...more });
// A column lying on its side: its axis turned from y onto -x, then the whole turned by ry.
const fallen = (name, x, z, ry, radius) => ruin(name, x, z, ry, { rz: Math.PI / 2, y: radius * RUIN });

// The small ruins in the middle of a ruins tile, one of a few layouts (as many as
// RUIN_LAYOUT_COUNT, in the order ruinLayout numbers them).
const RUIN_LAYOUTS = [
  // A broken arch over a stretch of floor, a column stump, a fallen drum, bricks and a pot.
  () => [
    ruin('Floor_Squares', -0.2, -0.1), ruin('Floor_Squares', 0.2, -0.1, Math.PI / 2),
    ruin('Arch_Round', 0, -0.1),
    ruin('Column_Round_Short', 0.44, 0.2),
    fallen('Column_Round_Short', -0.05, 0.3, 0.35, 0.24),
    ruin('Bricks', 0.42, -0.42, 1.1), ruin('Pot1_Broken', -0.46, -0.32, 0.4),
  ],
  // A colonnade: two columns still standing, one stump, one fallen across the floor.
  () => [
    ruin('Floor_Squares', -0.4, -0.12), ruin('Floor_Squares', 0, -0.12, Math.PI / 2), ruin('Floor_Squares', 0.4, -0.12),
    ruin('Column_Round', -0.4, -0.2), ruin('Column_Round_Short', 0, -0.2), ruin('Column_Round', 0.4, -0.2),
    fallen('Column_Round', 0.42, 0.3, -0.12, 0.33),
    ruin('Skull', -0.3, 0.32, 0.6), ruin('Pot2_Broken', -0.5, 0.18), ruin('Bricks', 0.15, -0.5, 2.2),
  ],
  // The corner of a hall: an overgrown broken arched wall, a side wall, a low wall and pots.
  () => [
    ruin('Floor_Diamond', -0.05, 0.12), ruin('Floor_Squares', 0.3, 0.05),
    ruin('Wall_ArchRound_Overgrown_Broken', 0, -0.2),
    ruin('Wall_Broken', 0.44, 0.02, Math.PI / 2),
    ruin('Wall_Double_Broken', -0.34, 0.36, 0.5),
    ruin('Pot1', -0.12, 0.34, 1), ruin('Pot3_Broken', 0.18, 0.38), ruin('Bricks', 0.5, 0.46, 0.4),
  ],
  // A fox on its plinth between a column and a stump, candles still at its feet.
  () => [
    ruin('Floor_Squares', 0, 0.1), ruin('Floor_Squares', -0.4, 0.1), ruin('Floor_Diamond', 0.4, 0.1),
    ruin('Statue_Fox', 0, -0.12, 0, { k: 0.85 }),
    ruin('Column_Round', 0.42, -0.2), ruin('Column_Round_Short', -0.42, -0.18),
    ruin('Candles_1', 0.16, 0.18, 0.3), ruin('Pot1_Broken', -0.4, 0.32, 2), ruin('Bricks', 0.46, 0.36, 0.7),
  ],
];
if (RUIN_LAYOUTS.length !== RUIN_LAYOUT_COUNT) throw new Error('ruin layouts and RUIN_LAYOUT_COUNT differ');

// Turn a list of placements by `a` about the tile centre (positions and facings alike).
function turned(list, a) {
  const c = Math.cos(a);
  const s = Math.sin(a);
  return list.map((d) => ({ ...d, x: d.x * c + d.z * s, z: -d.x * s + d.z * c, ry: (d.ry || 0) + a }));
}

// The buildings the ruins draw, laid out facing +z (turned to face their neighbour later).
const COMPOSED = {
  // The gatehouse of a walled town: a tower on its base (KayKit's two pieces, stacked).
  walls: () => [
    { m: 'building_tower_base_blue', x: 0, z: 0, s: 0.42 },
    { m: 'building_tower_B_blue', x: 0, z: 0, s: 0.42 },
    { m: 'barrel', x: 0.42, z: 0.32 }, { m: 'crate_A_big', x: -0.45, z: 0.3, ry: 0.5 },
  ],
  // A dig site: a pit of turned earth with a mosaic coming to light, a tent, a cart, tools.
  digsite: () => [
    { m: 'pit', x: 0.02, z: 0.22 },
    ruin('Floor_Diamond', -0.05, 0.22, 0.2, { y: 0.012, k: 0.8 }),
    ruin('Column_Round_Short', 0.17, 0.3, 0, { k: 0.8 }),
    ruin('Pot1', -0.16, 0.34, 0.5, { k: 0.8 }),
    { m: 'tent', x: -0.36, z: -0.3, ry: 0.5 },
    ruin('Cart', 0.42, -0.26, -0.5, { k: 0.75 }),
    { m: 'wheelbarrow', x: -0.46, z: 0.25, ry: 2.4 },
    { m: 'crate_A_big', x: 0.02, z: -0.44, ry: 0.3 },
    { m: 'sack', x: 0.15, z: -0.5, ry: 1 },
    ruin('Bricks', 0.44, 0.3, 0.6, { k: 0.7 }),
    ruin('Torch', 0.29, 0.06, 0, { y: 0.054 }),
  ],
  // The Archaeological Society: a small restored hall with an arched door, a portico of four
  // columns and a blue roof, the society's fox before it.
  society: () => {
    const y = 0.07; // top of the plinth
    const out = [
      { m: 'plinth_society', x: 0, z: -0.02 },
      ruin('Wall', 0, -0.34, 0, { y, s: [0.4, 0.27, 0.2] }),
      ruin('Window_Open', -0.38, -0.12, -Math.PI / 2, { y, s: [0.22, 0.27, 0.2] }),
      ruin('Window_Open', 0.38, -0.12, Math.PI / 2, { y, s: [0.22, 0.27, 0.2] }),
      ruin('Wall_ArchRound', 0, 0.1, 0, { y, s: [0.2, 0.135, 0.2] }),
      ruin('Doors_RoundArch', 0, 0.09, 0, { y, k: 0.7 }),
      { m: 'slab_society', x: 0, z: -0.02, y: y + 0.54 },
      { m: 'roof_society', x: 0, z: -0.02, y: y + 0.59, ry: Math.PI / 2 },
      ruin('Statue_Fox', 0.42, 0.5, -0.5, { k: 0.5 }),
      ruin('Pot1', -0.44, 0.46, 0, { k: 0.8 }),
    ];
    for (const x of [-0.33, -0.11, 0.11, 0.33]) out.push(ruin('Column_Round', x, 0.32, 0, { y, s: [0.17, 0.135, 0.17] }));
    return out;
  },
  // A quarry: benches of pale stone cut back into the hills it faces, blocks stacked to go,
  // a barrow and a stone heap.
  // and the quarrymen's hut.
  quarry: () => [
    { m: 'quarry_cut', x: 0.05, z: 0.34, ry: Math.PI },
    { m: 'rock_single_E', x: -0.4, z: 0.5, ry: 0.4, s: 1.2 },
    { m: 'rock_single_D', x: 0.5, z: 0.48, ry: 1.2 },
    { m: 'building_home_B_blue', x: -0.4, z: -0.3, ry: 0.2, s: 0.75 },
    { m: 'Stone_Bricks_Stack_Large', x: 0.4, z: -0.28, ry: -0.3, s: PILE_SCALE },
    { m: 'resource_stone', x: 0.08, z: -0.06, ry: 0.2 },
    { m: 'wheelbarrow', x: 0.1, z: -0.52, ry: 2.6 },
  ],
  // An herb garden: a cottage, beds of herbs and toadstools, a water bucket and a sack.
  herbgarden: () => {
    const out = [
      { m: 'building_home_A_blue', x: -0.34, z: -0.28, ry: 0 },
      { m: 'bucket_water', x: -0.06, z: -0.02, ry: 0 },
      { m: 'sack', x: -0.58, z: 0.08, ry: 0.7 },
    ];
    [[0.28, -0.32], [0.3, -0.04], [0.32, 0.24], [-0.22, 0.3]].forEach(([x, z], i) => {
      out.push({ m: 'bed', x, z, ry: 0 });
      if (i === 3) out.push(nat('mushroom_tanGroup', x, z, 0.4, 0.45, { y: 0.05 }));
      else for (const dx of [-0.09, 0.09]) out.push(nat(i === 1 ? 'grass_large' : 'plant_bushSmall', x + dx, z, dx * 9, 0.42, { y: 0.05 }));
    });
    return out;
  },
  // A wool shed: a house with its door to the pastures, fleeces in bales, a cart and a pen.
  woolshed: () => [
    { m: 'building_home_B_blue', x: -0.3, z: -0.3, ry: 0 },
    { m: 'Textiles_Stack_Small', x: 0.3, z: 0.25, ry: 0.4, s: PILE_SCALE },
    { m: 'sack', x: 0.42, z: -0.2, ry: 0.9 }, { m: 'sack', x: 0.52, z: -0.05, ry: 2.1 },
    { m: 'wheelbarrow', x: -0.5, z: 0.32, ry: 2.2 },
    { m: 'fence_wood_straight', x: 0.75, z: 0.15, ry: 0, s: [0.6, 0.5, 0.35] },
  ],
  // The witch's hut, on the marsh itself, a cauldron and a lantern by the door.
  witchhut: (R) => [
    ...marshBits(R, true),
    { m: 'witch_hut', x: 0, z: -0.12, ry: 0 },
    { m: 'cauldron', x: -0.3, z: 0.34, ry: 0 },
    grave('lantern-candle', 0.2, 0.36, 0.3, 0.5),
    nat('mushroom_redGroup', -0.5, 0.12, 1, 0.45),
  ],
  // A churchyard: a fenced plot of gravestones with a gate towards the church and a lantern by it.
  churchyard: () => {
    const K = 1.2; // the plot, a little over half the tile across
    const f = (x, z, ry, len) => grave('fence', x * K, z * K, ry, 1, { s: [len * K, 0.45, 0.5] });
    const g = (name, x, z, s) => grave(name, x * K, z * K, 0, s);
    return [
      f(-0.24, -0.46, 0, 0.48), f(0.24, -0.46, 0, 0.48),
      f(-0.5, -0.22, Math.PI / 2, 0.48), f(-0.5, 0.22, Math.PI / 2, 0.48),
      f(0.5, -0.22, Math.PI / 2, 0.48), f(0.5, 0.22, Math.PI / 2, 0.48),
      f(-0.35, 0.46, 0, 0.3), f(0.35, 0.46, 0, 0.3),
      g('gravestone-cross', -0.26, -0.22, 0.38), g('gravestone-round', 0, -0.24, 0.4),
      g('gravestone-bevel', 0.26, -0.22, 0.4), g('gravestone-round', -0.24, 0.1, 0.36),
      g('gravestone-cross', 0.25, 0.12, 0.34),
      grave('lantern-candle', 0.2, 0.7, 0, 0.6),
      { m: 'tree_single_B', x: -0.66, z: -0.66, ry: 1, s: 0.75 },
    ];
  },
  // The Academy: a temple of learning on a stepped plinth, six columns before shelves of books,
  // a blue roof crowned by a dome, and the stag of the old realm beside the steps.
  academy: () => {
    const y = 0.07;
    const out = [
      { m: 'plinth_academy', x: 0, z: -0.05 },
      ruin('Stairs', 0, 0.42, 0, { s: [0.15, 0.078, 0.06] }),
      ruin('Wall', -0.27, -0.44, 0, { y, s: [0.27, 0.3, 0.2] }), ruin('Wall', 0.27, -0.44, 0, { y, s: [0.27, 0.3, 0.2] }),
      ruin('Window_Open', -0.52, -0.2, -Math.PI / 2, { y, s: [0.24, 0.3, 0.2] }),
      ruin('Window_Open', 0.52, -0.2, Math.PI / 2, { y, s: [0.24, 0.3, 0.2] }),
      ruin('Bookcase_Full', -0.25, -0.36, 0, { y, k: 0.9 }), ruin('Bookcase_Full', 0.25, -0.36, 0, { y, k: 0.9 }),
      ruin('Candles_1', 0, -0.2, 0, { y, k: 0.6 }),
      { m: 'slab_academy', x: 0, z: -0.05, y: y + 0.6 },
      { m: 'roof_academy', x: 0, z: -0.05, y: y + 0.65 },
      { m: 'dome_academy', x: 0, z: -0.05, y: y + 0.72 },
      ruin('Statue_Stag', -0.48, 0.52, 0.5, { k: 0.5 }),
    ];
    for (const x of [-0.45, -0.27, -0.09, 0.09, 0.27, 0.45]) out.push(ruin('Column_Round', x, 0.26, 0, { y, s: [0.15, 0.15, 0.15] }));
    return out;
  },
};

// ---------- the new lands ----------

const nat = (name, x, z, ry = 0, s = 1, more = {}) => ({ m: 'nature/' + name, x, z, ry, s, ...more });
const grave = (name, x, z, ry = 0, s = 1, more = {}) => ({ m: 'graveyard/' + name, x, z, ry, s, ...more });

// Marsh: pools of standing water with lily pads, reeds at their rims, bushes and toadstools on
// the wet ground between. `R` gives each tile its own; `light` leaves the middle free for a hut.
function marshBits(R, light = false) {
  // The wet ground is a hexagon, so it may only turn by sixths: the hut's marsh brings its own.
  const out = light ? [] : [{ m: 'bog', x: 0, z: 0 }];
  const pools = light
    ? [['pool_b', 0.46, 0.28], ['pool_c', -0.5, -0.36]]
    : [['pool_a', -0.18, -0.12], ['pool_b', 0.36, 0.3], ['pool_c', -0.3, 0.48], ['pool_c', 0.42, -0.4]];
  for (const [m, x, z] of pools) {
    const ry = R() * 0.8;
    out.push({ m, x, z, ry });
    const big = m === 'pool_a';
    out.push(nat(R() < 0.6 || big ? 'lily_large' : 'lily_small', x + (R() - 0.5) * 0.12, z + (R() - 0.5) * 0.08, R() * TAU, big ? 0.9 : 0.7, { y: 0.02 }));
    if (big) out.push(nat('lily_small', x + 0.14, z - 0.05, R() * TAU, 0.9, { y: 0.02 }));
    // Reeds at the rim of each pool.
    const a = R() * TAU;
    out.push(nat('grass_large', x + Math.cos(a) * (big ? 0.27 : 0.18), z + Math.sin(a) * (big ? 0.19 : 0.14), R() * TAU, 0.8 + R() * 0.3));
  }
  // Bushes and toadstools out towards the rim.
  const rim = ['plant_bush', 'plant_bushSmall', 'grass_large', 'mushroom_redGroup', 'mushroom_tanGroup', 'plant_bushSmall'];
  for (let i = light ? 3 : 4; i > 0; i--) {
    const a = R() * TAU;
    const d = 0.66 + R() * 0.14;
    const m = rim[Math.floor(R() * rim.length)];
    out.push(nat(m, Math.cos(a) * d, Math.sin(a) * d, R() * TAU, m.startsWith('mushroom') ? 0.5 : 0.75 + R() * 0.25));
  }
  return out;
}

// Hills: one of KayKit's hill clusters, now and then wooded.
const HILLS = ['hills_A', 'hills_B', 'hills_C', 'hills_A', 'hills_B', 'hills_C', 'hills_A_trees', 'hills_B_trees', 'hills_C_trees'];

// A bandit camp in the heart of a forest: two tents round a fire, a crate and a barrel, with
// the trees pushed back to the rim of the tile.
function banditCamp(R) {
  const out = [
    nat('tent_detailedOpen', -0.12, -0.3, 0.2, 0.75),
    nat('tent_smallClosed', 0.38, 0.0, -1.2, 0.75),
    nat('campfire_logs', -0.05, 0.18, R() * TAU, 1),
    { m: 'flame', x: -0.05, z: 0.18 },
    { m: 'crate_A_big', x: -0.42, z: 0.14, ry: 0.4 },
    { m: 'barrel', x: 0.22, z: 0.4, ry: 0 },
  ];
  for (const a of [2.2, 3.4, 4.5, 5.6, 0.4, 1.3]) {
    const d = 0.78 + R() * 0.08;
    out.push({ m: R() < 0.5 ? 'tree_single_A' : 'tree_single_B', x: Math.cos(a) * d, z: Math.sin(a) * d, ry: R() * TAU, s: 0.8 + R() * 0.2 });
  }
  return out;
}

// A cave mouth on the flank of a mountain, facing local edge j: the arch (a dark hollow inside
// it) and what lies before it. The mountain above it is drawn smaller and pushed back (see
// decorate), so its cliff stands about 0.43 out and the arch sits against it.
function caveMouth(j, kind, R) {
  const a = j * STEP;
  const ry = faceEdge(j);
  const at = (d, side = 0) => ({ x: Math.cos(a) * d - Math.sin(a) * side, z: Math.sin(a) * d + Math.cos(a) * side });
  const arch = at(0.26);
  const out = [
    { m: 'cave_dark', ...at(0.47), y: 0.0, ry },
    nat(kind === 'wolves' ? 'cliff_cave_rock' : 'cliff_cave_stone', arch.x, arch.z, ry, 0.55),
  ];
  if (kind === 'wolves') {
    // Bones before the den, and a rock or two.
    out.push(ruin('Skull', at(0.78, 0.08).x, at(0.78, 0.08).z, ry + 0.6, { k: 1.4 }));
    out.push({ m: 'rock_single_B', ...at(0.8, -0.24), ry: R() * TAU });
    out.push({ m: 'rock_single_D', ...at(0.88, 0.3), ry: R() * TAU, s: 0.8 });
  } else {
    // The way down to the dungeon: a torch either side of the arch.
    for (const side of [-0.23, 0.23]) {
      const p = at(0.8, side);
      out.push(ruin('Torch', p.x, p.z, ry, { y: 0.054 }));
    }
    for (const side of [-0.32, 0.32]) {
      const p = at(0.6, side);
      out.push({ m: 'rock_single_B', ...p, ry: R() * TAU, s: 0.8 });
    }
  }
  return out;
}
// Pile size (0, 1, 2) for a building tile, from the groups around it.
function pileTier(state, tile, sizes) {
  const p = PILES[tile.building];
  if (!p) return null;
  let n = 0;
  if (p.from === 'village') {
    n = sizes.village.get(key(tile.q, tile.r)) || 0;
  } else {
    for (const c of neighbours(tile.q, tile.r)) n = Math.max(n, sizes[p.from].get(key(c.q, c.r)) || 0);
  }
  return n >= p.at[1] ? 2 : n >= p.at[0] ? 1 : 0;
}

// ---------- what stands on a tile ----------

// Which neighbour a building should face: a road if it has one, else what feeds it.
function facing(state, tile) {
  const source = {
    lumbermill: (o) => hasFeature(o, 'forest'),
    windmill: (o) => hasFeature(o, 'field'),
    mine: (o) => o.feature === 'mountain',
    watermill: (o) => BASES[o.base].edges.includes('W'),
    watchtower: (o) => BASES[o.base].edges.includes('S'),
    digsite: (o) => o.feature === 'ruins',
    quarry: (o) => o.feature === 'hills',
    herbgarden: (o) => o.feature === 'marsh',
    woolshed: (o) => o.feature === 'pasture',
    harbour: (o) => BASES[o.base].open,
    witchhut: (o) => o.feature !== 'marsh',
    churchyard: (o) => o.building === 'church' || o.feature === 'village',
  }[tile.building];
  let road = null;
  let src = null;
  for (const n of neighbours(tile.q, tile.r)) {
    const o = tileAt(state, n.q, n.r);
    if (!o) continue;
    if (road === null && edgeAt(o, (n.k + 3) % 6) === 'R') road = n.k;
    if (src === null && source && source(o)) src = n.k;
  }
  return src ?? road ?? (tile.v % 6);
}

// Which world edge a cave mouth looks out of: out over open land if it can (laid land first,
// so it settles early, then empty ground), else a village, and into the mountain only if the
// tile is walled in; for the same neighbours, always the same.
function mouthOf(state, tile) {
  let best = tile.v % 6;
  let bestRank = 9;
  for (let i = 0; i < 6; i++) {
    const k = (tile.v + i) % 6;
    const n = neighbours(tile.q, tile.r)[k];
    const o = tileAt(state, n.q, n.r);
    const rank = !o ? 1 : o.feature === 'mountain' ? 3 : o.feature === 'village' ? 2 : 0;
    if (rank < bestRank) {
      best = k;
      bestRank = rank;
    }
  }
  return best;
}

// A mixed tile's other land: KayKit's wood or field, cut to its part of the tile (and kept `m`
// from the village's), turned by a random sixth so no two look alike.
function mixedLand(tile, R, m) {
  const n = tile.split;
  const k = Math.floor(R() * 6);
  // (KayKit's A woods are single trees, so they can be thinned to the line one by one.)
  const model = tile.mix === 'forest' ? `trees_A_${R() < 0.6 ? 'large' : 'medium'}` : 'building_grain';
  const out = [{ m: `clip|${model}|${n}|other|${m}|${k}`, x: 0, z: 0, ry: -k * STEP }];
  if (tile.mix === 'field') {
    // A low hedge where the fields meet the houses: bushes along the two lines from the middle.
    const { d0, d1 } = splitRays(n);
    // On the village's side of each line, the side the bank faces.
    const mid = dir(villageMid(n));
    for (const d of [d0, d1]) {
      const inward = [mid[0] - d[0] * (mid[0] * d[0] + mid[1] * d[1]), mid[1] - d[1] * (mid[0] * d[0] + mid[1] * d[1])];
      const len = Math.hypot(...inward) || 1;
      for (const t of [0.38, 0.62, 0.86]) {
        const x = d[0] * t + (inward[0] / len) * 0.07;
        const z = d[1] * t + (inward[1] / len) * 0.07;
        out.push(nat(R() < 0.6 ? 'plant_bushSmall' : 'plant_bush', x, z, R() * TAU, 0.7 + R() * 0.2));
      }
    }
  }
  return out;
}

// A mixed tile's houses, in the village's wedge, facing the wood or the fields across the tile.
function mixedHomes(tile, R) {
  const n = tile.split;
  const mid = villageMid(n);
  // [angle, distance, scale] of each house, then a barrel or a crate by them.
  const spots = n === 1 ? [[mid, 0.64, 0.62]]
    : n === 2 ? [[mid - 0.56, 0.62, 0.58], [mid + 0.56, 0.62, 0.58]]
      : [[mid - 0.9, 0.56, 0.68], [mid + 0.9, 0.56, 0.68]];
  const out = [];
  spots.forEach(([a, d, s], i) => {
    const m = i === 1 || R() < 0.35 ? 'building_home_B_blue' : 'building_home_A_blue';
    out.push({ m, x: Math.cos(a) * d, z: Math.sin(a) * d, ry: -Math.PI / 2 - a + (R() - 0.5) * 0.3, s });
  });
  // A barrel, a crate or a sack between them (or beside the one house).
  const a = n === 1 ? mid + (R() < 0.5 ? -0.32 : 0.32) : mid;
  const d = n === 1 ? 0.88 : n === 2 ? 0.8 : 0.66;
  out.push({ m: ['barrel', 'crate_B_small', 'sack', 'crate_A_big'][Math.floor(R() * 4)], x: Math.cos(a) * d, z: Math.sin(a) * d, ry: R() * TAU });
  return out;
}

// A building on a mixed tile stands in the village's part, smaller, facing out of the tile; the
// wood or fields keep the rest, further from it.
const MIXED_BUILDING = { 1: { d: 0.42, s: 0.62 }, 2: { d: 0.34, s: 0.7 }, 3: { d: 0.26, s: 0.78 } };
function onMixed(list, tile) {
  const { d, s } = MIXED_BUILDING[tile.split];
  const mid = villageMid(tile.split);
  const ox = Math.cos(mid) * d;
  const oz = Math.sin(mid) * d;
  return list.map((p) => ({
    ...p,
    x: p.x * s + ox,
    z: p.z * s + oz,
    y: (p.y || 0) * s,
    s: Array.isArray(p.s) ? p.s.map((v) => v * s) : (p.s ?? 1) * s,
  }));
}

// A list of {m, x, z, ry, s} placements on top of the tile, in tile space (unrotated).
function decorate(tile, info) {
  if (tile.mix) {
    const R = prng(tile.v * 7919 + 13);
    if (tile.building) {
      // The building as on a whole tile (facing out of the village's side), moved into its part.
      const own = decorate({ ...tile, mix: undefined, split: undefined, rot: 0 }, { ...info, facing: villageMid(tile.split) / STEP });
      return [...onMixed(own, tile), ...mixedLand(tile, R, tile.mix === 'forest' ? 0.34 : 0.26)];
    }
    return [...mixedHomes(tile, R), ...mixedLand(tile, R, tile.mix === 'forest' ? 0.13 : BED_BANK)];
  }
  const R = prng(tile.v * 7919 + 13);
  const out = [];
  const rot60 = () => Math.floor(R() * 6) * STEP;
  const scatter = (models, n, radius) => {
    for (let i = 0; i < n; i++) {
      const a = R() * TAU;
      const d = Math.sqrt(R()) * radius;
      out.push({ m: models[Math.floor(R() * models.length)], x: Math.cos(a) * d, z: Math.sin(a) * d, ry: R() * TAU });
    }
  };

  if (tile.building) {
    const b = tile.building;
    // The whole tile group is turned by -rot; undo that so the building faces its neighbour.
    const ry = faceEdge(info.facing ?? 0) + tile.rot * STEP;
    const along = (d, side) => {
      const a = -ry + Math.PI / 2;
      return { x: Math.cos(a) * d + Math.cos(a + Math.PI / 2) * side, z: Math.sin(a) * d + Math.sin(a + Math.PI / 2) * side };
    };
    if (b === 'harbour') {
      out.push(...harbour(tile, R));
      return out;
    }
    if (COMPOSED[b]) {
      if (b === 'witchhut') out.push({ m: 'bog', x: 0, z: 0 });
      out.push(...turned(COMPOSED[b](R), ry));
      return out;
    }
    if (b === 'watermill' || b === 'watchtower') {
      const p = along(0.25, 0);
      out.push({ m: BUILDINGS[b].model, x: p.x, z: p.z, ry });
    } else {
      out.push({ m: BUILDINGS[b].model, x: 0, z: 0, ry });
    }
    const p = along(0.62, 0.45);
    if (PILES[b]) {
      out.push({ m: PILES[b].m[info.pile ?? 0], x: p.x, z: p.z, ry: ry + 0.4, s: PILE_SCALE });
    } else if (b === 'castle') {
      out.push({ m: 'Gold_Bars_Stack_Large', x: p.x, z: p.z, ry: ry + 0.4, s: PILE_SCALE });
    } else {
      const extra = { tavern: 'barrel', windmill: 'sack' }[b];
      if (extra) out.push({ m: extra, x: p.x, z: p.z, ry: ry + 0.4 });
    }
    return out;
  }

  // A camp in the wild, or the way into a dungeon. Marked `camp` so the view can see it off.
  if (tile.camp === 'bandits') {
    out.push(...turned(banditCamp(R), rot60()).map((d) => ({ ...d, camp: true })));
    return out;
  }
  if (tile.feature === 'mountain' && (tile.camp || tile.dungeon)) {
    // Local edge of the open side the mouth looks out of. The mountain stands back from it,
    // a little smaller, to leave room for the way in (or two ways, back to back).
    const j = (((info.mouth ?? 0) - tile.rot) % 6 + 6) % 6;
    const both = tile.camp && tile.dungeon;
    const back = both ? 0 : 0.2;
    out.push({ m: 'mountain_B_grass', x: -Math.cos(j * STEP) * back, z: -Math.sin(j * STEP) * back, ry: 0, s: both ? 0.6 : 0.72 });
    if (tile.dungeon) out.push(...caveMouth(j, 'dungeon', R));
    if (tile.camp) out.push(...caveMouth((j + (tile.dungeon ? 3 : 0)) % 6, 'wolves', R).map((d) => ({ ...d, camp: true })));
    return out;
  }

  switch (tile.feature) {
    case 'forest': {
      const size = info.forest || 1;
      const cls = size >= 5 ? 'large' : size >= 2 ? 'medium' : 'small';
      const ab = R() < 0.5 ? 'A' : 'B';
      const turn = rot60();
      if (info.cut === 1) {
        // Felled by the lumbermill: stumps, and the logs stacked to be carted off.
        out.push({ m: `trees_${ab}_cut`, x: 0, z: 0, ry: turn });
        out.push({ m: 'resource_lumber', x: 0.3, z: -0.35, ry: turn + 0.4 }, { m: 'pallet', x: -0.4, z: 0.3, ry: turn });
      } else if (info.cut === 2) {
        // Growing back: saplings among the stumps.
        out.push({ m: `trees_${ab}_small`, x: 0, z: 0, ry: turn, s: 0.7 });
        out.push({ m: 'tree_single_A_cut', x: 0.5, z: 0.3, ry: turn }, { m: 'tree_single_B_cut', x: -0.45, z: -0.4, ry: turn });
      } else {
        out.push({ m: `trees_${ab}_${cls}`, x: 0, z: 0, ry: turn });
      }
      break;
    }
    case 'field':
      out.push({ m: 'building_grain', x: 0, z: 0, ry: rot60() });
      if (R() < 0.35) out.push({ m: R() < 0.5 ? 'sack' : 'wheelbarrow', x: 0.55, z: -0.5, ry: R() * TAU });
      break;
    case 'village': {
      const turn = rot60();
      const homes = [
        { m: 'building_home_A_blue', x: -0.42, z: -0.22 },
        { m: R() < 0.5 ? 'building_home_B_blue' : 'building_home_A_blue', x: 0.4, z: 0.3 },
      ];
      for (const h of homes) {
        const c = Math.cos(-turn), s = Math.sin(-turn);
        out.push({ m: h.m, x: h.x * c - h.z * s, z: h.x * s + h.z * c, ry: turn + Math.floor(R() * 3 - 1) * STEP });
      }
      const props = ['barrel', 'crate_B_small', 'sack', 'crate_A_big'];
      for (let i = 0; i < 2; i++) {
        const a = turn + (i ? 0.9 : -2.2) + R() * 0.4;
        out.push({ m: props[Math.floor(R() * props.length)], x: Math.cos(a) * 0.62, z: Math.sin(a) * 0.62, ry: R() * TAU });
      }
      break;
    }
    case 'mountain': {
      // A high peak (with mountains all round) rises bare above the grass and the trees.
      const m = info.peak ? ['mountain_A_snow', 'mountain_B_snow', 'mountain_C_snow', 'mountain_B_snow', 'mountain_C_snow']
        : ['mountain_A_grass', 'mountain_B_grass', 'mountain_C_grass', 'mountain_A_grass_trees', 'mountain_C_grass_trees'];
      out.push({ m: m[Math.floor(R() * m.length)], x: 0, z: 0, ry: rot60(), ...(info.peak ? { s: [1, 1.1, 1] } : {}) });
      break;
    }
    case 'pasture': {
      // A flock grazing (Kenney's, without its own fence: OpenDorf's fences run round the rim).
      out.push({ m: 'hexkit/building-sheep', x: 0, z: 0, y: -0.4, s: 2, ry: rot60() });
      if (R() < 0.5) out.push({ m: 'tree_single_A', x: Math.cos(rot60() + 0.5) * 0.6, z: Math.sin(rot60() + 0.5) * 0.6, ry: R() * TAU });
      break;
    }
    case 'ruins': {
      // The tile's first draw picks the layout; the rules read the same one (ruinLayout), to tell
      // a Roman villa's columns from a medieval hall's corner when the ruins are excavated.
      R();
      const layout = RUIN_LAYOUTS[ruinLayout(tile.v)]();
      out.push(...turned(layout, rot60() + (R() - 0.5) * 0.4));
      // A rock or a small tree or two at the rim, kept low so the ruins stay in view.
      const rim = ['rock_single_A', 'rock_single_C', 'rock_single_E', 'tree_single_A', 'tree_single_B'];
      for (let i = 1 + Math.floor(R() * 2); i > 0; i--) {
        const a = R() * TAU;
        out.push({ m: rim[Math.floor(R() * rim.length)], x: Math.cos(a) * 0.76, z: Math.sin(a) * 0.76, ry: R() * TAU, s: 0.65 });
      }
      break;
    }
    case 'hills':
      out.push({ m: HILLS[Math.floor(R() * HILLS.length)], x: 0, z: 0, ry: rot60() });
      break;
    case 'marsh':
      out.push(...turned(marshBits(R), rot60()));
      break;
    case 'meadow':
      scatter(['hill_single_A', 'hill_single_B', 'hill_single_C'], 1, 0.35);
      scatter(['rock_single_A', 'rock_single_C', 'tree_single_A', 'tree_single_B', 'rock_single_E'], 2 + Math.floor(R() * 2), 0.7);
      if (R() < 0.2) out.push({ m: 'tent', x: 0.45, z: 0.35, ry: R() * TAU });
      break;
  }

  // What rises out of the sea: an island, a reef, a wreck (lying over at low tide).
  if (tile.base === 'water_island') {
    out.push({ m: 'hexkit/water-island', x: 0, z: 0, y: -0.35, s: 1.5, ry: rot60() });
    out.push({ m: R() < 0.5 ? 'tree_single_A' : 'tree_single_B', x: 0.12, z: -0.1, y: 0.02, ry: R() * TAU }, { m: 'rock_single_C', x: -0.25, z: 0.2, y: -0.06, ry: R() * TAU, s: 0.8 });
  }
  if (tile.base === 'water_rocks') out.push({ m: 'hexkit/water-rocks', x: 0, z: 0, y: -0.4, s: 2, ry: rot60() });
  if (tile.base === 'water_wreck') out.push({ m: 'pirate/ship-wreck', x: 0.05, z: 0, y: -0.32, s: 0.1, ry: R() * TAU, rz: 0.18 });
  // Boats out from a harbour.
  if (info.boat) {
    const a = R() * TAU;
    const big = R() < 0.35;
    out.push(big ? { m: 'pirate/ship-small', x: Math.cos(a) * 0.3, z: Math.sin(a) * 0.3, y: -0.22, s: 0.075, ry: R() * TAU }
      : { m: 'pirate/boat-row-small', x: Math.cos(a) * 0.35, z: Math.sin(a) * 0.35, y: -0.22, s: 0.16, ry: R() * TAU });
  }
  // The open sea is left open: lily pads and reeds are fresh-water plants (rivers and marsh). Now
  // and then a rock breaks the surface, half under water.
  if (tile.base === 'water' && R() < 0.25) {
    const a = R() * TAU;
    const d = 0.2 + R() * 0.35;
    out.push({ m: R() < 0.5 ? 'rock_single_D' : 'rock_single_B', x: Math.cos(a) * d, z: Math.sin(a) * d, y: -0.28, ry: R() * TAU, s: 0.7 });
  }
  if (tile.base === 'water') {
    // Nothing on the sand where the sea meets land.
    if (info.sides) {
      for (let i = out.length - 1; i >= 0; i--) {
        if (seaHeight(info.sides, out[i].x, out[i].z).y > SEA + 0.002) out.splice(i, 1);
      }
    }
  }

  // The bridge: the road runs straight from edge 1 to edge 5 (x 0.5), square across the river.
  // KayKit's bridges span edge 1 to edge 4 (60 degrees); turned by -30 degrees and brought in a
  // little, one spans the shorter chord.
  if (tile.base === 'bridge') out.push({ m: tile.v % 2 ? 'building_bridge_B' : 'building_bridge_A', x: 0.5, z: 0, ry: -Math.PI / 6, s: 0.9 });

  // Small trees and rocks in the dry corners of road, river and coast tiles.
  if (tile.base !== 'grass' && !BASES[tile.base].open) {
    const e = BASES[tile.base].edges;
    for (let c = 0; c < 6; c++) {
      if (e[c] !== 'L' || e[(c + 1) % 6] !== 'L' || R() > 0.45) continue;
      const a = c * STEP + STEP / 2 + (R() - 0.5) * 0.25;
      const d = 0.72 + R() * 0.1;
      const m = ['tree_single_A', 'tree_single_B', 'rock_single_C', 'rock_single_A', 'tree_single_B'][Math.floor(R() * 5)];
      out.push({ m, x: Math.cos(a) * d, z: Math.sin(a) * d, ry: R() * TAU });
    }
  }
  return out;
}

// A harbour on a coast tile: a dock out over its water (the middle of its sea sides), a rowing
// boat tied up beside it, crates and a barrel on the quay.
function harbour(tile, R) {
  let cx = 0;
  let cz = 0;
  [...BASES[tile.base].edges].forEach((e, j) => {
    if (e !== 'S') return;
    cx += Math.cos(j * STEP);
    cz += Math.sin(j * STEP);
  });
  const a = Math.atan2(cz, cx);
  const at = (d, side = 0) => ({ x: Math.cos(a) * d - Math.sin(a) * side, z: Math.sin(a) * d + Math.cos(a) * side });
  const ry = Math.PI / 2 - a;
  return [
    { m: 'pirate/structure-platform-dock-small', ...at(0.55), y: -0.2, ry, s: 0.24 },
    { m: 'pirate/boat-row-small', ...at(0.62, 0.38), y: -0.22, ry: ry + 0.2, s: 0.15 },
    { m: 'pirate/crate', ...at(0.05, -0.25), ry: R() * TAU, s: 0.12 },
    { m: 'pirate/barrel', ...at(0.0, 0.2), ry: R() * TAU, s: 0.12 },
    { m: 'crate_long_A', ...at(-0.25, 0), ry: ry + 1.2 },
  ];
}

// What runs along a tile's edges, in its own frame (`local`: a bit per local edge):
// - a pasture's fence, on every side but those it shares with another pasture, with a gate on the
//   first side that faces a village or a road;
// - a walled town's walls, on every side of the village that faces out, a gate where a road
//   runs past, and a tower at the end of each stretch of wall (each corner of the ring has one).
function edgeworks(tile, info) {
  const out = [];
  const onEdge = (j, d) => ({ x: Math.cos(j * STEP) * d, z: Math.sin(j * STEP) * d });
  if (tile.feature === 'pasture') {
    const open = info.pastureOpen ?? 63;
    const gate = info.pastureGate ?? -1;
    for (let j = 0; j < 6; j++) {
      if (!(open & (1 << j))) continue;
      // KayKit's fence runs along edge 3 (x -1): turn it onto edge j.
      // Kept low (a sheep fence, not a palisade).
      out.push({ m: j === gate ? 'fence_wood_straight_gate' : 'fence_wood_straight', x: 0, z: 0, ry: Math.PI - j * STEP, s: [1, 0.55, 1] });
      if (j === gate) out.push({ m: 'fence_wood_straight', x: 0, z: 0, ry: Math.PI - j * STEP, s: [1, 0.55, 0.42] });
    }
  }
  if (info.walls) {
    const { outer, gates } = info.walls;
    for (let j = 0; j < 6; j++) {
      if (!(outer & (1 << j))) continue;
      // KayKit's wall runs along x through the middle of a tile: shortened to one edge, lowered,
      // and laid just inside it, its stone face turned out of the town and its walkway in.
      out.push({ m: gates & (1 << j) ? 'wall_straight_gate' : 'wall_straight', ...onEdge(j, 0.9), ry: -(j * STEP - Math.PI / 2), s: [0.56, 0.42, 0.32] });
      const c = j * STEP + STEP / 2;
      out.push({ m: 'building_tower_base_blue', x: Math.cos(c) * 1.0, z: Math.sin(c) * 1.0, ry: c, s: 0.3 });
    }
    if (tile.mix) {
      // A mixed tile: the walls cross it along the two lines between the village and its wood or
      // fields, stone face out to them, from a tower at each corner to one in the middle.
      const n = tile.split;
      for (const [c, a] of [[-Math.PI / 6, -Math.PI / 6 + Math.PI], [(n - 1) * STEP + Math.PI / 6, (n - 1) * STEP + Math.PI / 6]]) {
        out.push({ m: 'wall_straight', x: Math.cos(c) * 0.52, z: Math.sin(c) * 0.52, ry: -a, s: [0.5, 0.42, 0.32] });
        out.push({ m: 'building_tower_base_blue', x: Math.cos(c) * 1.0, z: Math.sin(c) * 1.0, ry: c, s: 0.3 });
      }
      out.push({ m: 'building_tower_base_blue', x: 0, z: 0, ry: 0, s: 0.3 });
    }
  }
  return out;
}

// ---------- banners ----------

// The KayKit buildings come in blue, red, yellow and green, which differ only in where their
// roofs and flags sit on the shared palette texture: the blue ones use the bottom-left square
// (u below 0.125, v from 0.75), the others the squares to its right. So a blue model is painted
// another colour by moving those texture coordinates, with nothing more to download.
const TEAM = /_blue$/;
const teamGeos = new Map();
function teamGeometry(geo, du) {
  const k = geo.uuid + '|' + du;
  if (!teamGeos.has(k)) {
    const g = geo.clone();
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      if (uv.getX(i) < 0.125 && uv.getY(i) >= 0.75) uv.setX(i, uv.getX(i) + du);
    }
    uv.needsUpdate = true;
    teamGeos.set(k, g);
  }
  return teamGeos.get(k);
}

// A thin ring just inside a tile's rim, in a player's colour.
const rimGeo = (() => {
  const shape = new THREE.Shape();
  const hole = new THREE.Path();
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 6 + i * STEP;
    const o = [Math.cos(a) * 1.12, Math.sin(a) * 1.12];
    const n = [Math.cos(a) * 1.03, Math.sin(a) * 1.03];
    if (i) { shape.lineTo(...o); hole.lineTo(...n); } else { shape.moveTo(...o); hole.moveTo(...n); }
  }
  shape.holes.push(hole);
  return new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2);
})();
const rimMats = new Map();
function rimMaterial(hex, opacity = 0.8) {
  const k = hex + opacity;
  if (!rimMats.has(k)) rimMats.set(k, new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  return rimMats.get(k);
}

// The world corner a tile's flag stands in (the back left, so it hides as little as it can).
const FLAG_AT = { x: -0.5, z: -0.6 };


// ---------- life ----------
//
// Small things moving, for the look of it only: the rules never see any of it. Windmill sails,
// watermill wheels and the lumbermill's saw turn; smoke rises from chimneys and drifts with one
// wind; boats bob, flags flutter, fires flicker, the witch's brew glows, sheep turn now and then,
// and the trees sway a very little. Only what stands on the board moves (not the ghost or the
// thumbnails), it all stops with the Animations switch, and the costly parts (smoke, swaying)
// scale down when frames get slow.

// Where the chimneys are on KayKit's buildings (the top of each stack, in the model's frame),
// and which smoke dark from a forge.
const CHIMNEYS = {
  building_home_A_blue: [[0, 0.95, -0.35]],
  building_home_B_blue: [[0.15, 1.3, -0.42]],
  building_tavern_blue: [[-0.125, 1.42, 0.15], [-0.125, 1.42, -0.275]],
  building_blacksmith_blue: [[0.22, 1.0, -0.13, 'forge']],
};
// Parts that turn: the node's name in KayKit's model, the axis and how fast (radians a second).
const SPINNERS = {
  building_windmill_top_fan_blue: ['z', 0.8],
  building_watermill_wheel_blue: ['z', -1.0],
  building_lumbermill_saw_blue: ['x', 5],
};
const SWAY = { time: { value: 0 }, amount: { value: 0.022 } };
// Trees sway in the wind: their tops move, their feet stay put.
const swayMats = new Map();
function swaying(mat) {
  if (!swayMats.has(mat.uuid)) {
    const m = mat.clone();
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uSwayTime = SWAY.time;
      sh.uniforms.uSway = SWAY.amount;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uSwayTime;\nuniform float uSway;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 swayAt = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          float swayH = max(transformed.y, 0.0);
          float swayK = uSway * swayH * swayH;
          transformed.x += swayK * sin(uSwayTime * 1.3 + swayAt.x * 0.7 + swayAt.z * 0.4 + transformed.z * 2.0);
          transformed.z += swayK * 0.6 * sin(uSwayTime * 1.05 + swayAt.z * 0.9 + transformed.x * 2.0);`);
    };
    m.customProgramCacheKey = () => 'sway';
    swayMats.set(mat.uuid, m);
  }
  return swayMats.get(mat.uuid);
}

// The flock of a pasture comes as one mesh: cut it into its sheep (each body with the legs under
// it), each turning about its own middle.
function splitFlock(root) {
  root.traverse((o) => {
    if (!o.isMesh || o.userData.flock) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry;
    const pos = g.attributes.position.array;
    const tri = pos.length / 9;
    const parent = new Int32Array(tri).map((_, i) => i);
    const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const seen = new Map();
    for (let t = 0; t < tri; t++) {
      for (let j = 0; j < 3; j++) {
        const v = 3 * t + j;
        const k = Math.round(pos[3 * v] * 1e4) + ',' + Math.round(pos[3 * v + 1] * 1e4) + ',' + Math.round(pos[3 * v + 2] * 1e4);
        if (seen.has(k)) parent[find(t)] = find(seen.get(k));
        else seen.set(k, t);
      }
    }
    const parts = new Map();
    for (let t = 0; t < tri; t++) {
      const r = find(t);
      if (!parts.has(r)) parts.set(r, { tris: [], x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity });
      const p = parts.get(r);
      p.tris.push(t);
      for (let j = 0; j < 3; j++) {
        const v = 3 * t + j;
        p.x0 = Math.min(p.x0, pos[3 * v]); p.x1 = Math.max(p.x1, pos[3 * v]);
        p.z0 = Math.min(p.z0, pos[3 * v + 2]); p.z1 = Math.max(p.z1, pos[3 * v + 2]);
      }
    }
    const list = [...parts.values()];
    const bodies = list.filter((p) => p.tris.length >= 24);
    if (bodies.length < 2) return;
    const cx = (p) => (p.x0 + p.x1) / 2;
    const cz = (p) => (p.z0 + p.z1) / 2;
    for (const b of bodies) b.all = [...b.tris];
    for (const p of list) {
      if (bodies.includes(p)) continue;
      let best = null;
      for (const b of bodies) if (!best || Math.hypot(cx(p) - cx(b), cz(p) - cz(b)) < Math.hypot(cx(p) - cx(best), cz(p) - cz(best))) best = b;
      best.all.push(...p.tris);
    }
    const group = new THREE.Group();
    for (const b of bodies) {
      const ox = cx(b);
      const oz = cz(b);
      const out = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(g.attributes)) {
        const n = a.itemSize;
        const arr = new Float32Array(b.all.length * 3 * n);
        b.all.forEach((t, i) => {
          for (let j = 0; j < 3; j++) for (let c = 0; c < n; c++) arr[(3 * i + j) * n + c] = a.array[(3 * t + j) * n + c];
        });
        if (name === 'position') for (let i = 0; i < arr.length; i += 3) { arr[i] -= ox; arr[i + 2] -= oz; }
        out.setAttribute(name, new THREE.BufferAttribute(arr, n));
      }
      const m = new THREE.Mesh(out, o.material);
      m.position.set(ox, 0, oz);
      m.castShadow = o.castShadow;
      m.receiveShadow = o.receiveShadow;
      m.userData.sheep = true;
      group.add(m);
    }
    o.userData.flock = true;
    o.visible = false;
    o.parent.add(group);
    group.position.copy(o.position);
    group.quaternion.copy(o.quaternion);
    group.scale.copy(o.scale);
  });
}

// Smoke: soft low-poly puffs, all in one instanced mesh, each fading in and out on its own.
const PUFFS = 240;
const puffMat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, depthWrite: false, flatShading: true });
puffMat.onBeforeCompile = (sh) => {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float aFade;\nvarying float vFade;')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFade = aFade;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vFade;')
    .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a *= vFade;');
};
const SMOKE = {
  house: { color: 0xf2f2ee, every: 0.7, size: 0.065, rise: 0.32, life: 3.6 },
  forge: { color: 0x9a9a9a, every: 0.5, size: 0.07, rise: 0.38, life: 3.8 },
  camp: { color: 0xd9d6cf, every: 0.7, size: 0.045, rise: 0.3, life: 3.0 },
  brew: { color: 0xc8f0a8, every: 1.1, size: 0.035, rise: 0.2, life: 2.4 },
};
// How much the board may do at each level: 2 everything, 1 fewer chimneys and no swaying.
const LIFE_LEVELS = { 2: { chimneys: 48, puffs: PUFFS, sway: true }, 1: { chimneys: 16, puffs: 96, sway: false } };

class Life {
  constructor(view) {
    this.view = view;
    this.on = true;
    this.level = 2;
    this.auto = true; // lower the level by itself when frames are slow
    this.slow = 0;
    this.fast = 0;
    this.ema = 1 / 60;
    this.items = { spin: [], bob: [], flag: [], flame: [], sheep: [], smoke: [] };
    this.active = [];
    this.refresh = 0;
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), puffMat, PUFFS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.fade = new THREE.InstancedBufferAttribute(new Float32Array(PUFFS), 1);
    this.fade.setUsage(THREE.DynamicDrawUsage);
    this.mesh.geometry.setAttribute('aFade', this.fade);
    this.mesh.setColorAt(0, new THREE.Color(0xffffff));
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.renderOrder = 4;
    view.scene.add(this.mesh);
    // Each puff: x, y, z, vx, vy, vz, age, life, size.
    this.puffs = new Float32Array(PUFFS * 9);
    this.live = 0;
    this.frustum = new THREE.Frustum();
    this.m4 = new THREE.Matrix4();
    this.v3 = new THREE.Vector3();
    this.color = new THREE.Color();
  }

  // Marks what moves on a model just laid on a tile (`d` its placement).
  tag(m, d) {
    const c = CHIMNEYS[d.m];
    if (c) {
      for (const [x, y, z, kind] of c) {
        const e = new THREE.Object3D();
        e.position.set(x, y, z);
        e.userData.life = { smoke: kind || 'house' };
        m.add(e);
      }
    }
    if (d.m === 'flame') {
      m.userData.life = { flame: true };
      const e = new THREE.Object3D();
      e.position.set(0, 0.2, 0);
      e.userData.life = { smoke: 'camp' };
      m.add(e);
    }
    if (d.m === 'cauldron') {
      const e = new THREE.Object3D();
      e.position.set(0, 0.13, 0);
      e.userData.life = { smoke: 'brew' };
      m.add(e);
    }
    if (d.m.startsWith('pirate/boat') || d.m === 'pirate/ship-small') m.userData.life = { bob: true };
    if (d.m === 'flag_blue') m.userData.life = { flag: true };
    m.traverse((o) => {
      if (SPINNERS[o.name]) o.userData.life = { spin: SPINNERS[o.name] };
      if (o.userData.sheep) o.userData.life = { sheep: true };
    });
  }

  // Finds everything that moves on the board (after the board changed).
  collect() {
    const it = { spin: [], bob: [], flag: [], flame: [], sheep: [], smoke: [] };
    let n = 0;
    this.view.board.traverse((o) => {
      const l = o.userData.life;
      if (!l) return;
      const ph = (n++ * 2.39996) % TAU;
      if (l.spin) it.spin.push({ o, axis: l.spin[0], speed: l.spin[1] * (0.85 + (ph / TAU) * 0.3) });
      else if (l.bob) it.bob.push({ o, ph, y: o.position.y, rx: o.rotation.x, rz: o.rotation.z });
      else if (l.flag) it.flag.push({ o, ph, ry: o.rotation.y });
      else if (l.sheep) it.sheep.push({ o, ph, ry: o.rotation.y, goal: o.rotation.y, wait: 2 + (ph / TAU) * 8 });
      if (l.flame) it.flame.push({ o, ph });
      if (l.smoke) it.smoke.push({ o, kind: l.smoke, t: (ph / TAU) * SMOKE[l.smoke].every });
    });
    this.items = it;
    this.refresh = 0;
  }

  set(on) {
    this.on = on;
    if (on) return;
    // Everything back to where it stands still.
    this.live = 0;
    this.mesh.count = 0;
    SWAY.amount.value = 0;
    for (const b of this.items.bob) { b.o.position.y = b.y; b.o.rotation.x = b.rx; b.o.rotation.z = b.rz; }
    for (const f of this.items.flag) f.o.rotation.y = f.ry;
    for (const f of this.items.flame) f.o.scale.set(1, 1, 1);
    for (const s of this.items.sheep) s.o.rotation.y = s.ry;
    MAT.fire.emissiveIntensity = 1;
    MAT.brew.emissiveIntensity = 1;
    MAT.glow.emissiveIntensity = 1;
  }

  // Watches how long frames take, and lowers (or raises again) how much moves.
  pace(dt) {
    this.ema += (dt - this.ema) * 0.05;
    if (!this.auto) return;
    if (this.level === 2) {
      this.slow = this.ema > 1 / 32 ? this.slow + dt : 0;
      if (this.slow > 3) { this.level = 1; this.slow = 0; }
    } else {
      this.fast = this.ema < 1 / 55 ? this.fast + dt : 0;
      if (this.fast > 10) { this.level = 2; this.fast = 0; }
    }
  }

  update(dt, now) {
    if (!this.on) return;
    this.pace(dt);
    const lv = LIFE_LEVELS[this.level];
    const it = this.items;
    for (const s of it.spin) s.o.rotation[s.axis] += s.speed * dt;
    for (const b of it.bob) {
      b.o.position.y = b.y + Math.sin(now * 1.5 + b.ph) * 0.012;
      b.o.rotation.z = b.rz + Math.sin(now * 1.1 + b.ph) * 0.05;
      b.o.rotation.x = b.rx + Math.sin(now * 0.9 + b.ph * 2) * 0.03;
    }
    for (const f of it.flag) f.o.rotation.y = f.ry + Math.sin(now * 4.2 + f.ph) * 0.14 + Math.sin(now * 7.1 + f.ph) * 0.05;
    for (const f of it.flame) f.o.scale.set(1 + Math.sin(now * 9 + f.ph) * 0.08, 1 + Math.sin(now * 13 + f.ph) * 0.16 + Math.sin(now * 7.3) * 0.08, 1);
    MAT.fire.emissiveIntensity = 0.9 + Math.sin(now * 11) * 0.2 + Math.sin(now * 17) * 0.1;
    MAT.brew.emissiveIntensity = 0.8 + Math.sin(now * 2.2) * 0.35;
    MAT.glow.emissiveIntensity = 0.95 + Math.sin(now * 3.1) * 0.1;
    for (const s of it.sheep) {
      // Now and then a sheep turns a little to graze elsewhere.
      s.wait -= dt;
      if (s.wait <= 0) {
        s.goal = s.ry + Math.sin(now * 0.37 + s.ph * 5) * 0.9;
        s.wait = 3 + ((Math.sin(now + s.ph * 3) + 1) / 2) * 7;
      }
      s.o.rotation.y += (s.goal - s.o.rotation.y) * Math.min(1, dt * 1.5);
    }
    SWAY.time.value = now;
    SWAY.amount.value = lv.sway ? 0.022 : 0;
    this.smoke(dt, now, lv);
  }

  smoke(dt, now, lv) {
    const cam = this.view.camera;
    // Every half second: which chimneys are in view, the nearest first, as many as the level allows.
    this.refresh -= dt;
    if (this.refresh <= 0) {
      this.refresh = 0.5;
      this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
      const list = [];
      for (const e of this.items.smoke) {
        if (!e.o.parent || !e.o.parent.visible) continue;
        e.o.getWorldPosition(this.v3);
        if (!this.frustum.containsPoint(this.v3)) continue;
        e.x = this.v3.x; e.y = this.v3.y; e.z = this.v3.z;
        e.d = this.v3.distanceToSquared(cam.position);
        list.push(e);
      }
      list.sort((a, b) => a.d - b.d);
      this.active = list.slice(0, lv.chimneys);
    }
    // One gentle wind for the whole realm, slowly turning.
    const wx = Math.cos(now * 0.05) * 0.12 + 0.05;
    const wz = Math.sin(now * 0.037) * 0.1;
    const P = this.puffs;
    const max = Math.min(PUFFS, lv.puffs);
    for (const e of this.active) {
      e.t -= dt;
      if (e.t > 0) continue;
      const k = SMOKE[e.kind];
      e.t = k.every * (0.75 + Math.random() * 0.5);
      if (this.live >= max) continue;
      const i = this.live++ * 9;
      P[i] = e.x + (Math.random() - 0.5) * 0.02;
      P[i + 1] = e.y;
      P[i + 2] = e.z + (Math.random() - 0.5) * 0.02;
      P[i + 3] = (Math.random() - 0.5) * 0.04;
      P[i + 4] = k.rise * (0.85 + Math.random() * 0.3);
      P[i + 5] = (Math.random() - 0.5) * 0.04;
      P[i + 6] = 0;
      P[i + 7] = k.life * (0.85 + Math.random() * 0.3);
      P[i + 8] = k.size * (0.8 + Math.random() * 0.4);
      this.mesh.setColorAt(i / 9, this.color.setHex(k.color));
    }
    const mat = this.mesh.instanceMatrix.array;
    const fade = this.fade.array;
    for (let n = 0; n < this.live;) {
      const i = n * 9;
      P[i + 6] += dt;
      const t = P[i + 6] / P[i + 7];
      if (t >= 1) {
        // Gone: the last puff takes its place.
        this.live--;
        if (n !== this.live) {
          P.copyWithin(i, this.live * 9, this.live * 9 + 9);
          this.mesh.instanceColor.array.copyWithin(n * 3, this.live * 3, this.live * 3 + 3);
        }
        continue;
      }
      P[i] += (P[i + 3] + wx * t) * dt;
      P[i + 1] += P[i + 4] * dt;
      P[i + 2] += (P[i + 5] + wz * t) * dt;
      P[i + 4] *= 1 - dt * 0.25;
      const s = P[i + 8] * (0.6 + 1.6 * t);
      const m = n * 16;
      mat[m] = s; mat[m + 1] = 0; mat[m + 2] = 0; mat[m + 3] = 0;
      mat[m + 4] = 0; mat[m + 5] = s * 0.85; mat[m + 6] = 0; mat[m + 7] = 0;
      mat[m + 8] = 0; mat[m + 9] = 0; mat[m + 10] = s; mat[m + 11] = 0;
      mat[m + 12] = P[i]; mat[m + 13] = P[i + 1]; mat[m + 14] = P[i + 2]; mat[m + 15] = 1;
      fade[n] = Math.min(1, t / 0.12) * Math.pow(1 - t, 1.4) * 0.8;
      n++;
    }
    this.mesh.count = this.live;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.fade.needsUpdate = true;
  }
}

// ---------- the view ----------

export class View {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0xcfe6ee, 40, 95);
    this.camera = new THREE.PerspectiveCamera(40, 1, 0.1, 300);
    this.cam = { target: new THREE.Vector3(), yaw: 0.35, pitch: 0.95, dist: 17 };
    this.camGoal = null;
    this.shift = 0;
    this.shiftGoal = 0;

    this.scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x7b6a4c, 1.6));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -24;
    sun.shadow.camera.right = 24;
    sun.shadow.camera.top = 24;
    sun.shadow.camera.bottom = -24;
    sun.shadow.camera.near = 1;
    sun.shadow.camera.far = 80;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    this.sun = sun;
    this.scene.add(sun, sun.target);

    this.board = new THREE.Group();
    this.scene.add(this.board);
    this.markers = new THREE.Group();
    this.scene.add(this.markers);
    this.views = new Map(); // tile key -> { group, vis }
    this.anims = [];
    this.templates = {};
    this.ghost = null;
    this.ghostKey = '';
    this.ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.ray = new THREE.Raycaster();
    this.clock = new THREE.Clock();
    this.clouds = [];
    this.onFrame = null;
    // Players' banners: in a rival game every tile shows its layer's flag and rim, and its
    // buildings their colour; in a shared realm only the tile under the pointer shows its rim.
    this.banners = null; // { rival, colors: [banner per player] }
    this.hint = null;

    const hexShape = new THREE.Shape();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * STEP;
      const p = [Math.cos(a) * 1.08, Math.sin(a) * 1.08];
      if (i) hexShape.lineTo(...p); else hexShape.moveTo(...p);
    }
    this.markerGeo = new THREE.ShapeGeometry(hexShape).rotateX(Math.PI / 2);
    this.markerMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    this.markerHot = new THREE.MeshBasicMaterial({ color: 0xfff3b0, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide });
    const ring = [];
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI / 6 + i * STEP;
      ring.push(new THREE.Vector3(Math.cos(a) * 1.0, 0.01, -Math.sin(a) * 1.0));
    }
    this.ringGeo = new THREE.BufferGeometry().setFromPoints(ring);
    this.ringMat = new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7 });

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  async load(onProgress) {
    const loader = new GLTFLoader();
    let done = 0;
    await Promise.all(
      MODELS.map(async (name) => {
        const ruins = name.startsWith('ruins/');
        const glb = name.includes('/'); // the Quaternius and Kenney kits come as GLB, each in its folder
        const gltf = await loader.loadAsync(`models/${name}.${glb ? 'glb' : 'gltf'}`);
        if (ruins) restyleRuin(gltf.scene);
        if (name.startsWith('hexkit/')) clipGround(gltf.scene, HEXKIT[name.slice(7)]);
        if (name.startsWith('nature/')) restyleNature(gltf.scene);
        gltf.scene.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = !name.startsWith('hex_') && !name.startsWith('cloud');
            o.receiveShadow = true;
          }
        });
        this.templates[name] = gltf.scene;
        onProgress?.(++done / MODELS.length);
      }),
    );
    kenneyPalette(this.templates);
    // Trees that sway (only on the board: see Life), and a flock of sheep each on its own.
    for (const [name, root] of Object.entries(this.templates)) {
      if (!/^(trees_[AB]_(small|medium|large)|tree_single_[AB])$/.test(name)) continue;
      root.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(swaying) : swaying(o.material); });
    }
    splitFlock(this.templates['hexkit/building-sheep']);
    // High peaks: KayKit's bare mountains with snow on their tops.
    for (const m of ['mountain_A', 'mountain_B', 'mountain_C']) this.templates[m + '_snow'] = snowy(this.templates[m]);
    for (const [name, make] of Object.entries(SHAPES)) {
      const g = make();
      g.traverse((o) => {
        if (o.isMesh) o.castShadow = o.receiveShadow = true;
      });
      this.templates[name] = g;
    }
    this.makeClouds();
    this.life = new Life(this);
    this.thumbs = new Thumbs(this);
  }

  // `du`: paint a blue KayKit model another banner colour (see teamGeometry).
  model(name, du = 0) {
    // 'clip|<model>|<n>|<part>|<margin>|<k>': a model cut to one part of a mixed tile (see
    // clipToPart), to be laid turned by k sixths (ry -k*60 degrees).
    if (!this.templates[name] && name.startsWith('clip|')) {
      const [, base, n, part, m, k] = name.split('|');
      const root = this.templates[base].clone(true);
      root.traverse((o) => { if (o.isMesh) o.geometry = o.geometry.clone(); });
      clipToPart(root, Number(n), part, Number(m), Number(k) * STEP);
      this.templates[name] = root;
    }
    const t = this.templates[name];
    if (!t) throw new Error('missing model ' + name);
    const m = t.clone(true);
    if (du) m.traverse((o) => { if (o.isMesh) o.geometry = teamGeometry(o.geometry, du); });
    return m;
  }

  // Who plays, from the game: their banners, and whether they show on every tile.
  setPlayers(state) {
    this.banners = state.players
      ? { rival: state.play === 'rival', colors: state.players.map((p) => BANNERS[p.color] || BANNERS.blue) }
      : null;
  }

  // A shared realm: the rim of the tile under the pointer, in its layer's colour.
  setHint(tile) {
    if (this.hint) {
      this.scene.remove(this.hint);
      this.hint = null;
    }
    const b = tile && this.banners?.colors[tile.by];
    if (!b) return;
    this.hint = new THREE.Mesh(rimGeo, rimMaterial(b.hex, 0.95));
    this.hint.position.copy(hexToWorld(tile.q, tile.r));
    this.hint.position.y = BASES[tile.base].open ? -0.18 : 0.02;
    this.hint.renderOrder = 3;
    this.scene.add(this.hint);
  }

  makeClouds() {
    const R = prng(99);
    for (let i = 0; i < 9; i++) {
      const c = this.model(R() < 0.5 ? 'cloud_big' : 'cloud_small');
      const a = R() * TAU;
      const d = 14 + R() * 26;
      c.position.set(Math.cos(a) * d, 5 + R() * 4, Math.sin(a) * d);
      c.scale.setScalar(0.8 + R() * 0.8);
      c.userData.speed = 0.25 + R() * 0.35;
      this.scene.add(c);
      this.clouds.push(c);
    }
  }

  // ---------- tiles ----------

  // A base's heights along its own edge k (js/shore.js), measured from its mesh.
  profile(base, k) {
    const name = BASES[base].model;
    const key = name + ':' + k;
    this.profiles ??= new Map();
    if (!this.profiles.has(key)) {
      let mesh = null;
      this.templates[name].traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
      const geo = mesh.geometry;
      this.profiles.set(key, edgeProfile(geo.attributes.position.array, geo.index ? geo.index.array : null, k));
    }
    return this.profiles.get(key);
  }

  // The tile's own slab. With its neighbours known (`info.near`, the tile across each world edge),
  // it hides its walls where it joins them, and the open sea lays its beaches; without (the ghost,
  // the thumbnails) it stands whole.
  slab(tile, info) {
    const b = BASES[tile.base];
    let joined = 0;
    if (info.near) {
      for (let e = 0; e < 6; e++) {
        const w = (e + tile.rot) % 6;
        const o = info.near[w];
        if (o && fits(tile, o, w)) joined |= 1 << e;
      }
    }
    if (b.open) {
      const sides = info.sides || [null, null, null, null, null, null];
      let tpl = null;
      this.templates[b.model].traverse((o) => { if (o.isMesh && !tpl) tpl = o; });
      const sig = sides.map((x) => (x ? x.key : '-')).join(',');
      const m = new THREE.Mesh(seaMesh(sides, joined, sig), tpl.material);
      m.receiveShadow = true;
      return m;
    }
    const m = this.model(b.model);
    if (joined) m.traverse((o) => { if (o.isMesh) o.geometry = curtained(o.geometry, joined); });
    return m;
  }

  // What a tile's slab depends on, for sync to tell when to redraw it.
  slabKey(tile, info) {
    if (!info.near) return '';
    return info.near.map((o) => (o ? `${o.base}/${o.rot}` : '-')).join(',');
  }

  tileGroup(tile, info) {
    const g = new THREE.Group();
    if (BASES[tile.base].open && info.near) info.sides = seaSides(tile, (w) => info.near[w], (b, k) => this.profile(b, k));
    const base = this.slab(tile, info);
    g.add(base);
    g.userData.slab = base;
    const top = new THREE.Group();
    // A camp sits in its own group, so that when it is cleared it can be seen off on its own.
    const camp = new THREE.Group();
    const banner = info.banner;
    for (const d of [...decorate(tile, info), ...edgeworks(tile, info)]) {
      const m = this.model(d.m, banner && TEAM.test(d.m) ? banner.uv : 0);
      m.position.set(d.x, d.y || 0, d.z);
      m.rotation.set(d.rx || 0, d.ry || 0, d.rz || 0);
      if (Array.isArray(d.s)) m.scale.set(...d.s);
      else if (d.s) m.scale.setScalar(d.s);
      this.life?.tag(m, d);
      (d.camp ? camp : top).add(m);
    }
    if (camp.children.length) {
      top.add(camp);
      g.userData.camp = camp;
    }
    if (hasFeature(tile, 'field')) {
      // info.fields: bit k set when the neighbour across world edge k is a field.
      // The group turns by -rot, so local edge j faces world edge j + rot.
      let local = 0;
      for (let j = 0; j < 6; j++) if ((info.fields || 0) & (1 << ((j + tile.rot) % 6))) local |= 1 << j;
      const bed = new THREE.Mesh(fieldBed(local, tile.mix ? tile.split : 0), bedMats);
      bed.receiveShadow = true;
      top.add(bed);
    }
    if (banner) {
      // The layer's flag in a fixed corner of the world (so undo the tile's turn), and a rim.
      const a = tile.rot * STEP;
      const flag = this.model('flag_blue', banner.uv);
      flag.userData.life = { flag: true };
      flag.position.set(FLAG_AT.x * Math.cos(a) + FLAG_AT.z * Math.sin(a), BASES[tile.base].open ? -0.2 : 0, -FLAG_AT.x * Math.sin(a) + FLAG_AT.z * Math.cos(a));
      flag.rotation.y = a + 0.5;
      flag.scale.setScalar(2);
      top.add(flag);
      const rim = new THREE.Mesh(rimGeo, rimMaterial(banner.hex));
      rim.position.y = BASES[tile.base].open ? -0.185 : 0.015;
      rim.renderOrder = 1;
      g.add(rim);
    }
    g.add(top);
    g.userData.top = top;
    // Base meshes turn with the tile; features are laid out in tile space for grass, but roads,
    // rivers and coasts carry corner decorations that must turn with the tile too.
    g.rotation.y = -tile.rot * STEP;
    return g;
  }

  // Bring the board in line with the game. Returns nothing; animates what changed.
  sync(state, { animate = true } = {}) {
    // Size of the group each tile belongs to, for forests and the piles beside buildings.
    const sizes = {};
    for (const kind of ['forest', 'mountain', 'village']) {
      sizes[kind] = new Map();
      for (const grp of groups(state, kind)) for (const k of grp) sizes[kind].set(k, grp.length);
    }
    const forest = sizes.forest;
    // Walled towns: every tile of a village that has its walls.
    const walled = new Set();
    for (const grp of groups(state, 'village')) {
      if (grp.some((k) => state.tiles[k].building === 'walls')) for (const k of grp) walled.add(k);
    }
    // Harbours, for the boats on the sea round them.
    const harbours = Object.values(state.tiles).filter((t) => t.building === 'harbour');
    const toLocal = (mask, rot) => {
      let m = 0;
      for (let j = 0; j < 6; j++) if (mask & (1 << ((j + rot) % 6))) m |= 1 << j;
      return m;
    };
    const seen = new Set();
    for (const [k, t] of Object.entries(state.tiles)) {
      seen.add(k);
      const near = neighbours(t.q, t.r).map((n) => tileAt(state, n.q, n.r) || null);
      const info = { forest: forest.get(k), facing: t.building ? facing(state, t) : null, fields: 0, near };
      if (this.banners?.rival && t.by !== undefined) info.banner = this.banners.colors[t.by];
      if (t.camp || t.dungeon) info.mouth = mouthOf(state, t);
      info.pile = t.building ? pileTier(state, t, sizes) : null;
      // Fields run on into the neighbour's where the sides that touch are both fields.
      if (hasFeature(t, 'field')) {
        for (let j = 0; j < 6; j++) if (near[j] && featureAt(t, j) === 'field' && featureAt(near[j], (j + 3) % 6) === 'field') info.fields |= 1 << j;
      }
      const fClass = t.feature === 'forest' ? (info.forest >= 5 ? 3 : info.forest >= 2 ? 2 : 1) : 0;
      // A road beside world edge j (roads never run into a village or a pasture, so a gate opens
      // where one runs past).
      const roadIn = (j) => !!near[j] && BASES[near[j].base].edges.includes('R');
      if (t.feature === 'pasture') {
        let open = 0;
        let gate = -1;
        for (let j = 0; j < 6; j++) {
          if (near[j]?.feature !== 'pasture') open |= 1 << j;
          if (gate < 0 && ((near[j] && featureAt(near[j], (j + 3) % 6) === 'village') || roadIn(j))) gate = j;
        }
        info.pastureOpen = toLocal(open, t.rot);
        info.pastureGate = gate < 0 ? -1 : (gate - t.rot + 6) % 6;
      }
      if (walled.has(k)) {
        let outer = 0;
        let gates = 0;
        // Round the village's own sides only: a mixed tile's wood or fields lie outside the walls,
        // which cross the tile between the two (see edgeworks).
        for (let j = 0; j < 6; j++) {
          if (featureAt(t, j) !== 'village') continue;
          if (near[j] && featureAt(near[j], (j + 3) % 6) === 'village') continue;
          outer |= 1 << j;
          if (roadIn(j)) gates |= 1 << j;
        }
        info.walls = { outer: toLocal(outer, t.rot), gates: toLocal(gates, t.rot) };
      }
      if (t.base === 'water' && t.v % 3 && harbours.some((h) => Math.max(Math.abs(h.q - t.q), Math.abs(h.r - t.r), Math.abs(h.q + h.r - t.q - t.r)) <= 2)) info.boat = true;
      if (t.feature === 'mountain') info.peak = near.filter((o) => o?.feature === 'mountain').length >= PEAK;
      if (t.cut !== undefined) info.cut = state.turn - t.cut < REGROW / 2 ? 1 : 2;
      const vis = [t.base, t.rot, t.feature, t.mix, t.split, t.building, fClass, info.facing, info.fields, info.pile, t.camp, t.dungeon, info.mouth, info.banner?.uv,
        info.pastureOpen, info.pastureGate, info.walls && `${info.walls.outer}/${info.walls.gates}`, info.boat, info.peak, info.cut].join('|');
      const slab = this.slabKey(t, info);
      const cur = this.views.get(k);
      if (cur && cur.vis === vis) {
        // Only the neighbours changed: redraw the slab (its walls, the sea's beaches), and
        // for the sea its rocks and boats too, which keep off the sand, without any fuss.
        if (cur.slab !== slab) {
          if (BASES[t.base].open) {
            this.board.remove(cur.group);
            const g = this.tileGroup(t, info);
            g.position.copy(hexToWorld(t.q, t.r));
            this.board.add(g);
            cur.group = g;
          } else {
            const g = cur.group;
            g.remove(g.userData.slab);
            g.userData.slab = this.slab(t, info);
            g.add(g.userData.slab);
          }
          cur.slab = slab;
        }
        continue;
      }
      const g = this.tileGroup(t, info);
      g.position.copy(hexToWorld(t.q, t.r));
      this.board.add(g);
      if (cur) {
        this.board.remove(cur.group);
        if (animate && cur.camp && !t.camp) this.seeOff(cur.group, g);
        else if (animate && t.building && !cur.building && BUILDINGS[t.building].land !== 'meadow') this.construct(g, t);
        else if (animate) this.pop(g.userData.top, 0.25);
      } else if (animate) {
        this.drop(g);
      }
      this.views.set(k, { group: g, vis, slab, building: t.building, camp: t.camp });
    }
    for (const [k, v] of this.views) {
      if (!seen.has(k)) {
        this.board.remove(v.group);
        this.views.delete(k);
      }
    }
    this.life?.collect();
  }

  clear() {
    for (const v of this.views.values()) this.board.remove(v.group);
    this.views.clear();
    this.life?.collect();
  }

  // The Animations switch (and, for measuring, the level: 2 all, 1 less; `auto` lets it change).
  setLife(on, { level, auto } = {}) {
    if (!this.life) return;
    this.life.set(on);
    if (level) this.life.level = level;
    if (auto !== undefined) this.life.auto = auto;
  }

  drop(g) {
    const y0 = 1.6;
    g.position.y = y0;
    this.tween(0.38, (k) => {
      g.position.y = y0 * (1 - easeOutBack(k));
    });
    this.pop(g.userData.top, 0.32, 0.12);
  }

  pop(obj, dur, delay = 0) {
    obj.scale.setScalar(0.001);
    this.tween(dur, (k) => obj.scale.setScalar(Math.max(0.001, easeOutBack(k))), delay);
  }

  // A camp cleared: its tents (or its den) shrink, turn and rise away, and the land behind it
  // grows back.
  seeOff(old, g) {
    const camp = old.userData.camp;
    if (camp) {
      this.board.add(old);
      old.userData.top.children.forEach((c) => { if (c !== camp) c.visible = false; });
      old.children.forEach((c) => { if (c !== old.userData.top) c.visible = false; });
      this.tween(0.7, (k) => {
        const e = k * k;
        camp.scale.setScalar(Math.max(0.001, 1 - e));
        camp.position.y = e * 0.8;
        camp.rotation.y = e * 1.5;
        if (k >= 1) this.board.remove(old);
      });
    }
    this.pop(g.userData.top, 0.4, 0.45);
  }

  // Scaffolding, then the building rising in stages.
  construct(g, tile) {
    const top = g.userData.top;
    top.visible = false;
    const stages = ['building_stage_A', 'building_stage_B', 'building_stage_C'].map((n) => this.model(n));
    const ry = top.children[0]?.rotation.y || 0;
    for (const s of stages) {
      s.visible = false;
      s.rotation.y = ry;
      g.add(s);
    }
    const t0 = 0.22;
    stages.forEach((s, i) => {
      this.tween(t0, (k) => {
        s.visible = k < 1;
        s.scale.setScalar(0.6 + 0.4 * easeOutBack(k));
      }, i * t0);
    });
    this.tween(0.45, (k) => {
      if (!top.visible) {
        top.visible = true;
        for (const s of stages) g.remove(s);
      }
      top.scale.setScalar(Math.max(0.001, easeOutBack(k)));
    }, stages.length * t0);
  }

  tween(dur, fn, delay = 0) {
    this.anims.push({ t: -delay, dur, fn });
  }

  // ---------- spots and ghost ----------

  setSpots(spots, hot) {
    this.markers.clear();
    for (const s of spots) {
      const isHot = hot && hot.q === s.q && hot.r === s.r;
      const m = new THREE.Mesh(this.markerGeo, isHot ? this.markerHot : this.markerMat);
      m.position.copy(hexToWorld(s.q, s.r));
      m.position.y = 0.02;
      m.renderOrder = 1;
      this.markers.add(m);
      const line = new THREE.LineLoop(this.ringGeo, this.ringMat);
      line.position.copy(m.position);
      this.markers.add(line);
    }
  }

  setGhost(piece, q, r, rot, legal) {
    if (!piece || q === null) {
      if (this.ghost) this.ghost.visible = false;
      return;
    }
    const k = [piece.base, piece.feature, piece.v, rot, legal].join('|');
    if (k !== this.ghostKey) {
      if (this.ghost) this.scene.remove(this.ghost);
      const t = { ...piece, rot, q, r };
      const g = this.tileGroup(t, { forest: 1 });
      g.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = false;
        o.material = Array.isArray(o.material) ? o.material.map((m) => ghostMaterial(m, legal)) : ghostMaterial(o.material, legal);
      });
      g.renderOrder = 2;
      this.ghost = g;
      this.ghostKey = k;
      this.scene.add(g);
    }
    this.ghost.visible = true;
    const p = hexToWorld(q, r);
    this.ghost.position.set(p.x, 0.35, p.z);
    this.ghost.userData.base = 0.35;
  }

  // ---------- camera and picking ----------

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.fov = w < h ? 55 : 40;
    this.applyShift();
  }

  // A picture of the realm seen straight from above, for a Foundry scene (js/foundry.js): game
  // units from (x0, z0), width × height of them, `px` pixels a game unit (at most 4096 a side).
  // The canvas is drawn at that size and read back in the same task, then put back as it was.
  snapshotTopDown(x0, z0, width, height, px = 50, quality = 0.86) {
    const k = Math.max(4, Math.min(px, 4096 / width, 4096 / height));
    const w = Math.round(width * k);
    const h = Math.round(height * k);
    const cx = x0 + width / 2;
    const cz = z0 + height / 2;
    const cam = new THREE.OrthographicCamera(-width / 2, width / 2, height / 2, -height / 2, 1, 200);
    cam.position.set(cx, 80, cz);
    cam.up.set(0, 0, -1);
    cam.lookAt(cx, 0, cz);
    const hidden = [this.markers, this.ghost, ...this.clouds.map((c) => c.mesh ?? c.obj ?? c)].filter((o) => o?.isObject3D && o.visible);
    for (const o of hidden) o.visible = false;
    const fog = this.scene.fog;
    this.scene.fog = null;
    const sun = this.sun;
    const was = { left: sun.shadow.camera.left, right: sun.shadow.camera.right, top: sun.shadow.camera.top, bottom: sun.shadow.camera.bottom, far: sun.shadow.camera.far };
    const sunAt = sun.position.clone();
    const targetAt = sun.target.position.clone();
    const span = Math.max(width, height) / 2 + 4;
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, far: 200 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.position.set(cx + 14, 26, cz + 9);
    sun.target.position.set(cx, 0, cz);
    const ratio = this.renderer.getPixelRatio();
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(w, h, false);
      this.renderer.render(this.scene, cam);
      return this.canvas.toDataURL('image/jpeg', quality);
    } finally {
      for (const o of hidden) o.visible = true;
      this.scene.fog = fog;
      Object.assign(sun.shadow.camera, was);
      sun.shadow.camera.updateProjectionMatrix();
      sun.position.copy(sunAt);
      sun.target.position.copy(targetAt);
      this.renderer.setPixelRatio(ratio);
      this.resize();
    }
  }

  // On a tall screen the HUD covers the top and the bottom: keep the scene centred in the
  // space between them by shifting the projection (picking follows, it uses the same matrix).
  setInsets(top, bottom) {
    this.insets = { top, bottom };
    const tall = window.innerWidth < window.innerHeight;
    this.shiftGoal = tall ? (top - bottom) / 2 : 0;
  }

  applyShift() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (Math.abs(this.shift) > 0.5) this.camera.setViewOffset(w, h, 0, -this.shift, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  updateCamera() {
    const c = this.cam;
    c.pitch = Math.min(1.35, Math.max(0.45, c.pitch));
    c.dist = Math.min(60, Math.max(6, c.dist));
    const cp = Math.cos(c.pitch);
    this.camera.position.set(
      c.target.x + Math.sin(c.yaw) * cp * c.dist,
      c.target.y + Math.sin(c.pitch) * c.dist,
      c.target.z + Math.cos(c.yaw) * cp * c.dist,
    );
    this.camera.lookAt(c.target);
    // Fog stays behind what is in view, however far out the camera is.
    this.scene.fog.near = Math.max(40, c.dist + 25);
    this.scene.fog.far = this.scene.fog.near + 55;
    this.sun.position.set(c.target.x + 14, 26, c.target.z + 9);
    this.sun.target.position.copy(c.target);
  }

  groundAt(x, y) {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.ground, p) ? p : null;
  }

  cellAt(x, y) {
    const p = this.groundAt(x, y);
    return p ? worldToHex(p.x, p.z) : null;
  }

  toScreen(q, r, y = 0.5) {
    const p = hexToWorld(q, r);
    p.y = y;
    p.project(this.camera);
    return { x: (p.x + 1) / 2 * window.innerWidth, y: (1 - p.y) / 2 * window.innerHeight, behind: p.z > 1 };
  }

  // Glide the camera to look at the middle of the realm, close enough to fill the screen.
  frame(state) {
    const ts = Object.values(state.tiles);
    const c = new THREE.Vector3();
    for (const t of ts) c.add(hexToWorld(t.q, t.r));
    c.divideScalar(ts.length || 1);
    const R = 2 / Math.sqrt(3);
    const points = [];
    for (const t of ts) {
      const m = hexToWorld(t.q, t.r);
      for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3 + Math.PI / 6;
        for (const h of [0, 0.6]) points.push(new THREE.Vector3(m.x + Math.cos(a) * R, h, m.z + Math.sin(a) * R));
      }
    }
    this.camGoal = { target: c, dist: this.fitDistance(c, points, 13, 60) };
  }

  // The camera distance at which every point fits on screen, between the HUD bars on a tall
  // screen, seen from the current angle.
  fitDistance(target, points, min, max) {
    const keep = { target: this.cam.target.clone(), dist: this.cam.dist, shift: this.shift };
    const h = window.innerHeight;
    const tall = window.innerWidth < h && this.insets;
    const top = tall ? 1 - (2 * (this.insets.top + 10)) / h : 0.88;
    const bottom = tall ? -1 + (2 * (this.insets.bottom + 10)) / h : -0.88;
    this.shift = this.shiftGoal;
    this.applyShift();
    const v = new THREE.Vector3();
    const fits = (d) => {
      this.cam.target.copy(target);
      this.cam.dist = d;
      this.updateCamera();
      this.camera.updateMatrixWorld();
      return points.every((p) => {
        v.copy(p).project(this.camera);
        return v.z < 1 && Math.abs(v.x) <= 0.92 && v.y <= top && v.y >= bottom;
      });
    };
    let lo = min;
    let hi = max;
    if (fits(lo)) hi = lo;
    else for (let i = 0; i < 20; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
    this.cam.target.copy(keep.target);
    this.cam.dist = keep.dist;
    this.shift = keep.shift;
    this.applyShift();
    this.updateCamera();
    return hi;
  }


  // ---------- frame loop ----------

  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, this.clock.getDelta());
      const now = this.clock.elapsedTime;
      this.anims = this.anims.filter((a) => {
        a.t += dt;
        if (a.t < 0) return true;
        const k = Math.min(1, a.t / a.dur);
        a.fn(k);
        return k < 1;
      });
      if (this.shift !== this.shiftGoal) {
        const d = this.shiftGoal - this.shift;
        this.shift = Math.abs(d) < 0.5 ? this.shiftGoal : this.shift + d * (1 - Math.exp(-dt * 8));
        this.applyShift();
      }
      if (this.camGoal) {
        const g = this.camGoal;
        const f = 1 - Math.exp(-dt * 5);
        this.cam.target.lerp(g.target, f);
        this.cam.dist += (g.dist - this.cam.dist) * f;
        if (this.cam.target.distanceTo(g.target) < 0.01 && Math.abs(g.dist - this.cam.dist) < 0.02) this.camGoal = null;
      }
      if (this.ghost?.visible) this.ghost.position.y = this.ghost.userData.base + Math.sin(now * 3) * 0.06;
      for (const c of this.clouds) {
        c.position.x += c.userData.speed * dt;
        const dx = c.position.x - this.cam.target.x;
        if (dx > 45) c.position.x -= 90;
        if (dx < -45) c.position.x += 90;
      }
      this.updateCamera();
      this.camera.updateMatrixWorld();
      if (this.life && !document.hidden) this.life.update(dt, now);
      this.onFrame?.(dt);
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }
}

const ghostCache = new Map();
function ghostMaterial(mat, legal) {
  const k = mat.uuid + legal;
  if (!ghostCache.has(k)) {
    const m = mat.clone();
    // The ghost stands still: no swaying trees (see Life).
    m.onBeforeCompile = function () {};
    m.customProgramCacheKey = THREE.Material.prototype.customProgramCacheKey;
    m.transparent = true;
    m.opacity = legal ? 0.85 : 0.55;
    if (!legal) m.color = new THREE.Color(0xff7a6a);
    else m.emissive = new THREE.Color(0x2a2410);
    ghostCache.set(k, m);
  }
  return ghostCache.get(k);
}

function easeOutBack(k) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2);
}

// Small renders of upcoming tiles for the hand.
class Thumbs {
  constructor(view) {
    this.view = view;
    this.canvas = document.createElement('canvas');
    this.size = 192;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(this.size, this.size, false);
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x7b6a4c, 1.8));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.4);
    sun.position.set(3, 6, 4);
    this.scene.add(sun);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 5.6, 4.2);
    this.camera.lookAt(0, -0.1, 0.15);
  }

  draw(target, piece, rot) {
    const ctx = target.getContext('2d');
    ctx.clearRect(0, 0, target.width, target.height);
    if (!piece) return;
    const g = this.view.tileGroup({ ...piece, rot, q: 0, r: 0 }, { forest: 1 });
    this.scene.add(g);
    this.renderer.render(this.scene, this.camera);
    this.scene.remove(g);
    ctx.drawImage(this.canvas, 0, 0, target.width, target.height);
  }
}

export { key };
