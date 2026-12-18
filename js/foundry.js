// The realm as a Foundry VTT scene description (js/ofm-scene.js), on Foundry's hex grid: one
// grid hex is one tile. Walls: town walls round a walled village (a gate where a road comes up),
// and the high peaks; water's edge as walls that stop feet but not eyes; light from the
// villages' windows, the bandits' fires, the torches at the dungeon mouth and the witch's candles.
// Pure: no DOM, no three.js.
//
// Scale: a tile is 100 m across, as in the GeoJSON export (50 m a game unit). A tile is a whole
// place (a village, a wood, a field), so the scene is for travelling and skirmishing round the
// realm: a token is a party or a band, and a hex a morning's work or a quarter-hour's walk.
//
// Foundry's "hexagonal rows, even" grid: pointy-topped hexes, the scene's first row whole and
// the odd rows shifted half a hex left. In grid units (1 = a hex's width, flat to flat) a hex's
// centre in row i, column j is ((j + 0.5 - (i odd ? 0.5 : 0)), 1/√3 + i·√3/2).

import { BASES, BUILDINGS, CAMPS } from './tiles.js';
import { DIRS, edgeAt, featureAt, isPeak, key } from './rules.js';
import { SCENE_FORMAT, mergeWalls, r3 } from './ofm-scene.js';

// The menu's "Export to Foundry" (false hides it; so does ?foundry=off).
export const FOUNDRY_EXPORT = true;
export const HEX_METRES = 100;

const SQ3 = Math.sqrt(3);
const R = 2 / SQ3; // a tile's corner radius, in game units (flats are 1 from the centre)

export const LIGHTS = {
  village: { bright_m: 15, dim_m: 35, color: '#ffc070', kind: 'window' },
  fire: { bright_m: 10, dim_m: 25, color: '#ff8a30', kind: 'campfire' },
  torch: { bright_m: 6, dim_m: 14, color: '#ff9b40', kind: 'torch' },
  candle: { bright_m: 4, dim_m: 10, color: '#c8a0ff', kind: 'candle' },
  lantern: { bright_m: 8, dim_m: 20, color: '#ffd08a', kind: 'lantern' },
};

const ROLE = {
  forest: 'forest', field: 'field', village: 'urban', meadow: 'meadow', mountain: 'mountain', ruins: 'rubble',
  hills: 'grass', marsh: 'marsh', pasture: 'meadow',
};

const centre = (t) => [2 * t.q + t.r, SQ3 * t.r];
const corner = ([cx, cz], c) => {
  const a = (c * Math.PI) / 3 + Math.PI / 6;
  return [cx + Math.cos(a) * R, cz + Math.sin(a) * R];
};
const edgeMid = ([cx, cz], k) => [cx + Math.cos((k * Math.PI) / 3), cz + Math.sin((k * Math.PI) / 3)];
const isSea = (t) => !!t && BASES[t.base]?.open;

/**
 * The frame: where game (x, z) lands in grid units, and the scene's size, with a ring of empty
 * hexes round the realm.
 */
export function hexFrame(tiles) {
  let rmin = Infinity, rmax = -Infinity, xmin = Infinity, xmax = -Infinity;
  for (const t of tiles) {
    rmin = Math.min(rmin, t.r); rmax = Math.max(rmax, t.r);
    const xs = t.q + t.r / 2;
    xmin = Math.min(xmin, xs); xmax = Math.max(xmax, xs);
  }
  const r0 = rmin - 1; // a row of margin above
  const base = xmin - 1; // and a hex to the left
  const shift = (((base - r0 / 2) % 1) + 1) % 1; // 0 or 0.5: row 0's hexes whole
  const X0 = -base + 0.5 + shift;
  const Y0 = -(SQ3 / 2) * r0 + 1 / SQ3;
  const rows = rmax + 1 - r0 + 1;
  const cols = Math.ceil(xmax - base + 1.5 + shift);
  const height = (rows - 1) * (SQ3 / 2) + 2 / SQ3;
  // game units → grid units: half (a tile is 2 game units across)
  const at = ([x, z]) => [r3(x / 2 + X0), r3(z / 2 + Y0)];
  return { at, cols, rows, size: [cols, r3(height)], r0 };
}

/**
 * The scene description of a realm.
 * @param state  a game state (the saved JSON, or the live game's)
 * @param opts   { title, link }
 */
