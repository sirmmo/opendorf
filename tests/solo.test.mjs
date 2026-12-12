// Solo OpenDorf must play the same from one version to the next unless its rules are changed on
// purpose: the same seeds deal the same tiles, the same moves score the same, and old saves go on
// as they would have.
//
// tests/fixtures/solo-before-multiplayer.json was recorded before playing together came in, and
// its games matched until the shore rules changed which tiles may touch (a coast's water side
// meets only water, the open sea takes land and rivers, a marsh may lie beside a marsh): since a
// draw throws back a tile with nowhere to go, and the players pick from the legal spots, three of
// its five games now deal or play otherwise. tests/fixtures/solo-games.json holds the same games
// recorded with the shore rules, and recorded again when new tiles came into the bag (pastures,
// islands, reefs and wrecks) and new buildings into the realm (town walls, harbours, the woods
// felled and grown back): a new bag deals every seed otherwise. They were recorded once more when
// mixed tiles (a village beside a wood or its fields) came into the bag, taking a little of the
// forest's, the fields' and the village's share: with the bag as it was, the rules with mixed
// tiles play these games exactly as before (no tile of theirs is mixed), so only the deal moved.
// tools/record-solo.mjs records them. The save in the old file is still played on from where it
// was saved, to the end recorded with it there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { newGame, place, discard } from '../js/rules.js';
import { firstMove, greedyMove, playSolo, hashJSON } from './play.mjs';

const before = JSON.parse(readFileSync(new URL('./fixtures/solo-before-multiplayer.json', import.meta.url)));
const recorded = JSON.parse(readFileSync(new URL('./fixtures/solo-games.json', import.meta.url)));
const players = { first: firstMove, greedy: greedyMove };

test('the recorded games are the same seeds and players as before playing together', () => {
  assert.deepEqual(recorded.games.map((g) => [g.seed, g.player]), before.games.map((g) => [g.seed, g.player]));
});

for (const g of recorded.games) {
  test(`solo realm "${g.seed}" deals, plays and scores as recorded`, () => {
    const s = newGame(g.seed);
    assert.equal(hashJSON(s), g.dealt, 'the same deal');
    const moves = playSolo(s, players[g.player]);
    assert.equal(moves.length, g.moves);
    assert.equal(s.score, g.score);
    assert.equal(s.turn, g.turn);
    assert.equal(s.supply, g.supply);
    assert.deepEqual(s.stats, g.stats);
    assert.equal(hashJSON(s), g.final, 'the same realm, to the last field');
    for (const k of ['players', 'play', 'current', 'moved']) assert.ok(!(k in s), `no ${k} in a solo realm`);
    for (const t of Object.values(s.tiles)) assert.ok(!('by' in t), 'no banners in a solo realm');
  });
}

test('a solo save from before goes on to the same end', () => {
  // It was saved before playing together came in; it loads and plays on to its end, the end the
  // rules as they are now give it (recorded in solo-games.json).
  const s = structuredClone(before.save.state);
  playSolo(s, players[before.save.player]);
  assert.ok(s.over);
  assert.equal(s.score, recorded.save.score);
  assert.equal(hashJSON(s), recorded.save.final);
});

// The tray never stalls: a tile with nowhere to go is thrown away and the game goes on, and with
// the carts throwing back a tile that fits nowhere when they deal it, that stays rare. Measured
// with tools/stalls.mjs over 60 greedy games: 2 tiles thrown away for want of a spot with the
// rules before the shore rules (both marsh), 1 with them (a marsh); over these 30 first-spot
// games, 0 before and 1 after. The bound leaves room for chance, not for a rule that strands a
// kind of tile.
test('the tray never stalls: a tile that fits nowhere is rare, and throwing it away goes on', () => {
  let turns = 0;
  let stuck = 0;
  for (let g = 0; g < 30; g++) {
    const s = newGame('stall-' + g);
    for (let i = 0; i < 400 && !s.over; i++) {
      turns++;
      const m = firstMove(s);
      if (m.op === 'discard') {
        stuck++;
        const before = s.turn;
        assert.ok(discard(s));
        assert.equal(s.turn, before + 1);
      } else assert.ok(place(s, m.q, m.r, m.rot));
    }
    assert.ok(s.over, 'every realm comes to its end');
  }
  assert.ok(stuck / turns < 0.005, `${stuck} of ${turns} turns had a tile that fits nowhere`);
});
