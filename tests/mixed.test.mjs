// Mixed tiles: a village beside a wood or beside its fields, the six sides split into two runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  newGame, place, discard, preview, legalSpots, canPlace, groups, largest, key, featureAt, hasFeature, choose,
  isTileKind, sameKind, charterProgress, privateProgress, fingerprint, command,
} from '../js/rules.js';
import { BAG, PALETTE, MIXES, SPLITS, tileName } from '../js/tiles.js';
import { toGeoJSON } from '../js/geojson.js';
import { saveGame } from '../js/saves.js';

// A game laid by hand (as in lands.test.mjs): `lay` goes through `place`, `put` skips the rules.
function handGame(seed = 'mixed') {
  const s = newGame(seed);
  s.charters = [];
  const lay = (q, r, kind, rot = 0) => {
    s.queue = [{ base: 'grass', v: 1, ...kind }];
    s.supply = 99;
    const ev = place(s, q, r, rot);
    assert.ok(ev, `lay ${JSON.stringify(kind)} at ${q},${r}`);
    return ev;
  };
  const put = (q, r, kind, rot = 0) => {
    const t = { id: s.nextId++, q, r, rot, base: 'grass', v: 1, ...kind };
    s.tiles[key(q, r)] = t;
    return t;
  };
  return { s, lay, put };
}
const VF = (split) => ({ feature: 'village', mix: 'forest', split });
const VC = (split) => ({ feature: 'village', mix: 'field', split });
const groupOf = (s, kind, q, r) => groups(s, kind).find((g) => g.includes(key(q, r))) || [];
const builds = (ev) => ev.filter((e) => e.type === 'build').map((e) => e.building);

test('a mixed tile shows the village on its own first sides and its other land on the rest, turning with it', () => {
  const t = { base: 'grass', ...VF(2), rot: 0 };
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => featureAt(t, k)), ['village', 'village', 'forest', 'forest', 'forest', 'forest']);
  t.rot = 3;
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => featureAt(t, k)), ['forest', 'forest', 'forest', 'village', 'village', 'forest']);
  assert.ok(hasFeature(t, 'village') && hasFeature(t, 'forest') && !hasFeature(t, 'field'));
  // A plain tile (and every tile of an old save) has its one land on all six sides.
  const old = { base: 'grass', feature: 'forest', rot: 4 };
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((k) => featureAt(old, k)), Array(6).fill('forest'));
  assert.equal(featureAt({ base: 'road_A', rot: 0 }, 0), null);
});

test('a mixed tile adds one to the village beside it and one to the wood beside it', () => {
  const { s, lay, put } = handGame();
  put(2, 0, { feature: 'forest' });
  // Village on its world side 3 (towards the hearth), forest on the rest (side 0 towards the wood).
  const ev = lay(1, 0, VF(1), 3);
  assert.deepEqual(groupOf(s, 'village', 0, 0).sort(), [key(0, 0), key(1, 0)].sort());
  assert.deepEqual(groupOf(s, 'forest', 2, 0).sort(), [key(1, 0), key(2, 0)].sort());
  assert.equal(largest(s, 'village'), 2);
  assert.equal(largest(s, 'forest'), 2);
  // Renown: each neighbour +1, and +2 for each join of the same land (village to village,
  // forest to forest).
  assert.equal(ev.find((e) => e.type === 'place').pts, 6);
});

test('lands join only where the touching sides match: a forest side against a village does not', () => {
  const { s, lay, put } = handGame();
  put(2, 0, { feature: 'forest' });
  // Turned the wrong way: its village side faces the wood, a forest side faces the hearth.
  const ev = lay(1, 0, VF(1), 0);
  assert.equal(groupOf(s, 'village', 0, 0).length, 1);
  assert.equal(groupOf(s, 'village', 1, 0).length, 1);
  assert.equal(groupOf(s, 'forest', 2, 0).length, 1);
  assert.equal(ev.find((e) => e.type === 'place').pts, 2, 'only +1 a neighbour');
});

