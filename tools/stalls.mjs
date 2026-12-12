// How often each kind of tile has nowhere to go. Plays greedy solo games (as tools/balance.mjs)
// and, before every move, asks for every kind in the bag whether it has a legal spot on the
// board as it stands. Prints, per kind, the share of turns it had none, and how many times the
// tile in hand had none and had to be thrown away; then the mean renown and what got built.
//
//   node tools/stalls.mjs [games=40]
import { newGame, place, discard, preview, legalSpots } from '../js/rules.js';
import { BAG } from '../js/tiles.js';

const games = Number(process.argv[2] || 40);
const name = (k) => (k.mix ? `${k.feature}+${k.mix}/${k.split}` : k.feature || k.base);
const kinds = [...new Map(BAG.map((k) => [name(k), k])).values()];
const none = Object.fromEntries(kinds.map((k) => [name(k), 0]));
const forced = {};
let turns = 0;
let laid = 0;
let discards = 0;
let score = 0;
const built = {};
for (let g = 0; g < games; g++) {
  const s = newGame('stall-' + g);
  for (let i = 0; i < 400 && !s.over; i++) {
    turns++;
    for (const k of kinds) if (!legalSpots(s, { base: k.base, feature: k.feature }).length) none[name(k)]++;
    const spots = legalSpots(s, s.queue[0]);
    if (!spots.length) {
      forced[name(s.queue[0])] = (forced[name(s.queue[0])] || 0) + 1;
      discards++;
      discard(s);
      continue;
    }
    let best = null;
    for (const c of spots.slice(0, 8)) for (const rot of c.rots) {
      const p = preview(s, c.q, c.r, rot);
      if (!best || p.pts > best.pts) best = { ...c, rot, pts: p.pts };
    }
    for (const e of place(s, best.q, best.r, best.rot)) if (e.type === 'build') built[e.building] = (built[e.building] || 0) + 1;
    laid++;
  }
  score += s.score;
}
console.log(`${games} games, ${turns} turns, ${laid} laid, ${discards} thrown away for want of a spot`);
console.log(`renown ${(score / games).toFixed(1)} a game; built ${Object.entries(built).sort().map(([b, n]) => `${b} ${n}`).join(', ')}`);
console.log('kind'.padEnd(20), 'no spot', 'thrown away');
for (const k of kinds) {
  const n = name(k);
  console.log(n.padEnd(20), ((100 * none[n]) / turns).toFixed(1).padStart(6) + '%', String(forced[n] || 0).padStart(6));
}
