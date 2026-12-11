// Town walls, pastures, harbours, the sea's islands, reefs and wrecks, high peaks, the woods felled
// and grown back, and the links to ArchaeoDig and Wunderkammer.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newGame, place, canPlace, key, groups, charterText, digOf, digLink, museumLink, realmName, DIG_KINDS,
} from '../js/rules.js';
import {
  BASES, BAG, PALETTE, BUILDINGS, CIVIC, FEATURES, tileName, ruinLayout, REGROW, REGROW_PTS, PASTURE_BONUS, HARBOUR_VILLAGE,
} from '../js/tiles.js';

function handGame(seed) {
  const s = newGame(seed);
  s.charters = [];
  const lay = (q, r, feature, base = 'grass', rot = 0) => {
    s.queue = [{ base, feature, v: 1 }];
    if (!feature) delete s.queue[0].feature;
    s.supply = 99;
    const ev = place(s, q, r, rot);
    assert.ok(ev, `lay ${feature || base} at ${q},${r}`);
    return ev;
  };
  const put = (q, r, feature, extra = {}) => {
    const t = { id: s.nextId++, q, r, rot: 0, base: 'grass', v: 1, ...extra };
    if (feature) t.feature = feature;
    s.tiles[key(q, r)] = t;
    return t;
  };
  const built = (b) => Object.values(s.tiles).filter((t) => t.building === b).length;
  return { s, lay, put, built };
}
const builds = (ev) => ev.filter((e) => e.type === 'build').map((e) => e.building);

test('the new kinds are in the bag, the palette and the names', () => {
  assert.ok(FEATURES.includes('pasture'));
  for (const kind of [{ base: 'grass', feature: 'pasture' }, { base: 'water_island' }, { base: 'water_rocks' }, { base: 'water_wreck' }]) {
    assert.ok(BAG.some((b) => b.base === kind.base && (b.feature || null) === (kind.feature || null)), JSON.stringify(kind));
    assert.ok(PALETTE.some((p) => p.base === kind.base && (p.feature || null) === (kind.feature || null)), JSON.stringify(kind));
  }
  assert.equal(tileName({ base: 'grass', feature: 'pasture' }), 'Pasture');
  assert.equal(tileName({ base: 'water_wreck' }), 'Sea, a shipwreck');
  assert.equal(PALETTE.find((p) => p.base === 'water_island').group, 'sea');
  assert.equal(charterText({ kind: 'pasture', n: 4 }), 'Graze a flock across 4 pastures');
});

test('islands, reefs and wrecks are open sea: they join and lay beaches as the sea does', () => {
  for (const base of ['water_island', 'water_rocks', 'water_wreck']) {
    assert.equal(BASES[base].open, true);
    const s = newGame('isle-' + base);
    assert.ok(canPlace(s, { base }, 1, 0, 0), 'beside the hearth\'s grass, with a beach');
    s.tiles[key(1, 0)] = { id: 50, q: 1, r: 0, rot: 0, base };
    assert.ok(canPlace(s, { base: 'water' }, 2, 0, 0), 'beside more sea');
    assert.equal(groups(s, 'sea').length, 1);
  }
});

test('a flock earns beside a village or fields', () => {
  const { lay } = handGame('flock');
  // Beside the hearth (a village): 1 for the neighbour and the bonus.
  assert.equal(lay(1, 0, 'pasture')[0].pts, 1 + PASTURE_BONUS);
  // Beside a pasture and the hearth: 1 + 2 (the same land) and 1 + the bonus.
  assert.equal(lay(0, 1, 'pasture')[0].pts, 1 + 2 + 1 + PASTURE_BONUS);
  // A field laid beside a pasture earns the bonus too.
  assert.equal(lay(2, -1, 'field')[0].pts, 1 + PASTURE_BONUS);
});

test('a village of nine is walled: a gatehouse on a house, after its market', () => {
  const at = CIVIC.findIndex((c) => c.building === 'walls');
  assert.ok(at > CIVIC.findIndex((c) => c.building === 'market') && at < CIVIC.findIndex((c) => c.building === 'church'));
  const { s, lay, built } = handGame('walls');
  const ring = [[1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1], [1, -1], [2, -1], [2, 0]];
  let walls = null;
  for (const [q, r] of ring) {
    const ev = lay(q, r, 'village');
    if (builds(ev).includes('walls')) walls = ev;
  }
  assert.ok(walls, 'the ninth village tile raises the walls');
  assert.equal(built('walls'), 1);
  assert.equal(groups(s, 'village')[0].length, 9);
  assert.equal(walls.find((e) => e.building === 'walls').pts, BUILDINGS.walls.pts);
});

test('a village of three beside a coast builds a harbour on the coast, one per village', () => {
  const { s, lay, built } = handGame('port');
  // coast_A at rot 0: sea on edge 1. At (1,1), beside the village's (1,0), its sea faces away.
  lay(1, 0, 'village');
  assert.ok(HARBOUR_VILLAGE === 3);
  lay(1, 1, null, 'coast_A', 0);
  assert.equal(built('harbour'), 0, 'two village tiles are not enough');
  const ev = lay(0, -1, 'village');
  assert.ok(builds(ev).includes('harbour'));
  assert.equal(s.tiles[key(1, 1)].building, 'harbour');
  // Another coast by the same village (sea on edge 2, its beaches facing nothing): no second.
  lay(-1, 0, null, 'coast_A', 1);
  assert.equal(built('harbour'), 1, 'one harbour a village');
});

