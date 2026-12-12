// Records tests/fixtures/solo-games.json again: the games of solo-before-multiplayer.json (same
// seeds, same players) as the rules play them now, and the old save played on to its end. Run it
// only when the rules or the bag change on purpose, and say why in `recorded`.
//
//   node tools/record-solo.mjs "why"
import { readFileSync, writeFileSync } from 'node:fs';
import { newGame } from '../js/rules.js';
import { firstMove, greedyMove, playSolo, hashJSON } from '../tests/play.mjs';

const dir = new URL('../tests/fixtures/', import.meta.url);
const before = JSON.parse(readFileSync(new URL('solo-before-multiplayer.json', dir)));
const players = { first: firstMove, greedy: greedyMove };
const games = before.games.map(({ seed, player }) => {
  const s = newGame(seed);
  const dealt = hashJSON(s);
  const moves = playSolo(s, players[player]).length;
  return { seed, player, dealt, moves, score: s.score, turn: s.turn, supply: s.supply, stats: s.stats, final: hashJSON(s) };
});
const save = structuredClone(before.save.state);
playSolo(save, players[before.save.player]);
const out = { recorded: process.argv[2] || '', games, save: { score: save.score, final: hashJSON(save) } };
writeFileSync(new URL('solo-games.json', dir), JSON.stringify(out, null, 1) + '\n');
console.log(games.map((g) => `${g.seed}: ${g.moves} moves, ${g.score}`).join('\n'), `\nsave: ${out.save.score}`);
