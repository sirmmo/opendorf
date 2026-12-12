# OpenDorf

A calm tile-laying game for the browser. You grow a medieval realm one hex tile at a time:
lay forests, fields, villages, roads, rivers and coastline, and watch the houses put the land
around them to work.

**Play:** https://sirmmo.github.io/opendorf/

## Install it

OpenDorf installs as an app, in its own window with its own icon: in Chrome or Edge (Android,
Windows, macOS, Linux) choose *Install the app* in the menu (or on the first help sheet), or the
browser's install icon; on an iPhone or iPad, open it in Safari and tap Share › Add to Home Screen.
Once it has loaded it plays offline: your realm, the sandbox and games together on one device.
Online rooms need a connection to the game server (offline, the lobby says it cannot reach it), as
do collecting badges and the links to OpenDelve and OpenInn. A new version is picked up on the
next start with a connection.

## How it plays

1. **Lay tiles** next to your realm. Roads and rivers must carry on, and a beach must run on
   into more beach or open water (edges and corners both have to agree). A coast's water side
   meets only more water, but the open sea takes any land beside it, laying a beach along that
   side, and a river may flow into it through a river mouth. You see where the current tile fits, and
   how much renown it would earn, before you lay it.
2. **Houses put their land to work.** A house next to a forest becomes a lumbermill, next to
   fields a windmill, by a river a watermill, under a mountain a mine, by the sea a
   watchtower, below hills a **quarry**, by a marsh an **herb garden** and by pastures a **wool shed**. Each forest, field,
   river, hills and marsh feeds one workshop per three tiles, a sea one per four, and every
   mountain feeds its own mine.
3. **Villages grow.** Village tiles that touch form a village. Three of them dig a well, then
   come a tavern (5), a market (7), a church (10) and finally a castle (14). A village with a
   lumbermill and a mine also gets a blacksmith. Every building needs a free house to stand on,
   so workshops and town buildings compete for the same houses.
   - **Garrison.** A village with a blacksmith and a watchtower *within reach* raises
     **Barracks** (15); a village with Barracks and a market, an **Archery range** (20).
     Within reach means the watchtower stands in the village or within two tiles of one of
     its houses (a watchtower stands by the sea, often across a road from the village).
   - **Churchyard.** Once a village has its church, the free meadow beside the village nearest
     the church is laid out as its churchyard (+5, one per village).
4. **Hills, marsh and bridges.** Hills (about one tile in 26) are plain land, like forest or
   mountain. Marsh (about one in 42) may only be laid where it touches water: a neighbour
   carrying a river (fords and bridges too) or sea (open water or coast), or more marsh, so a
   marsh can spread inland from the water's edge. A marsh of
   six tiles draws a **Witch's hut** (+20, once per marsh), which stands on the marsh itself,
   on the marsh tile with the most marsh around it, so it never takes a house. A **bridge**
   (rare: about one tile in 260) carries a road square across a straight river: the road runs
   from edge 1 to edge 5, a crossing the two fords (which cross at 60 degrees) cannot make.
