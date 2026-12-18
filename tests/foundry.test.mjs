// Export to Foundry: the realm as a scene description on Foundry's hex grid (js/foundry.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { toFoundryScene, hexFrame, frameInGame, HEX_METRES } from '../js/foundry.js';
import { sceneCode, readSceneCode } from '../js/ofm-scene.js';
import { newGame, key } from '../js/rules.js';
import { playSolo, greedyMove } from './play.mjs';

const fixture = JSON.parse(readFileSync(new URL('./fixtures/solo-before-multiplayer.json', import.meta.url), 'utf8'));
const saved = fixture.save.state;

const SQ3 = Math.sqrt(3);
// Foundry's "hexagonal rows, even" grid: the centre of row i, column j, in grid units.
const foundryCentre = (i, j) => [j + 0.5 - (i % 2 ? 0.5 : 0), 1 / SQ3 + i * (SQ3 / 2)];

test('every tile sits on a hex of Foundry\'s even-rows grid', () => {
  const tiles = Object.values(saved.tiles);
  const F = hexFrame(tiles);
  for (const t of tiles) {
    const [x, y] = F.at([2 * t.q + t.r, SQ3 * t.r]);
    const i = t.r - F.r0;
    const j = Math.round(x - 0.5 + (i % 2 ? 0.5 : 0));
    const [fx, fy] = foundryCentre(i, j);
    assert.ok(Math.abs(fx - x) < 1e-3 && Math.abs(fy - y) < 1e-3, `tile ${t.q},${t.r} at ${x},${y}, Foundry ${fx},${fy}`);
    assert.ok(x - 0.5 >= 0 && y - 1 / SQ3 >= 0 && x + 0.5 <= F.size[0] && y + 1 / SQ3 <= F.size[1] + 1e-6, 'inside the scene');
  }
});

test('the scene: hex grid, 100 m a hex, a hexagon of land a tile', () => {
  const d = toFoundryScene(saved, { title: 'Fixture' });
  assert.equal(d.format, 'ofm-scene/1');
  assert.equal(d.source, 'opendorf');
  assert.deepEqual(d.grid, { type: 'hex-even-r', distance: HEX_METRES, units: 'm' });
  assert.ok(d.floors.length >= Object.keys(saved.tiles).length);
  assert.ok(d.notes.length > 0 && d.lights.length > 0, 'the village is lit');
  for (const w of d.walls) assert.ok(['wall', 'door', 'water'].includes(w.kind));
});

test('a walled town: walls round it with a gate where a road comes up', () => {
  // A village of three tiles, one with its walls, a road tile beside it.
  const T = (q, r, extra) => ({ id: q * 10 + r, q, r, rot: 0, base: 'grass', v: 1, ...extra });
  const tiles = [T(0, 0, { feature: 'village', building: 'walls' }), T(1, 0, { feature: 'village' }), T(0, 1, { feature: 'village' }), { ...T(-1, 0, {}), base: 'road_A' }];
  const state = { seed: 'town', tiles: Object.fromEntries(tiles.map((t) => [key(t.q, t.r), t])) };
  const d = toFoundryScene(state);
  const walls = d.walls.filter((w) => w.kind === 'wall');
  const gates = d.walls.filter((w) => w.kind === 'door');
  assert.equal(gates.length, 1, 'one gate, towards the road');
  assert.ok(walls.length >= 6);
  // the gate is on the west side of tile (0, 0): x between the two west corners
  const F = hexFrame(tiles);
  const [cx] = F.at([0, 0]);
  assert.ok(Math.abs((gates[0].c[0] + gates[0].c[2]) / 2 - (cx - 0.5)) < 1e-3);
});

test('the sea: water\'s edge stops feet, and the coast wedges are sea', () => {
  const T = (q, r, extra) => ({ id: q * 10 + r + 50, q, r, rot: 0, base: 'grass', v: 1, ...extra });
  const tiles = [T(0, 0, {}), T(1, 0, { base: 'water' })];
  const state = { seed: 'sea', tiles: Object.fromEntries(tiles.map((t) => [key(t.q, t.r), t])) };
  const d = toFoundryScene(state);
  assert.equal(d.walls.filter((w) => w.kind === 'water').length, 1);
  assert.ok(d.floors.some((f) => f.role === 'sea'));
});

test('a played realm goes through a share code, and frames the game\'s own picture', async () => {
  const s = newGame('foundry-dorf');
  playSolo(s, (x) => greedyMove(x, 2), 60);
  const d = toFoundryScene(s);
  const code = await sceneCode(d);
  assert.ok(code.length < 20000);
  assert.deepEqual(await readSceneCode(code), JSON.parse(JSON.stringify(d)));
  const f = frameInGame(d, Object.values(s.tiles));
  assert.ok(Math.abs(f.width - 2 * d.size[0]) < 1e-9 && Math.abs(f.height - 2 * d.size[1]) < 1e-9);
});