export function toFoundryScene(state, { title = null, link = null } = {}) {
  const tiles = Object.values(state.tiles || {});
  if (!tiles.length) throw new Error('The realm is empty.');
  const F = hexFrame(tiles);
  const at = F.at;
  const tileAt = (q, r) => state.tiles[key(q, r)] || null;
  const near = (t, j) => tileAt(t.q + DIRS[j][0], t.r + DIRS[j][1]);

  // Walled villages: every tile of a village group with its walls built (as the view draws).
  const walled = new Set();
  const seen = new Set();
  for (const t of tiles) {
    const k0 = key(t.q, t.r);
    if (seen.has(k0) || featureAt(t, 0) !== 'village' && t.feature !== 'village') continue;
    const group = [];
    const stack = [t];
    seen.add(k0);
    while (stack.length) {
      const u = stack.pop();
      group.push(u);
      for (let j = 0; j < 6; j++) {
        const n = near(u, j);
        if (!n || seen.has(key(n.q, n.r))) continue;
        if (featureAt(u, j) === 'village' && featureAt(n, (j + 3) % 6) === 'village') { seen.add(key(n.q, n.r)); stack.push(n); }
      }
    }
    if (group.some((u) => u.building === 'walls')) for (const u of group) walled.add(key(u.q, u.r));
  }

  const floors = [];
  const lines = [];
  const walls = [];
  const lights = [];
  const props = [];
  const notes = [];
  const roadIn = (n) => !!n && BASES[n.base].edges.includes('R');

  for (const t of tiles) {
    const c = centre(t);
    // Land and sea, as six wedges from the centre: a coast's sea sides are sea.
    for (let k = 0; k < 6; k++) {
      const sea = edgeAt(t, k) === 'S';
      const land = sea ? 'sea' : ROLE[featureAt(t, k)] || 'grass';
      floors.push({ role: land, poly: [at(c), at(corner(c, k - 1)), at(corner(c, k))] });
      // the water's edge inside a coast tile: between a sea wedge and a land one
      const next = edgeAt(t, (k + 1) % 6) === 'S';
      if (sea !== next) walls.push({ c: [...at(c), ...at(corner(c, k))], kind: 'water' });
      // and between tiles: a sea side against a land one (or land against open sea)
      const n = near(t, k);
      if (n && k < 3) {
        const other = edgeAt(n, (k + 3) % 6) === 'S';
        if (sea !== other) walls.push({ c: [...at(corner(c, k - 1)), ...at(corner(c, k))], kind: 'water' });
      }
    }
    // Roads and rivers: from the middle out to the sides they leave by.
    for (let k = 0; k < 6; k++) {
      const e = edgeAt(t, k);
      if (e === 'R') lines.push({ role: 'road', pts: [at(c), at(edgeMid(c, k))], width: 0.07 });
      if (e === 'W') lines.push({ role: 'river', pts: [at(c), at(edgeMid(c, k))], width: 0.12 });
    }
    // Town walls: round the village's own sides that face out; a gate where a road runs past.
    if (walled.has(key(t.q, t.r))) {
      for (let j = 0; j < 6; j++) {
        if (featureAt(t, j) !== 'village') continue;
        const n = near(t, j);
        if (n && featureAt(n, (j + 3) % 6) === 'village') continue;
        const a = corner(c, j - 1);
        const b = corner(c, j);
        if (roadIn(n)) {
          // a gate in the middle third of the side, wall either side
          const p = (s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
          walls.push({ c: [...at(a), ...at(p(1 / 3))], kind: 'wall' });
          walls.push({ c: [...at(p(1 / 3)), ...at(p(2 / 3))], kind: 'door' });
          walls.push({ c: [...at(p(2 / 3)), ...at(b)], kind: 'wall' });
        } else walls.push({ c: [...at(a), ...at(b)], kind: 'wall' });
      }
    }
    // The high peaks: rock no one walks over or sees through.
    if (isPeak(state, t)) {
      for (let j = 0; j < 6; j++) {
        const n = near(t, j);
        if (n && isPeak(state, n)) continue;
        walls.push({ c: [...at(corner(c, j - 1)), ...at(corner(c, j))], kind: 'wall' });
      }
    }
    // Places, lights and props.
    const [x, y] = at(c);
    if (featureAt(t, 0) === 'village' || t.feature === 'village') {
      lights.push({ x, y, ...LIGHTS.village });
      for (const [dx, dy] of [[-0.18, -0.12], [0.16, -0.14], [0.02, 0.18]]) props.push({ x: r3(x + dx), y: r3(y + dy), w: 0.12, h: 0.1, rot: 0, kind: 'house' });
    }
    if (t.building) {
      const b = BUILDINGS[t.building];
      props.push({ x, y, w: 0.22, h: 0.22, rot: t.rot * 60, kind: t.building === 'watchtower' || t.building === 'walls' || t.building === 'castle' ? 'tower' : t.building === 'harbour' ? 'boat' : t.building === 'well' ? 'well' : 'house' });
      notes.push({ x, y: r3(y + 0.25), text: b?.name || t.building });
      if (t.building === 'witchhut') lights.push({ x, y, ...LIGHTS.candle });
      if (t.building === 'tavern' || t.building === 'church' || t.building === 'castle') lights.push({ x: r3(x + 0.1), y, ...LIGHTS.lantern });
    }
    if (t.camp) {
      notes.push({ x, y, text: CAMPS[t.camp]?.name || t.camp });
      if (t.camp === 'bandits') lights.push({ x, y, ...LIGHTS.fire });
    }
    if (t.dungeon) {
      notes.push({ x, y, text: 'Dungeon mouth' });
      lights.push({ x: r3(x - 0.08), y, ...LIGHTS.torch }, { x: r3(x + 0.08), y, ...LIGHTS.torch });
    }
    if (t.feature === 'ruins') notes.push({ x, y, text: 'Ruins' });
  }

  return {
    format: SCENE_FORMAT,
    source: 'opendorf',
    title: title || `OpenDorf realm ${state.seed ?? ''}`.trim(),
    ref: state.seed != null ? String(state.seed) : null,
    link,
    grid: { type: 'hex-even-r', distance: HEX_METRES, units: 'm' },
    size: F.size,
    ground: 'dark', // beyond the realm's edge
    floors: mergeWedges(floors),
    lines,
    walls: mergeWalls(walls),
    lights,
    props,
    notes,
  };
}

// Six wedges of one land in a tile make a hexagon: one polygon instead of six.
function mergeWedges(floors) {
  const out = [];
  for (let i = 0; i < floors.length; i += 6) {
    const six = floors.slice(i, i + 6);
    if (six.every((f) => f.role === six[0].role)) out.push({ role: six[0].role, poly: six.map((f) => f.poly[1]) });
    else out.push(...six);
  }
  return out;
}

/** Where the game's own picture must be framed: game units of the scene's corners. */
export function frameInGame(desc, tiles) {
  const F = hexFrame(tiles);
  // invert `at`: grid units → game units
  const [ax, az] = F.at([0, 0]);
  return { x0: -ax * 2, z0: -az * 2, width: desc.size[0] * 2, height: desc.size[1] * 2 };
}
