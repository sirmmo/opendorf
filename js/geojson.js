// The realm as GeoJSON: one polygon per tile, merged areas for each forest, field, village,
// mountain range, ruins, hills, marsh and sea, road and river networks as lines, buildings as
// points, camps and the dungeon mouth as sites, and the outline of the whole realm.
//
// Game (0, 0) is placed at `origin` ([lon, lat], default 0, 0) and one game unit is
// `metersPerUnit` metres (default 50, so a tile is 100 m across).

import { BASES, BUILDINGS, CAMPS } from './tiles.js';
import { DIRS, dungeonLink, innLink, digLink, digOf, mineLink, museumLink, edgeAt, featureAt, groups, key } from './rules.js';
import { projector, dissolve, polygonGeometry, feature } from './geo.js';

const SQ3 = Math.sqrt(3);
const R = 2 / SQ3; // corner radius of a tile (flats are 1 from the centre)

const center = (t) => [2 * t.q + t.r, SQ3 * t.r];

function hexRing(t) {
  const [cx, cz] = center(t);
  const ring = [];
  for (let c = 0; c < 6; c++) {
    const a = (c * Math.PI) / 3 + Math.PI / 6;
    ring.push([cx + Math.cos(a) * R, cz + Math.sin(a) * R]);
  }
  ring.push(ring[0]);
  return ring;
}

// A mixed tile's part for one of its lands: from its middle out to the corners of the sides
// that land holds (the village on the tile's own sides 0 to split-1, its other land on the rest).
function partRing(t, land) {
  const [cx, cz] = center(t);
  const village = land === t.feature;
  // World side k runs from corner k-1 to corner k.
  const first = village ? t.rot - 1 : t.rot + t.split - 1;
  const count = village ? t.split : 6 - t.split;
  const ring = [[cx, cz]];
  for (let i = 0; i <= count; i++) {
    const c = first + i;
    const a = (c * Math.PI) / 3 + Math.PI / 6;
    ring.push([cx + Math.cos(a) * R, cz + Math.sin(a) * R]);
  }
  ring.push([cx, cz]);
  return ring;
}

function edgeMid(t, k) {
  const [cx, cz] = center(t);
  const a = (k * Math.PI) / 3;
  return [cx + Math.cos(a), cz + Math.sin(a)];
}

export function toGeoJSON(state, { origin = [0, 0], metersPerUnit = 50 } = {}) {
  const project = projector(origin, metersPerUnit);
  const tiles = Object.values(state.tiles);
  const features = [];

  features.push(feature(polygonGeometry(dissolve(tiles.map(hexRing)), project), {
    layer: 'realm', tiles: tiles.length, seed: state.seed, score: state.score,
  }));

  const areas = [
    ['forest', 'forest'], ['field', 'farmland'], ['village', 'village'], ['mountain', 'mountain'], ['ruins', 'ruins'],
    ['hills', 'hills'], ['marsh', 'wetland'], ['sea', 'sea'], ['pasture', 'pasture'],
  ];
  for (const [kind, name] of areas) {
    for (const g of groups(state, kind)) {
      // A mixed tile is in a village and in a wood (or fields): each takes its part of the tile.
      const rings = g.map((k) => (state.tiles[k].mix ? partRing(state.tiles[k], kind) : hexRing(state.tiles[k])));
      features.push(feature(polygonGeometry(dissolve(rings), project), { layer: 'area', kind: name, tiles: g.length }));
    }
  }

  for (const [kind, letter] of [['road', 'R'], ['river', 'W']]) {
    for (const g of groups(state, kind)) {
      const lines = [];
      for (const k of g) {
        const t = state.tiles[k];
        for (let e = 0; e < 6; e++) if (edgeAt(t, e) === letter) lines.push([center(t), edgeMid(t, e)].map(project));
      }
      features.push(feature({ type: 'MultiLineString', coordinates: lines }, { layer: kind === 'road' ? 'road' : 'waterway', tiles: g.length }));
    }
  }

  for (const t of tiles) {
    if (t.building) {
      features.push(feature({ type: 'Point', coordinates: project(center(t)) }, {
        layer: 'building', building: t.building, name: BUILDINGS[t.building].name, q: t.q, r: t.r,
        ...(t.building === 'tavern' ? { url: innLink(state, t) } : {}),
        ...(t.building === 'academy' ? { url: museumLink(state) } : {}),
        ...(t.building === 'digsite' && digLink(state, t) ? { url: digLink(state, t) } : {}),
        ...(t.building === 'mine' ? { url: mineLink(state, t) } : {}),
      }));
    } else if (t.feature === 'village') {
      features.push(feature({ type: 'Point', coordinates: project(center(t)) }, { layer: 'building', building: 'houses', name: 'Houses', q: t.q, r: t.r }));
    }
    // Places that are not buildings: camps in the wild and the way down to the dungeon.
    if (t.camp) {
      features.push(feature({ type: 'Point', coordinates: project(center(t)) }, {
        layer: 'site', site: t.camp === 'bandits' ? 'bandit_camp' : 'wolf_den', name: CAMPS[t.camp].name, q: t.q, r: t.r,
      }));
    }
    // What can be excavated: ruins and wrecks (a dig site's link is on the building).
    if ((t.feature === 'ruins' || t.base === 'water_wreck') && digLink(state, t)) {
      features.push(feature({ type: 'Point', coordinates: project(center(t)) }, {
        layer: 'site', site: t.base === 'water_wreck' ? 'wreck' : 'ruins', name: digOf(state, t).name, url: digLink(state, t), q: t.q, r: t.r,
      }));
    }
    if (t.dungeon) {
      features.push(feature({ type: 'Point', coordinates: project(center(t)) }, {
        layer: 'site', site: 'dungeon', name: 'Dungeon mouth', url: dungeonLink(state, t), q: t.q, r: t.r,
      }));
    }
  }

  for (const t of tiles) {
    const edges = [0, 1, 2, 3, 4, 5].map((k) => edgeAt(t, k)).join('');
    const neighbours = DIRS.filter(([dq, dr]) => state.tiles[key(t.q + dq, t.r + dr)]).length;
    features.push(feature(polygonGeometry([[hexRing(t)]], project), {
      layer: 'tile', q: t.q, r: t.r, base: t.base, model: BASES[t.base].model, rotation: t.rot * 60,
      edges, feature: t.feature || null, building: t.building || null,
      // A mixed tile: its second land, and the land on each side (edge 0 to 5, as `edges`).
      feature2: t.mix || null,
      ...(t.mix ? { sides: [0, 1, 2, 3, 4, 5].map((k) => featureAt(t, k)) } : {}), camp: t.camp || null, dungeon: !!t.dungeon,
      neighbours, order: t.id,
      // Played together: who laid it (a solo realm's tiles have no such property).
      ...(t.by !== undefined && state.players ? { laid_by: state.players[t.by]?.name ?? null } : {}),
    }));
  }

  return {
    type: 'FeatureCollection',
    name: `OpenDorf realm ${state.seed}`,
    opendorf: { seed: state.seed, turn: state.turn, score: state.score, origin, metersPerUnit, version: state.version },
    features,
  };
}