test('features never restrict placement: a plain forest beside a plain village is legal and scores as before', () => {
  const { s } = handGame();
  for (let rot = 0; rot < 6; rot++) {
    assert.ok(canPlace(s, { base: 'grass', feature: 'forest' }, 1, 0, rot));
    assert.ok(canPlace(s, { base: 'grass', ...VF(2) }, 1, 0, rot));
    assert.ok(canPlace(s, { base: 'grass', ...VC(3) }, 1, 0, rot));
  }
  s.queue = [{ base: 'grass', feature: 'forest', v: 1 }];
  const ev = place(s, 1, 0, 0);
  assert.equal(ev.find((e) => e.type === 'place').pts, 1);
  assert.equal(largest(s, 'village'), 1);
  assert.equal(largest(s, 'forest'), 1);
  // And the preview of a mixed tile changes with its turn (its sides decide what it joins).
  const s2 = handGame().s;
  s2.queue = [{ base: 'grass', v: 1, ...VF(3) }];
  const pts = [0, 1, 2, 3, 4, 5].map((rot) => preview(s2, 1, 0, rot).pts);
  assert.equal(Math.max(...pts), 3);
  assert.equal(Math.min(...pts), 1);
});

test('one run of a mixed tile can join two woods into one', () => {
  const { s, lay, put } = handGame();
  put(2, 0, { feature: 'forest' });
  put(0, 1, { feature: 'forest' });
  assert.equal(groups(s, 'forest').length, 2);
  // Forest on world sides 4, 5, 0, 1, 2: touching both woods (sides 0 and 2).
  const ev = lay(1, 0, VF(1), 3);
  assert.equal(groups(s, 'forest').length, 1);
  assert.equal(largest(s, 'forest'), 3);
  // A wood of three feeds a lumbermill, and a mixed tile's own houses stand beside its wood.
  assert.deepEqual(builds(ev), ['lumbermill']);
  assert.equal(s.tiles[key(1, 0)].building, 'lumbermill');
});

test('mixed tiles count towards a village\'s buildings, which prefer its whole houses', () => {
  const { s, lay, put } = handGame();
  put(-1, 0, { feature: 'village' });
  const ev = lay(1, 0, VC(2), 2); // village on world sides 2, 3: side 3 faces the hearth
  assert.equal(largest(s, 'village'), 3);
  assert.deepEqual(builds(ev), ['well']);
  const well = Object.values(s.tiles).find((t) => t.building === 'well');
  assert.ok(!well.mix, 'the well stands on a whole village tile');
  // Fields beside fields: a mixed tile's field run joins the fields next to it.
  put(2, 0, { feature: 'field' });
  put(3, 0, { feature: 'field' });
  assert.equal(groupOf(s, 'field', 3, 0).length, 3);
});

test('a lumbermill fells only whole forest tiles, never a mixed tile\'s wood', () => {
  const { s, lay, put } = handGame();
  put(1, 0, VF(1), 3); // forest on 4, 5, 0, 1, 2
  put(2, 0, VF(1), 0); // forest on 1..5 (side 3 towards 1,0)
  const ev = lay(1, 1, VF(1), 0); // forest on 1..5 (side 4 towards 1,0)
  assert.equal(largest(s, 'forest'), 3);
  assert.deepEqual(builds(ev), ['lumbermill']);
  assert.ok(Object.values(s.tiles).every((t) => t.cut === undefined), 'nothing felled');
});

test('charters count mixed tiles: a forest of N, fields side by side, a private charter\'s tiles', () => {
  const { s, put } = handGame();
  put(2, 0, { feature: 'forest' });
  put(3, 0, { feature: 'forest' });
  put(1, 0, VF(1), 3, { by: 0 });
  assert.equal(charterProgress(s, { kind: 'forest', n: 3 }), 3);
  assert.equal(charterProgress(s, { kind: 'village', n: 2 }), 2);
  s.tiles[key(1, 0)].by = 0;
  assert.equal(privateProgress(s, 0, { kind: 'forest' }), 1);
  assert.equal(privateProgress(s, 0, { kind: 'village' }), 1);
  assert.equal(privateProgress(s, 0, { kind: 'field' }), 0);
});