5. **The wild.** A big stretch of wild land with no village within two tiles may draw a camp:
   each forest tile laid in a forest of five or more gives it a one-in-three chance of a
   **Bandit camp**, each mountain tile in a range of three or more a chance of a **Wolf den**
   (decided by the realm's seed, one per forest or range). A camp keeps its land from feeding
   new workshops (no lumbermill from that forest, no mine from that range) until a watchtower
   or Barracks stands within two tiles of the land, which clears it: the camp packs up and goes
   (+15 renown, +2 tiles). Nothing already built is ever lost.
6. **The dungeon.** The first mountain range of three tiles in a realm opens a dungeon mouth
   on its flank. Click (or tap) it for the way down: it opens
   [OpenDelve](https://ingmmo.com/opendelve/) with a dungeon seeded by the realm and the tile
   (`?seed=<realm seed>-<q>-<r>`). In the same way, click (or tap) a village's **tavern** to run it
   as an inn: it opens [OpenInn](https://ingmmo.com/openinn/play/?game=village-inn)'s village inn, The Wheatsheaf, with an inn
   seeded by the realm and the tile. And click (or tap) a **mine**: *Work the mine in Argentiera ↗*
   opens [Argentiera](https://ingmmo.com/argentiera/), a historical mine-manager, in a new tab
   (`?from=opendorf&seed=<realm seed>-<q>-<r>&name=Mine (q, r)&realm=…&realmName=…&mountains=<n>&peaks=<n>&back=…`).
   The same mine always opens the same mountain; `mountains` counts the six tiles round the mine
   with mountain land and `peaks` those that are high peaks (a mountain with four or more
   mountains round it, drawn bare with snow on top): Argentiera makes a deeper, harder massif of
   more of them, and keeps the mine in its own save slot there.
7. **Ruins** of an older realm turn up now and then (about one tile in 30): broken arches,
   columns, walls and statues. A house next to ruins becomes a **dig site** (10): the first
   ruin tile feeds one, then every two more feed another. A village with a dig site and a
   tavern or a market founds an **Archaeological Society** (15), and a village with a Society
   and a church opens an **Academy** (25). A royal charter may ask you to *uncover ruins
   across N tiles* (one or two more, anywhere in the realm).
   - **Excavate them.** Click (or tap) ruins, a dig site or a shipwreck: *Excavate in
     ArchaeoDig ↗* opens [ArchaeoDig](https://ingmmo.com/archaeodig/) in a new tab, straight
     into a dig of that site (`?from=opendorf&site=<kind>&seed=<realm seed>-<q>-<r>&name=…&realm=…&realmName=…&back=…`;
     a dig site digs the ruins beside it). The same ruin always holds the same history. Its kind
     comes from the ruins and what lies round them: beside a marsh a waterlogged **fen** site,
     beside the sea an old **harbour**, beside a village or a road an old **hall** of a medieval
     settlement (`village`), among woods a prehistoric **settlement**, else the ruins' own look
     (columns and arches: a Roman **villa**; the corner of a hall: `village`); a wreck is a
     **wreck** on the shore, dug at low tide.
   - **The museum.** Click the **Academy**: *Open your museum in Wunderkammer ↗* opens
     [Wunderkammer](https://ingmmo.com/wunderkammer/) (`?from=opendorf&realm=…&realmName=…&back=…`),
     which offers the finds of this realm's digs for its storeroom, labelled with the realm's
     name. ArchaeoDig keeps them for it (`opendorf.finds` in the browser's storage): the three
     games share it on ingmmo.com. On Wavedash (another site) the links open the games on
     ingmmo.com all the same, without the way back: come back to the tab.
8. **Towns, flocks, harbours and the woods.**
   - A village of twelve is **walled** (+20, +4 tiles, after its church): a gatehouse on one of its houses,
     and walls round the whole village, towers at their corners and a gate where a road runs
     past. A village never loses its walls; tiles added later are walled with it.
   - **Pastures** (about one tile in 52) are fenced meadows with a flock: +1 more for each
     village or field beside them (and those for them), and like any land +2 for each pasture
     beside them. A house beside them becomes a **Wool shed** (10): the first at two pastures,
     then one more every three.
   - A village of three beside a coast tile builds a **Harbour** (+15, one per village) on that
     coast: a dock out over its water, and boats on the sea round it.
   - The sea has **islands**, **reefs** and **shipwrecks** (each about one tile in 175, wrecks one
     in 420): open sea in every way, and a wreck can be excavated (above).
   - A mountain with four mountains round it is a **high peak**, bare and snowy.
   - A **lumbermill** fells a forest tile beside it: stumps and logs, then saplings. Twelve
     moves later the woods have grown back (+2) and the mill fells the next.
9. **Mixed tiles.** Now and then (about one tile in 35, two or three a realm) a tile is half
   village: houses on one, two or three of its sides, and a wood or fields on the rest. A mixed tile
   is a whole tile of *both* its lands: it counts one towards the village it joins and one towards
   the wood (or the fields) it joins, for their size, their buildings and the royal charters, and
   its houses are houses like any others (a house beside its own wood is a fine lumbermill). It
   joins each land through the sides that show it, so turn it to face its village towards the
   village and its wood towards the wood; one run of sides can even join two woods into one.
   Tiles still go anywhere their edges fit: a plain forest beside a plain village is as legal as
   ever, and counts only for its own land. Town buildings go up on whole village tiles while there
   is one free, a lumbermill never fells a mixed tile's wood, and town walls run round the village's
   own sides, crossing a mixed tile between its houses and its wood.
10. **Royal charters** set three goals at a time (a forest of 8, a road across 6 tiles, a
   second windmill, a quarry…). While a camp stands, a charter may ask you to clear it.
11. **Tiles run out.** You start with 40. Every building and every charter brings more. When
   the last tile is laid, the realm is complete.
12. **Play together**, two to four of you, on one device or online: build one *shared realm*,
    or play *rival lords* on one map. See [Playing together](#playing-together).

Renown per tile: +1 for each neighbour, +2 for each neighbour with the same land (on a mixed tile,
where the sides that touch show the same land), +2 for each road or river joined, +1 for each
stretch of sea joined. Buildings and charters add their own.

**Animations.** The realm lives a little: windmill sails and watermill wheels turn, the
lumbermill's saw spins, smoke rises from chimneys and drifts with the wind, boats bob, banners
flutter, camp fires flicker, the witch's brew glows, sheep turn as they graze and the trees sway.
It is all for the eye (the rules never see it), only on the board (the tiles in hand, the
palette and the tile you hold stay still), and it pauses while the tab is hidden. Menu →
*Animations* switches it off and on; it starts off when the system asks for reduced motion. When
frames get slow it thins out by itself (fewer smoking chimneys, no swaying).

Every realm has a seed. The same seed always deals the same tiles, so you can share a realm
(menu → *Copy link to this realm*) or play *Today's realm*. The game saves itself after every
move; the last move can be undone.

**Sandbox.** Menu → *Sandbox (choose every tile)* opens a realm where you pick each tile
yourself from a palette of every tile there is: each kind of land (forest, field, village,
meadow, mountain, ruins, hills, marsh, pasture, the mixed village-and-forest and village-and-fields
tiles with houses on one, two or three sides, plain grass), every road and river shape, fords, the
bridge, open sea and coasts. The
tile you pick stays in hand until you pick another. Fitting, renown, buildings and charters
work as in the normal game, but the tiles never run out and the realm never ends. The sandbox
saves apart from your normal realm (open it directly with `?mode=sandbox`); *Back to my realm*
returns to where you left off, and *New sandbox realm* starts over.

## Playing together

Menu → *Play together*. Choose how to play, the players (two to four, each with a name and a
colour of their own: blue, red, yellow or green) and a seed, then *Play on this device* or *Open
an online room*.

**Turns.** Players take turns in order. Everyone has their own hand of three tiles, all drawn
from the realm's one supply, so the realm still ends when the supply runs out. On your turn you
lay your tile or discard it, and the turn passes on (a player with nothing left in hand is
passed over). There is no undo and no sandbox when playing together, and games together earn no
achievements.

**Shared realm** (co-operative). You build one realm together: renown, the supply and the royal
charters are everyone's. Each player also has a **private charter**, judged only on the tiles
they laid: *lay N forest tiles* (or fields, or village tiles), *your roads across N tiles*, *your
rivers across N tiles* (fords and bridges count) or *a workshop on N of your tiles*. Its reward
(renown and 2 tiles) goes to the realm, and a new one, of another kind, is dealt when it is
fulfilled. Hover over a tile (or tap it) to see who laid it.

**Rival lords** (competitive). One map, and every tile flies the banner of whoever laid it (a flag
in its corner, a rim in their colour, and buildings with roofs in their colour). Renown is
counted for each player, and the end screen ranks them.

- A tile's own renown (its neighbours, the roads and rivers it joins) goes to whoever laid it.
- A building earns for the owner of the house (or the tile) it stands on.
- A land (a forest, a range, a river…) or a village is **held** by whoever laid most of its
  tiles; when two are level, both hold it. The group's next building goes up on one of its
  holders' free houses if they have one (the nearest to the last move), so when groups merge,
  the next building follows the new majority. A building that can only stand on the hearth, which
  no one laid, earns for the holders, shared equally (any odd point to the player to move first).
- Clearing a camp earns for the owner of the watchtower or Barracks that cleared it.
- A royal charter rewards the player whose move fulfilled it.
- The supply is still shared: every building and charter adds tiles for everyone.

**On this device.** Between turns a *Pass to (name)* curtain comes down in the next player's
colour. The game saves after every move in a slot of its own (`opendorf.together` in
`localStorage`), so a solo realm is never overwritten, and a reload goes back to it
(`?mode=together`). Menu → *Back to my realm* returns to the solo realm.

**Online.** Online games go through the Lilienstern game server
(`wss://lilienstern.fantasymaps.org/ws`; `?server=ws://…/ws` uses another, for tests). The host
opens a room and gets a code: friends open the invite link (`?join=CODE`) or type the code, and
each sits in one of the seats the host named. The host picks the pace (no time limit, or 30
seconds, 1 or 2 minutes a turn) and begins. The way to play, the seed and the seats are fixed
when the room is opened.

The server never runs the game: it keeps the room's moves in one order and sends each to
everyone, and every browser plays them on its own copy of the realm. A turn is one of the
server's days. The player to move sends their move (`lay` with `q`, `r`, `rot`, or `discard`);
every browser applies a move only if it comes from the player whose turn it is and is legal
then, so they all refuse the same ones. Once the move is in, every browser ends the day, and at
the server's `step` the turn passes on. If the turn ends without a move (the pace's clock ran
out, or someone pressed *Skip this turn* for a player who is away), every browser throws that
player's tile away first. After each turn every browser sends a fingerprint of its realm; if two
differ, the server has everyone replay the game from its log. A reload, or a player coming back,
rebuilds the game from the log. While you wait you see the current player's hand and can try
their tile on the board; the bar above the tray says who is thinking, and how long is left.

If the game server can't be reached (on Wavedash, for one, whose site the server does not
accept), the page says so, and playing together on one device still works.

## Map export (GeoJSON)

Menu → *Download map (GeoJSON)* (also on the end screen) saves the realm as a GeoJSON
FeatureCollection. Each feature has a `layer` property:

| `layer` | Geometry | What |
| --- | --- | --- |
| `realm` | (Multi)Polygon | Outline of the whole realm |
| `area` | (Multi)Polygon | Each forest, farmland, village, mountain range, ruins, hills, wetland (marsh), pasture and sea, merged (`kind`, `tiles`); a mixed tile gives each of its lands its own part of the tile |
| `road`, `waterway` | MultiLineString | Each road and river network |
| `building` | Point | Workshops, town buildings, the witch's hut, churchyards, harbours and houses (`building`, `name`); a tavern carries its OpenInn `url`, an Academy its Wunderkammer `url`, a dig site its ArchaeoDig `url`, a mine its Argentiera `url` |
| `site` | Point | Camps, the dungeon mouth, ruins and wrecks (`site`: `bandit_camp`, `wolf_den`, `dungeon`, `ruins` or `wreck`; `name`; the dungeon's OpenDelve `url`, an excavation's ArchaeoDig `url`) |
| `tile` | Polygon | Every tile: `q`, `r`, `base`, `model`, `rotation`, `edges`, `feature`, `feature2` (a mixed tile's second land), `building`, `camp`, `dungeon`, `order`; on a mixed tile `sides` (the land on each edge, 0 to 5); played together, `laid_by` (a player's name) |

Building ids: `lumbermill`, `windmill`, `watermill`, `mine`, `watchtower`, `quarry`, `herbgarden`,
`digsite`, `well`, `tavern`, `market`, `church`, `castle`, `blacksmith`, `barracks`, `archery`,
`society`, `academy`, `woolshed`, `witchhut`, `churchyard`, `walls`, `harbour` (and `houses` for a village tile with none).

The realm's centre tile sits at longitude/latitude 0, 0 and a tile is 100 m across. To put it
somewhere else, open the game with `?origin=lon,lat` (for example `?origin=11.3426,44.4949`).

## Controls

| | Mouse and keyboard | Touch |
| --- | --- | --- |
| Lay a tile | click a glowing spot | tap a spot, then tap it again (or *Place*) |
| Turn the tile | `R` / right click (`Shift+R` the other way) | ⟲ ⟳ |
| Move the view | drag, or `WASD` / arrows | drag |
| Rotate the view | right drag, `Q` / `E` | twist with two fingers |
| Zoom | wheel, `+` / `-` | pinch |
| Undo, discard, center | `Z`, `X`, `C` | ↶ and crosshair buttons, *Discard* |
| Achievements | `L` (`Esc` to close) | trophy button |
| Play together | menu → *Play together* | the same |
| Who laid a tile (together) | hover over it | tap it |
| Skip an absent player's turn (online) | *Skip this turn* on the turn bar | the same |
| Choose a tile (sandbox) | click it in the palette, `T` / `Shift+T` for the next / previous | tap it in the strip above the tray (swipe for more) |

## Achievements

Twenty achievements (five of them secret) and five stats, listed in `achievements.json` at the
root. The trophy button (top right) or `L` shows them; an unlock shows a toast. They are kept and
reported by the openachievements library (`vendor/openachievements/`: its browser host and
WebAssembly core): saved in `localStorage` (`openachievements:opendorf`)
and, on Wavedash, sent to Wavedash as well.

Only solo normal realms earn them: the sandbox counts nothing (but the map download), and games
played together count nothing at all. `js/main.js`
reports after every move (`tally`): the realm's tiles, buildings and charters as running totals,
its renown as a best, the end of a realm, and one-off unlocks (castle, Academy, every trade, a
river into the sea, the map download). Opening a dig, the museum or a mine (Excavator, Curator,
Prospector) unlocks one too, when the link is clicked. What a realm has counted is kept in the save
(`state.ach`) and survives undo, so a move undone and made again is not counted twice.

To add one: add it to `achievements.json` (with `stat` and `threshold` for a count, or none for
a one-off, then `window.openachievements?.unlock('ID')` where it happens), check it with the
openachievements CLI (`openachievements check achievements.json`), and import the list in the
Wavedash Developer Portal (`openachievements wavedash achievements.json` writes the import JSON).

From the list a player can also collect them as badges on [Badge Collector](https://badgecollector.org)
(an email, hashed in the browser; only the hash is kept and sent), where OpenDorf is the public
client `opendorf`. A new achievement needs its badge there too (`openachievements badgecollector
achievements.json --name OpenDorf --hue 95 --origin … -o <badgecollector checkout>`, then a pull
request).

## Development

Plain HTML, CSS and JavaScript modules. No build step and no dependencies at runtime.

```sh
python3 -m http.server 8000      # then open http://localhost:8000
npm test                          # rules tests (Node 20+)
docker run --rm -v $PWD:/w -w /w node:22-slim npm test   # the same, with an old Node on the host
node tools/balance.mjs 1 2 3      # greedy games per seed: length, score, buildings, then the means
node tools/balance.mjs -n 60      # the means over seeds 1 to 60 (renown, moves, buildings, mixed tiles, biggest lands)
node tools/stalls.mjs 40          # how often each kind of tile has nowhere to go, over greedy games
```

| Path | What |
| --- | --- |
| `js/tiles.js` | Tile edges, the tile bag, the sandbox palette, buildings, workshop and village rules |
| `js/rules.js` | The game: pure, seeded and JSON-serialisable (`newGame`, `place`, `preview`, `discard`, and `choose` for the sandbox; for games together `endTurn`, `command` for an online move, `fingerprint`, `standings`) |
| `js/saves.js` | Save slots: the normal realm, the sandbox and a game together on one device |
| `js/net.js` | The line to the Lilienstern game server for online games |
| `js/view.js` | three.js board, ghost tile, spots, construction animation, hand thumbnails |
| `js/shore.js` | Where the open sea meets land: the beach or river mouth a sea tile lays along each side that meets land or a river, and the measuring of tile edges that makes every join meet without a step |
| `js/geojson.js`, `js/geo.js` | GeoJSON export: projection and merging tiles into outlines |
| `js/main.js` | Input, HUD, saving, undo, map download, achievements; playing together (setup, curtain, online room) |
| `manifest.webmanifest`, `sw.js`, `icons/`, `js/install.js` | Installing as an app and playing offline: the service worker caches the game (code network first, models cache first), registered only in the top window over http(s); the Pages workflow stamps it with the commit, and the Wavedash and itch.io builds leave it out |
| `achievements.json`, `vendor/openachievements/` | Achievements and stats; the openachievements browser host and its `.wasm` |
| `tools/edges.py`, `tools/heights.py` | Measure which tile edges carry road, river or sea, and the height of each corner, from the KayKit meshes |
| `tools/stalls.mjs` | Greedy solo games: for each kind of tile, how often it has no legal spot, and how often the tile in hand has to be thrown away |
| `tools/record-solo.mjs` | Records `tests/fixtures/solo-games.json` again, when the rules or the bag change on purpose |
| `models/` | The subset of the KayKit packs the game uses (glTF + each pack's shared texture); `models/ruins/` the Quaternius ruins pieces (GLB, flat colours); `models/nature/` and `models/graveyard/` the Kenney pieces (GLB; the Graveyard Kit with its own `Textures/colormap.png`) |

The rules never touch the DOM or three.js, so the tests and the balance script run them
directly in Node. `tests/solo.test.mjs` checks that solo realms still deal, play and score
exactly as recorded (`tests/fixtures/solo-games.json`, the games of
`tests/fixtures/solo-before-multiplayer.json` recorded again when the shore rules changed which
tiles may touch), and that a save from before playing together goes on to the same end;
`tests/together.test.mjs` covers turns, the rival renown, private charters, the turn that runs
out, replaying an online move list and saves. `tests/mixed.test.mjs` covers mixed tiles: which sides join which lands, how
they count towards groups, buildings, charters and the map, and that they deal, save and replay
the same. `tests/shore.test.mjs` measures the meshes
(`tests/meshes.mjs` reads them): every pair of tiles the rules let touch, the corners where the
sea meets land and whole realms laid by the rules must meet without a step.

### Where tiles meet

The KayKit tiles are slabs: grass at 0 with its rim bevelled to -0.05, rivers at -0.10, the sea
at -0.20, and walls down to -1. A coast tile's land edge next to its water is a half beach (grass
for half its length, then sand sloping to the water at the corner), the same on every coast
variant, so coasts join each other cleanly as long as a beach meets a beach (the corner rule).
What cannot join is the water side of a coast against land or a river (a step of 0.15 with a wall
of grass or sand above the water), so the rules refuse it; the open sea, which takes land and
rivers, is not drawn from its mesh but laid by `js/shore.js` from its neighbours: along a side
that meets land its surface starts at the land's own edge, height for height, and runs down to
the water as a beach (a river mouth where a river comes in), carrying straight on round the
corners to meet the next sea tile's beach in a mitre. Where two tiles join, the walls between
them fold out into lips tucked under the neighbour, in the colour of the ground above them (so
no seam line or gap shows); at the edge of the realm, and against an old realm's cliff, they
stay walls.

## Credits

- 3D models: [KayKit Medieval Hexagon Pack](https://kaylousberg.itch.io/kaykit-medieval-hexagon) and
  [KayKit Resource Bits](https://www.kaylousberg.com) (the piles beside workshops) by
  Kay Lousberg, CC0.
- Marsh plants, camps and cave mouths: [Nature Kit](https://kenney.nl/assets/nature-kit) by
  [Kenney](https://kenney.nl), CC0 (`models/nature/License.txt`), recoloured to KayKit's palette.
- The churchyard: [Graveyard Kit](https://kenney.nl/assets/graveyard-kit) by Kenney, CC0
  (`models/graveyard/License.txt`).
- Town walls, fences, bare peaks, felled trees and logs: the KayKit Medieval Hexagon Pack, as above.
- The flocks, islands and reefs: [Hexagon Kit](https://kenney.nl/assets/hexagon-kit) by Kenney, CC0
  (`models/hexkit/License.txt`), stripped of their ground and their colours moved onto KayKit's.
- Boats, the dock, crates, barrels and the wreck: [Pirate Kit](https://kenney.nl/assets/pirate-kit)
  by Kenney, CC0 (`models/pirate/License.txt`), their colours moved onto KayKit's.
- Ruins, the dig site, the Archaeological Society and the Academy:
  [Ultimate Modular Ruins Pack](https://quaternius.com/packs/ultimatemodularruins.html) by
  [Quaternius](https://quaternius.com), CC0 (`models/ruins/License.txt`), converted to GLB.
- [three.js](https://threejs.org), MIT (`vendor/three-LICENSE.txt`).
- openachievements, MIT or Apache-2.0 (`vendor/openachievements/LICENSE-MIT.txt`).
- Fonts: Cinzel and Fredoka from Google Fonts (OFL).

## License

Code: GPL-3.0, see `LICENSE`. Models: CC0.

## Publishing on Wavedash

OpenDorf is published on [Wavedash](https://wavedash.com) ([docs](https://docs.wavedash.com)) from
`wavedash.toml`, at the root.

1. **Create the game** in the Wavedash Developer Portal, or with the CLI (`curl -fsSL
   https://wavedash.com/cli/install.sh | sh`, `wavedash auth login`, then `wavedash project create
   --title "OpenDorf" --team-id <TEAM_ID>`).
2. **Set its id**: `game_id` in `wavedash.toml`, or, to keep it out of the repository,
   `WAVEDASH_GAME_ID_OPENDORF` (or `WAVEDASH_GAME_ID`) in the environment, and the repository
   variable `WAVEDASH_GAME_ID_OPENDORF` (Settings › Secrets and variables › Actions › Variables).
3. **Upload a build**: `sh tools/wavedash.sh` assembles the site into `_wavedash/` the way the Pages
   workflow does (no tests or tools) and, with the CLI on `PATH` and `WAVEDASH_TOKEN` set, runs
   `wavedash build push`. Without the CLI (or with `WAVEDASH_DRY_RUN=1`) it only says what it would
   push. On GitHub: Actions › Wavedash › Run workflow, with the secret `WAVEDASH_TOKEN`.
4. **Publish it**: `wavedash publish <BUILD_ID>` (the id `build push` printed), or in the Developer
   Portal.

On Wavedash the game stays behind Wavedash's loading screen until it calls `Wavedash.init()`:
`js/main.js` does it through `js/wavedash.js` when the realm has loaded (the loading bar also feeds
Wavedash's), or when loading fails, to show the error. Elsewhere (GitHub Pages, a local server)
there is no `Wavedash` object and the calls do nothing.

## Publishing on itch.io

The same builds go to [itch.io](https://itch.io) with
[butler](https://itch.io/docs/butler/), each to its own page as an HTML5 build: `opendorf` at https://sirmmo.itch.io/opendorf.
`sh tools/itch.sh [game]` builds them as for Wavedash and runs `butler push <build>
sirmmo/<page>:html5`; without butler, or with `ITCH_DRY_RUN=1`, it only says what it would push.
In CI, Actions > Itch > Run workflow does the same, with the repository secret `BUTLER_API_KEY`
(an API key from https://itch.io/user/settings/api-keys). Each page must exist on itch.io before
its first push (Dashboard > Create new project, kind HTML); after the first upload, tick "This
file will be played in the browser" on it once.