test('a lumbermill fells a forest tile, which grows back for renown, and it fells the next', () => {
  const { s, lay } = handGame('woods');
  lay(1, 0, 'forest');
  lay(1, -1, 'forest');
  const ev = lay(2, -1, 'forest');
  assert.ok(builds(ev).includes('lumbermill'));
  const mill = Object.values(s.tiles).find((t) => t.building === 'lumbermill');
  const felled = Object.values(s.tiles).filter((t) => t.cut !== undefined);
  assert.equal(felled.length, 1);
  assert.equal(felled[0].feature, 'forest');
  const first = felled[0];
  // Still a forest for the groups (the stumps are a look).
  assert.equal(groups(s, 'forest')[0].length, 3);
  // REGROW moves later it is back, and the mill takes another tile beside it if it has one.
  let regrow = null;
  const spots = [[-1, 0], [-1, 1], [0, 1], [-2, 1], [-2, 2], [-1, 2], [0, 2], [-3, 2], [-3, 3], [-2, 3], [-1, 3], [-4, 3], [-4, 4], [-3, 4]];
  for (let i = 0; i < REGROW && !regrow; i++) {
    const [q, r] = spots[i];
    const e = lay(q, r, 'meadow');
    regrow = e.find((x) => x.type === 'regrow');
  }
  assert.ok(regrow, 'it grows back');
  assert.equal(regrow.pts, REGROW_PTS);
  assert.equal(first.cut, undefined);
  const next = Object.values(s.tiles).filter((t) => t.cut !== undefined);
  assert.equal(next.length, 1, 'the mill fells the next');
  assert.ok(Math.max(Math.abs(next[0].q - mill.q), Math.abs(next[0].r - mill.r), Math.abs(next[0].q + next[0].r - mill.q - mill.r)) === 1);
});

test('ruins, dig sites and wrecks open an excavation, its kind from the ruins and their neighbours', () => {
  const { s, put } = handGame('digs');
  const ruin = put(3, 3, 'ruins', { v: 5 });
  const lone = digOf(s, ruin);
  assert.equal(lone.kind, ruinLayout(5) === 2 ? 'village' : 'villa');
  assert.equal(lone.seed, 'digs-3-3');
  put(4, 3, 'forest');
  put(3, 4, 'forest');
  assert.equal(digOf(s, ruin).kind, 'settlement');
  put(2, 3, 'village');
  assert.equal(digOf(s, ruin).kind, 'village');
  put(3, 2, null, { base: 'water' });
  assert.equal(digOf(s, ruin).kind, 'harbour');
  put(2, 4, 'marsh');
  assert.equal(digOf(s, ruin).kind, 'fen');
  // A dig site digs the ruins beside it.
  const site = put(4, 2, 'village', { building: 'digsite' });
  assert.equal(digOf(s, site).seed, 'digs-3-3');
  // A wreck digs itself; plain land digs nothing.
  const wreck = put(9, 9, null, { base: 'water_wreck' });
  assert.equal(digOf(s, wreck).kind, 'wreck');
  assert.equal(digOf(s, put(8, 8, 'forest')), null);
  for (const k of Object.keys(DIG_KINDS)) assert.ok(DIG_KINDS[k]);
  // The links: everything ArchaeoDig needs, and the way back.
  const u = new URL(digLink(s, ruin, 'https://ingmmo.com/opendorf/?mode=sandbox'));
  assert.equal(u.origin + u.pathname, 'https://ingmmo.com/archaeodig/');
  assert.equal(u.searchParams.get('from'), 'opendorf');
  assert.equal(u.searchParams.get('site'), 'fen');
  assert.equal(u.searchParams.get('seed'), 'digs-3-3');
  assert.equal(u.searchParams.get('realm'), 'digs');
  assert.equal(u.searchParams.get('realmName'), realmName(s));
  assert.equal(u.searchParams.get('back'), 'https://ingmmo.com/opendorf/?mode=sandbox');
  assert.match(u.searchParams.get('name'), /^Fen site \(3, 3\)$/);
  assert.equal(new URL(digLink(s, ruin)).searchParams.has('back'), false, 'no way back on Wavedash');
  const m = new URL(museumLink(s, 'https://ingmmo.com/opendorf/'));
  assert.equal(m.origin + m.pathname, 'https://ingmmo.com/wunderkammer/');
  assert.equal(m.searchParams.get('realm'), 'digs');
  assert.equal(m.searchParams.get('from'), 'opendorf');
});

test('the same ruin always looks the same and digs the same history', () => {
  for (const v of [0, 1, 7, 123456, 999999]) {
    assert.equal(ruinLayout(v), ruinLayout(v));
    assert.ok(ruinLayout(v) >= 0 && ruinLayout(v) < 4);
  }
  const counts = [0, 0, 0, 0];
  for (let v = 0; v < 4000; v++) counts[ruinLayout(v)]++;
  assert.ok(counts.every((n) => n > 700), `every layout turns up: ${counts}`);
});