test('the mixed tiles are in the bag (rarely), the palette and the names', () => {
  const total = BAG.reduce((a, b) => a + b.w, 0);
  const mixed = BAG.filter((b) => b.mix);
  assert.equal(mixed.length, 6);
  const share = mixed.reduce((a, b) => a + b.w, 0) / total;
  assert.ok(share > 1 / 40 && share < 1 / 30, `about one tile in 35 (${(1 / share).toFixed(1)})`);
  for (const [feature, mixes] of Object.entries(MIXES)) {
    for (const mix of mixes) {
      for (const split of SPLITS) {
        const kind = { base: 'grass', feature, mix, split };
        assert.ok(isTileKind(kind));
        assert.ok(PALETTE.some((p) => sameKind(p, kind)));
      }
    }
  }
  assert.equal(tileName({ base: 'grass', ...VF(1) }), 'Village and forest, houses on 1 side');
  assert.equal(tileName({ base: 'grass', ...VC(3) }), 'Village and fields, houses on 3 sides');
  const names = PALETTE.filter((p) => p.group === 'land').map(tileName);
  assert.equal(new Set(names).size, names.length, 'every land tile has its own name');
  for (const bad of [{ base: 'grass', feature: 'forest', mix: 'village', split: 1 }, { base: 'grass', ...VF(4) },
    { base: 'grass', ...VF(0) }, { base: 'road_A', ...VF(2) }, { base: 'grass', feature: 'village', mix: 'marsh', split: 2 }]) {
    assert.ok(!isTileKind(bad), JSON.stringify(bad));
  }
});

test('the sandbox deals every mixed tile, and keeps it chosen', () => {
  const s = newGame('mixed-sandbox', { mode: 'sandbox' });
  assert.ok(choose(s, { base: 'grass', ...VC(2) }));
  assert.deepEqual([s.queue[0].feature, s.queue[0].mix, s.queue[0].split], ['village', 'field', 2]);
  assert.ok(place(s, 1, 0, 0));
  assert.equal(s.queue[0].mix, 'field');
  assert.ok(choose(s, { base: 'grass', ...VC(3) }));
  assert.equal(s.queue[0].split, 3);
  assert.equal(choose(s, { base: 'grass', ...VC(5) }), null);
});

// Plays greedily, the best preview among the first spots.
function greedy(s, limit = 400) {
  for (let i = 0; i < limit && !s.over; i++) {
    const spots = legalSpots(s, s.queue[0]);
    if (!spots.length) { discard(s); continue; }
    let best = null;
    for (const c of spots.slice(0, 6)) for (const rot of c.rots) {
      const p = preview(s, c.q, c.r, rot);
      if (!best || p.pts > best.pts) best = { ...c, rot, pts: p.pts };
    }
    place(s, best.q, best.r, best.rot);
  }
  return s;
}

test('a realm with mixed tiles plays the same every time, and through a save', () => {
  // A seed that deals mixed tiles.
  let seed = null;
  for (let i = 0; i < 40 && !seed; i++) {
    const s = greedy(newGame('mix-' + i), 30);
    if (Object.values(s.tiles).some((t) => t.mix)) seed = 'mix-' + i;
  }
  assert.ok(seed, 'some seed deals a mixed tile early');
  const a = greedy(newGame(seed));
  const b = greedy(newGame(seed));
  assert.deepEqual(a, b);
  assert.equal(fingerprint(a), fingerprint(b));
  // Saved halfway (as JSON) and played on, it ends the same.
  const c = greedy(newGame(seed), 30);
  const d = greedy(JSON.parse(JSON.stringify(c)));
  assert.equal(fingerprint(d), fingerprint(a));
});

