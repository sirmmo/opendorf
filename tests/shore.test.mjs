// Joins between tiles, measured on the meshes: every pair of tiles the rules let touch must meet
// without a step (the same height all along their shared edge), whether both are KayKit meshes or
// one is the open sea drawn with its beaches by js/shore.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BASES } from '../js/tiles.js';
import { DIRS, fits, newGame, choose, legalSpots, place } from '../js/rules.js';
import { HALF, SEA, STOPS, edgeProfile, mirrored, seaGeometry, seaSides } from '../js/shore.js';
import { mesh } from './meshes.mjs';

const MODELS = [...new Set(Object.values(BASES).map((b) => b.model))];
const TOL = 0.003;

// Points along an edge to compare: the stops, and every 0.01 between, but not within a hair of a
// sheer step (where one side may stand a hair either way).
const SHEER = [0, 0.462];
const DENSE = (() => {
  const pts = new Set(STOPS);
  for (let t = -HALF; t <= HALF + 1e-9; t += 0.01) pts.add(Math.round(Math.min(t, HALF) * 1e6) / 1e6);
  const out = [...pts].filter((t) => SHEER.every((s) => Math.abs(Math.abs(t) - s) > 0.004)).sort((a, b) => a - b);
  // Symmetric, so a neighbour's points are ours mirrored.
  return [...new Set([...out, ...out.map((t) => -t)])].sort((a, b) => a - b);
})();

const profiles = new Map();
function profile(base, k) {
  const key = base + ':' + k;
  if (!profiles.has(key)) {
    const m = mesh(BASES[base].model);
    profiles.set(key, edgeProfile(m.pos, m.index, k));
  }
  return profiles.get(key);
}

// The top surface a tile shows on a board ({ 'q,r': tile }): its mesh, or for the open sea the
// one js/shore.js lays from its neighbours (as the view does).
const surfaces = new Map();
function surface(board, t) {
  if (!BASES[t.base].open) {
    const m = mesh(BASES[t.base].model);
    return { pos: m.pos, index: m.index };
  }
  const across = (w) => board[(t.q + DIRS[w][0]) + ',' + (t.r + DIRS[w][1])] || null;
  const sides = seaSides(t, across, profile);
  const sig = sides.map((s) => (s ? s.key : '-')).join(',');
  if (!surfaces.has(sig)) {
    const pos = [];
    for (const tri of seaGeometry(sides).top) for (const p of tri.p) pos.push(...p);
    surfaces.set(sig, { pos, index: null });
  }
  return surfaces.get(sig);
}

// A tile's heights along world edge w, at DENSE.
function side(board, t, w) {
  const s = surface(board, t);
  return edgeProfile(s.pos, s.index, (((w - t.rot) % 6) + 6) % 6, DENSE);
}

// Every pair of touching tiles on the board that the rules let join: the worst step between them.
function steps(board) {
  const out = [];
  for (const t of Object.values(board)) {
    for (let w = 0; w < 3; w++) {
      const o = board[(t.q + DIRS[w][0]) + ',' + (t.r + DIRS[w][1])];
      if (!o || !fits(t, o, w)) continue;
      const a = side(board, t, w);
      const b = mirrored(side(board, o, (w + 3) % 6));
      let worst = 0;
      let at = 0;
      a.forEach((h, i) => {
        if (h === null || b[i] === null) throw new Error(`no surface at ${DENSE[i]} on ${t.base} or ${o.base}`);
        if (Math.abs(h - b[i]) > worst) {
          worst = Math.abs(h - b[i]);
          at = DENSE[i];
        }
      });
      if (worst > TOL) out.push(`${t.base}@${t.rot} | ${o.base}@${o.rot} across edge ${w}: ${worst.toFixed(3)} at t ${at.toFixed(3)}`);
    }
  }
  return out;
}
const boardOf = (...tiles) => Object.fromEntries(tiles.map((t) => [t.q + ',' + t.r, t]));

test('the hex meshes stand where the shore expects: no node moves them, every edge vertex on a stop', () => {
  for (const name of MODELS) {
    const m = mesh(name);
    assert.ok(!m.moved, `${name} is not moved by its node`);
    for (let k = 0; k < 6; k++) {
      const ex = Math.cos((k * Math.PI) / 3);
      const ez = Math.sin((k * Math.PI) / 3);
      for (let i = 0; i < m.pos.length; i += 3) {
        const [x, y, z] = [m.pos[i], m.pos[i + 1], m.pos[i + 2]];
        if (y < -0.99 || Math.abs(x * ex + z * ez - 1) > 1e-3) continue;
        const t = -x * ez + z * ex;
        const near = Math.min(...STOPS.map((s) => Math.abs(s - t)));
        assert.ok(near < 0.003, `${name} edge ${k}: a vertex at t ${t.toFixed(3)} is on no stop`);
      }
    }
  }
});

test('the sea and the water side of every coast lie at one level', () => {
  assert.ok(profile('water', 0).every((h) => Math.abs(h - SEA) < 1e-6));
  for (const base of ['coast_A', 'coast_B', 'coast_C', 'coast_D']) {
    [...BASES[base].edges].forEach((e, k) => {
      if (e === 'S') assert.ok(profile(base, k).every((h) => Math.abs(h - SEA) < 1e-4), `${base} edge ${k}`);
    });
  }
});

