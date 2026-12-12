// Plays greedy games and prints how long they last and what gets built, then the means over all
// of them: renown, moves, discards, charters, buildings, and the size of the biggest forest,
// farmland and village at the end (and how many mixed tiles were laid).
//
//   node tools/balance.mjs [seeds...]      (default: seeds 1 to 6)
//   node tools/balance.mjs -n 30           (seeds 1 to 30, the summary only)
import { newGame, place, discard, preview, legalSpots, largest } from '../js/rules.js';

let args = process.argv.slice(2);
let quiet = false;
if (args[0] === '-n') {
  args = Array.from({ length: Number(args[1] || 30) }, (_, i) => String(i + 1));
  quiet = true;
}
const seeds = args.length ? args : ['1', '2', '3', '4', '5', '6'];
const sum = { turns: 0, score: 0, discards: 0, charters: 0, built: 0, mixed: 0, mixedMin: Infinity, mixedMax: 0, forest: 0, field: 0, village: 0 };
for (const seed of seeds) {
  const s = newGame(seed);
  const built = {};
  while (!s.over) {
    const spots = legalSpots(s, s.queue[0]);
    if (!spots.length) { discard(s); continue; }
    let best = null;
    for (const c of spots.slice(0, 10)) for (const rot of c.rots) {
      const p = preview(s, c.q, c.r, rot);
      if (!best || p.pts > best.pts) best = { ...c, rot, pts: p.pts };
    }
    for (const e of place(s, best.q, best.r, best.rot)) if (e.type === 'build') built[e.building] = (built[e.building] || 0) + 1;
  }
  sum.turns += s.turn;
  sum.score += s.score;
  sum.discards += s.stats.discarded;
  sum.charters += s.stats.charters;
  sum.built += s.stats.built;
  const mixed = Object.values(s.tiles).filter((t) => t.mix).length;
  sum.mixed += mixed;
  sum.mixedMin = Math.min(sum.mixedMin, mixed);
  sum.mixedMax = Math.max(sum.mixedMax, mixed);
  for (const k of ['forest', 'field', 'village']) sum[k] += largest(s, k);
  if (!quiet) console.log(`seed ${seed}: turns ${s.turn} score ${s.score} discards ${s.stats.discarded} charters ${s.stats.charters}`, JSON.stringify(built));
}
const m = (k) => (sum[k] / seeds.length).toFixed(1);
console.log(`mean over ${seeds.length} games: renown ${m('score')}, moves ${m('turns')}, discards ${m('discards')}, charters ${m('charters')}, buildings ${m('built')}, mixed tiles laid ${m('mixed')} (${sum.mixedMin} to ${sum.mixedMax}); biggest forest ${m('forest')}, farmland ${m('field')}, village ${m('village')}`);