test('online moves with mixed tiles replay the same in every browser', () => {
  const players = [{ name: 'A', color: 'blue', seat: 0 }, { name: 'B', color: 'red', seat: 1 }];
  const log = [];
  // The first tiles in hand are mixed (in both browsers), so the game surely has some.
  const deal = (g) => { g.queue[0] = { base: 'grass', v: 5, ...VF(2) }; g.queue[1] = { base: 'grass', v: 6, ...VC(1) }; return g; };
  const host = deal(newGame('mix-online', { players, play: 'rival' }));
  for (let i = 0; i < 60 && !host.over; i++) {
    const spots = legalSpots(host, host.queue[0]);
    const m = spots.length
      ? { op: 'lay', q: spots[0].q, r: spots[0].r, rot: spots[0].rots[i % spots[0].rots.length], faction: host.players[host.current].seat }
      : { op: 'discard', faction: host.players[host.current].seat };
    assert.ok(command(host, m), JSON.stringify(m));
    log.push(m);
    if (host.over) break;
    assert.ok(command(host, { op: 'step' }));
    log.push({ op: 'step' });
  }
  assert.ok(Object.values(host.tiles).filter((t) => t.mix).length >= 2);
  const guest = deal(newGame('mix-online', { players, play: 'rival' }));
  for (const m of log) command(guest, m);
  assert.equal(fingerprint(guest), fingerprint(host));
});

test('the map gives a mixed tile\'s parts to its village and its wood', () => {
  const { s, lay, put } = handGame();
  put(2, 0, { feature: 'forest' });
  lay(1, 0, VF(2), 3); // village on world sides 3 and 4
  const geo = toGeoJSON(s);
  const tile = geo.features.find((f) => f.properties.layer === 'tile' && f.properties.q === 1 && f.properties.r === 0);
  assert.equal(tile.properties.feature, 'village');
  assert.equal(tile.properties.feature2, 'forest');
  assert.deepEqual(tile.properties.sides, ['forest', 'forest', 'forest', 'village', 'village', 'forest']);
  const area = (kind) => geo.features.filter((f) => f.properties.layer === 'area' && f.properties.kind === kind);
  assert.equal(area('village').length, 1);
  assert.equal(area('village')[0].properties.tiles, 2);
  assert.equal(area('forest')[0].properties.tiles, 2);
  // Each takes only its part: the village a third of the mixed tile, the wood the rest.
  const ringArea = (ring) => Math.abs(ring.slice(1).reduce((a, p, i) => a + ring[i][0] * p[1] - p[0] * ring[i][1], 0) / 2);
  const polyArea = (g) => (g.type === 'Polygon' ? ringArea(g.coordinates[0]) : g.coordinates.reduce((a, p) => a + ringArea(p[0]), 0));
  const hex = ringArea(tile.geometry.coordinates[0]);
  assert.ok(Math.abs(polyArea(area('village')[0].geometry) / hex - (1 + 1 / 3)) < 0.01);
  assert.ok(Math.abs(polyArea(area('forest')[0].geometry) / hex - (1 + 2 / 3)) < 0.01);
});

test('the Animations switch is the view\'s alone: the rules, saves and map never see it', () => {
  for (const f of ['rules.js', 'tiles.js', 'saves.js', 'geojson.js', 'geo.js']) {
    const src = readFileSync(new URL(`../js/${f}`, import.meta.url), 'utf8');
    assert.ok(!/from '\.\/view\.js'|from 'three'|opendorf\.motion|prefers-reduced-motion/.test(src), f);
  }
  // A game saves the same whatever the switch says.
  const s = greedy(newGame('motion'), 20);
  const saved = (motion) => {
    const m = new Map([['opendorf.motion', motion]]);
    saveGame({ get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v) }, s, null);
    return m.get('opendorf.save');
  };
  assert.equal(saved('on'), saved('off'));
});