test('every pair of tiles the rules let touch meets without a step', () => {
  const bases = Object.keys(BASES);
  let checked = 0;
  let refused = 0;
  const bad = [];
  for (const a of bases) {
    for (const b of bases) {
      // The sea looks the same however it is turned.
      for (let ra = 0; ra < (BASES[a].open ? 1 : 6); ra++) {
        for (let rb = 0; rb < (BASES[b].open ? 1 : 6); rb++) {
          const t = { q: 0, r: 0, rot: ra, base: a };
          const o = { q: 1, r: 0, rot: rb, base: b };
          if (!fits(t, o, 0)) {
            refused++;
            continue;
          }
          checked++;
          bad.push(...steps(boardOf(t, o)));
        }
      }
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(checked > 1000 && refused > 1000, `${checked} joins checked, ${refused} refused`);
});

test('the joins that would show a step are refused', () => {
  const t = (base, rot, q = 0, r = 0) => ({ q, r, rot, base });
  // A coast's water side against land, or a river, or a road: no.
  assert.equal(fits(t('coast_A', 0), t('grass', 0, 0, 1), 1), false);
  assert.equal(fits(t('coast_A', 0), t('river_A', 1, 0, 1), 1), false);
  // The open sea against land and rivers: yes, the sea lays a beach or a river mouth.
  assert.equal(fits(t('water', 0), t('grass', 0, 1, 0), 0), true);
  assert.equal(fits(t('water', 0), t('river_A', 0, 1, 0), 0), true);
  // But not against a road.
  assert.equal(fits(t('water', 0), t('road_A', 0, 1, 0), 0), false);
  // A beach must run on into beach (or the sea), not end in a notch against grass.
  assert.equal(fits(t('coast_B', 0), t('grass', 0, 1, 0), 0), false);
  // Coast against coast, water side to water side: one sea.
  assert.equal(fits(t('coast_A', 0), t('coast_A', 3, 0, 1), 1), true);
});

test('round every corner where the sea meets land, the seams agree on all three sides', () => {
  // The sea at the middle, X across its edge 0, Y across its edge 1: X and Y meet each other too.
  const bases = Object.keys(BASES);
  const ys = [{ base: 'water', rot: 0 }, ...['coast_A', 'coast_B', 'coast_C', 'coast_D'].flatMap((base) => [0, 1, 2, 3, 4, 5].map((rot) => ({ base, rot })))];
  let checked = 0;
  const bad = [];
  for (const xb of bases) {
    for (let xr = 0; xr < 6; xr++) {
      const sea = { q: 0, r: 0, rot: 0, base: 'water' };
      const x = { q: 1, r: 0, rot: xr, base: xb };
      if (!fits(sea, x, 0)) continue;
      for (const y0 of ys) {
        const y = { q: 0, r: 1, ...y0 };
        if (!fits(sea, y, 1) || !fits(y, x, 5)) continue;
        checked++;
        bad.push(...steps(boardOf(sea, x, y)));
      }
    }
  }
  assert.deepEqual(bad, []);
  assert.ok(checked > 200, `${checked} corners`);
});

test('realms laid by the rules, by the sea, have no step anywhere', () => {
  const kinds = [
    'water', 'water', 'water', 'coast_A', 'coast_B', 'coast_C', 'coast_D', 'grass', 'river_A', 'river_B', 'river_A_curvy',
    'river_C', 'ford_A', 'bridge', 'road_A', 'road_B',
  ];
  for (let seed = 1; seed <= 6; seed++) {
    const s = newGame('shore-' + seed, { mode: 'sandbox' });
    let x = seed * 7919;
    const rnd = () => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 4294967296);
    for (let i = 0, tries = 0; i < 60 && tries < 500; tries++) {
      choose(s, { base: kinds[Math.floor(rnd() * kinds.length)] });
      const spots = legalSpots(s, s.queue[0]);
      if (!spots.length) continue;
      const c = spots[Math.floor(rnd() * Math.min(5, spots.length))];
      assert.ok(place(s, c.q, c.r, c.rots[Math.floor(rnd() * c.rots.length)]));
      i++;
    }
    const board = Object.fromEntries(Object.values(s.tiles).map((t) => [t.q + ',' + t.r, t]));
    assert.deepEqual(steps(board), [], `realm ${seed}`);
  }
});

test('the sea lays its beach on its own side, from the land down to the water', () => {
  const sea = { q: 0, r: 0, rot: 0, base: 'water' };
  const board = boardOf(sea, { q: 1, r: 0, rot: 0, base: 'grass' });
  const s = surface(board, sea);
  // At the land's edge, the land's height; in the middle, the sea.
  assert.ok(Math.abs(edgeProfile(s.pos, null, 0)[5] - profile('grass', 3)[5]) < 1e-3);
  const mid = edgeProfile(s.pos, null, 3);
  assert.ok(mid.every((h) => Math.abs(h - SEA) < 1e-6), 'the far side is open water');
  // Its walls stand all round; the view hides those against a neighbour.
  assert.equal(new Set(seaGeometry(seaSides(sea, (w) => board[DIRS[w].join(',')] || null, profile)).walls.map((w) => w.k)).size, 6);
});
