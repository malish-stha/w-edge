# World's Edge

Prototype of the World's Edge MMORPG: a shared coastal city, flight, the Broken Isles and the ocean route to the rim, with server-authoritative multiplayer.

**Stack:** TypeScript everywhere · Babylon.js 9 (WebGL 2) client · Colyseus 0.18 server · npm workspaces.

## Run it

```sh
npm install
npm run dev        # server on :2567, client on http://localhost:5173
```

In development you sign in with a **test account** (type any name, no password) — use different names in two browser windows to play together. Create a character, then click the game to capture the mouse; Esc opens the menu (change character, sign out). Characters, XP, level, awakened mantle and last safe position are saved to `apps/server/data/` (PGlite).

**To try every power**, make a test character while the server is running:

```bash
npm run tester            # makes (or tops up) the account "tester"
```

Sign in with the test account `tester`, play its character and press **T**: switch class, mantle, technique and path on the spot, turn cooldowns off, have a practice hit thrown at you every 3 seconds (for parries and guards), or jump to the dummies, monsters or Colossus gate. This only works where test accounts do, so never on a production server.

**Where to go:** training dummies stand in the training yard where you spawn, and the shrine (pale blue pillar) is at the yard's far end, to your left as you start — press E there to awaken your mantle. Flying toward the rim (the way you face at the start), Reef Wretches live on the first island ahead-left, and a Hullbreaker guards an isle ahead-right. Kills give XP; levels 1–5 are proposed playtest values.

**Parties and the Drowned Colossus:** press P to open the party panel and invite nearby players (up to 4); invitees press Y to join. At level 5, gather at the arch beyond the rim settlement (fly over the falls and down); the leader presses E, everyone presses Y, and the party moves into its own copy of the dungeon. Phases: break the three anchors while the arm slams the platforms, survive two waves (fly over, skim the sea under, or hide behind rock), break the chest plate and hit the exposed heart, then chase the heart through the air. Hold E next to a downed teammate to revive them; if everyone goes down, the fight resets to the start of the phase. The clear gives 200 XP, once. Press E on the entry platform afterwards to return.

**Gear:** creatures drop harbour marks and sometimes a weapon, armour or charm; the first one you beat always has a weapon. Press I to compare and wear things. From level 3 the outfitter, at the tent across the training yard from the shrine, tempers gear for marks and trades the Colossus's own gear for the rim tokens it drops.

| Key | Action |
|---|---|
| WASD + mouse | Move and look |
| Space | Jump; Space again in midair to take off; hold to climb |
| Ctrl or C | Descend; a slow approach lands |
| Shift | Run on foot, boost in flight (level 2); look down while boosting to dive |
| Q | Dodge |
| Left mouse | Attack (hold to keep the three-hit combo going) |
| Right mouse | Class skill: parry, plant an arrow, guard or vault |
| 1, 2, 3, F | Mantle skills (after the shrine; F opens at level 3, 2 at level 4). 5 also works for F |
| R (hold) | Great power (level 5): gathers for 1.5 s while held, thrown at what you aim at when let go. 6 also works |
| Z, X | The mantle's two forbidden arts (level 5): long, slow and enormous, with cooldowns of 24 to 30 s. 7 and 8 also work |
| B | Your weapon's own art (level 4), a 22 to 24 s cooldown: Five Echoes (saber), Falling Sky (archer), Closing Gates (vanguard), Old Leviathan (lancer). 9 also works |
| 4 | Mantle ultimate, once charged by fighting |
| Shift twice | Blink |
| K | Techniques and mantle paths |
| T | Test powers (test characters only) |
| I | Gear |
| Tab, V | Lock on, release |
| Middle mouse or G | Ping; hold to set a rally point |
| E | Interact (shrine, outfitter, dungeon gate); hold to revive a downed player |
| J (or the key under Esc) | Emotes: hold, lean the mouse, let go; or tap, then 1 to 8 |
| P | Party panel (invite nearby players, leave party) |
| Y / N | Accept / decline a party invite; Y = ready at the gate |
| Wheel | Camera distance |
| Esc | Menu |
| H / F3 | Controls list / performance stats |

URL options: `?quality=low|medium|high`, `?time=morning|noon|golden|night`, `?offline` (solo), `?server=wss://…`. The first two override the settings screen (Esc, or the title), which also has volumes, mouse, field of view, camera shake, impact frames (Full, No flashes, Off) and damage numbers, saved in the browser.

## Checks

```sh
npm test           # unit tests: movement, gear rules, charms, and one-time rewards against a throwaway database
npm run typecheck
npm run bot        # headless player (test account) against a running server; verifies inputs are acked and prediction matches
npm run kit-bot    # the test character: every class, mantle, path, technique, power, forbidden art and class art, then signs back in
npm run rejoin-bot # headless page refreshes: in the world, in a full dungeon, alone in a dungeon, two tabs at once
npm run combat-bot # headless fight: dummy, shrine, wretches + Undertow, Hullbreaker charge/shield, dive impact
npm run dungeon-bot # two players: party, ready check, private dungeon, revive, wipe reset, reconnect, all phases, reward once
npm run gear-bot   # first drop, wearing, outfitter, charms, and everything still there after signing back in
npx tsx scripts/smoke.ts <outDir>          # browser: sign-in → create → play → sign out → resume, with screenshots (needs Edge/Chrome)
npx tsx scripts/combat-smoke.ts <outDir>   # browser: the combat slice, with screenshots
npx tsx scripts/gear-smoke.ts <outDir>     # browser: a real first drop, the gear panel, the outfitter
npx tsx scripts/dungeon-smoke.ts <outDir>  # two browsers: party panel → gate → Colossus phases → clear → home
```

The browser checks and bots fight the same creatures, so run at most one of `combat-bot`, `combat-smoke`, `gear-bot` and `gear-smoke` at a time against one server, and `smoke` with nobody else connected.

## Animation (Blender 5.3)

```sh
blender -b -P scripts/blender/colossus.py                     # the Colossus's moves → apps/client/public/anim/colossus.json
blender -b -P scripts/blender/colossus.py -- --blend out.blend  # the same, and a file to open and look at
blender -b -P scripts/blender/gaits.py                        # measures every monster's walk, run and attack → render/gaits.ts
blender -b -P scripts/blender/ember-king.py                   # the Ember King: body and moves → apps/client/public/anim/ember-king.json
blender -b -P scripts/blender/signatures.py                   # the four class arts' moves → apps/client/src/render/signatures.ts
blender -b -P scripts/blender/combos.py                       # the three-hit combos and guards → apps/client/src/render/combos.ts
blender -b -P scripts/blender/moments.py                      # dodges, landings, falls, emotes, idles → apps/client/src/render/moments.ts
blender -b -P scripts/blender/arts.py                         # the serpent, the gates and the great arrow → apps/client/public/anim/arts.json
```

`colossus.py` and `ember-king.py` check their own work (blows land where and when the server says) and print `PROBLEM` if not. Both also take `--audit <keyframe-coach audit.py>`; `ember-king.py --still <name>` renders his key poses. Run `gaits.py` again after adding or replacing a monster model.

## Environment art

Everything you see is a model from the free CC0 packs in `Worlds_Edge_Free_3D_Environment_Packs.pdf` — no plain blocks. The islands, the harbour and the settlement shelf are laid out on a hex grid and built from **KayKit Medieval Hexagon** tiles (grass tops, rock columns down to the sea); First Harbour is a town of KayKit buildings; each isle is dressed with its own pack:

| Area | Pack | Status |
|---|---|---|
| Terrain everywhere, First Harbour's town, clouds | KayKit Medieval Hexagon | ✅ |
| First Harbour: beacon tower, siege engines | Kenney Castle Kit | ✅ |
| Docks and lighthouse | Kenney Pirate Kit | ✅ |
| Ocean route | Kenney Watercraft Kit | ✅ |
| Wretch isle | Kenney Nature Kit | ✅ |
| Smuggler's cove | Kenney Pirate Kit | ✅ |
| Rim settlement | Kenney Modular Cave Kit + KayKit buildings and torches | ✅ |
| Colossus arena | KayKit Dungeon (pillars, plate) + Kenney Modular Dungeon Kit | ✅ |
| Pinecrest | Quaternius Ultimate Nature | stand-in (Nature Kit pines) |
| Castaway camp | Quaternius Survival Pack | stand-in (KayKit camp) |
| Ember spire | Quaternius Ultimate Stylized Nature | stand-in (Nature Kit autumn) |
| Farmstead | Quaternius Medieval Village Pack | stand-in (KayKit farm) |
| Darkwood | Quaternius Modular Medieval Buildings | stand-in (Nature Kit dark forest, KayKit ruins) |
| Palm reach | Quaternius Pirate Kit | stand-in (Nature Kit palms) |
| Wreck spire | Quaternius Ships Pack | stand-in (Pirate Kit wreckage) |

```sh
npm run fetch-assets   # download packs into .asset-cache/ (git-ignored)
npm run build-env      # convert what the world places into apps/client/public/env + the model table
npx tsx scripts/preview-models.ts <pack> [regex]   # then open /preview.html?pack=<pack> to compare models
```

- **Terrain** (`packages/shared/src/hex.ts`): cells are KayKit hex tiles, pointy along z. Each cell is a grass tile on a stretched stone column; collision is one brick per cell (bricks of neighbouring rows interlock exactly) merged into runs, so what you see is what you stand on, to within a metre at the zigzag edges. Isle tops are flat for fights, with broken ledges around their rims.
- **Layout** (`packages/shared/src/world.ts`): the harbour town (buildings on a jittered grid facing the plaza, training yard with walls, shrine, terrace stairs, beacon, docks), the isles (hex pillars, shards, peaks), the rim (rocks along the lip, a sea of cloud below) and the settlement shelf. Gameplay spots keep their old coordinates (spawn, shrine, stairs, beacon, docks, isles, gate). Props per area are scattered by `packages/shared/src/dressing.ts` (island top, cliff edge, shallows, open water), seeded so the server and clients agree.
- **Colliders follow the models.** The asset build stores a 4×4 height profile for every model; buildings, towers, peaks and walls get stepped colliders from it (land on roofs and towers), trees get a trunk, rocks a box.
- **Colour.** The build recolours the Kenney Nature Kit's turquoise palette to match KayKit and remaps KayKit's grass and cliff swatches, so the packs sit together.
- **Rendering** (`apps/client/src/render/dressing.ts`): one merged mesh per model per area, drawn as thin instances with a slight colour variation per instance; terrain and landmarks load at once, props within ~650 m. Clouds drift and boats ride the swell.
- **Time and weather** (`render/daylight.ts`): one clock colours the sun or moon, sky, fog, clouds and sea. It runs from real time, so everyone sees the same hour. The Colossus arena has its own storm.
- **Heroes and monsters without packs** (`render/hero.ts`, `render/enemy.ts`, `render/colossus.ts`): player characters, weapons, dummies and anchors are sculpted in code by `render/sculpt.ts` as vertex-coloured low-poly meshes.
- **Materials** (`render/rim-light.ts`): one shader adds the light edge that lifts figures off the background and tells surfaces apart. Steel and gold mirror the sky and ground and are worn at the edges, cloth is soft with a pale fringe, leather has a dull sheen, and rock is dark and wet near the waterline (everywhere in the Colossus's storm). `sculpt.ts` works out the surface from the colour; pass cloth colours to `new Sculpt([...])`.
- **The Drowned Colossus** (`render/colossus.ts`, `render/breaker.ts`): its moves are made in Blender and played in step with the server, so a fist lands when the damage does. Which stones hang on which bone is in `COLOSSUS_BODY` (`packages/shared/src/colossus.ts`). The wave has less foam and spray on Low, but the two red lines marking the safe heights are the same on every setting.
- **Creatures** (`render/enemy.ts`, `render/gaits.ts`): walk and run speeds are matched to how fast each creature really moves, so feet don't slide; ones whose legs are too short to keep up bound along instead. The wind-up before an attack is drawn from the attack itself.
- **Effects** (`render/effects.ts`): hits, skills and flight share two pools, one draw call of particles (`particles.ts`) and a few ground shapes (`fx-shapes.ts`). Warning circles fill until the blow lands.
- **Mantle powers** (`render/spectacle.ts`): the rune circle under every power, the darkened sky, the things held overhead while a great power gathers, and what the F and R powers do in the world. The mountain and stone hand are built in code and drawn once at load so their first use doesn't hitch.
- **Forbidden arts** (`render/arts.ts`): Twin Eclipse and Red Verdict (Storm), Horizon Cut and Broken Mirror (Tide), Day's End and Ember King (Titan). Each is a scene in three beats, `windUp`, `cast` and `climax`, on the server's clock, and each prints its impact frame in its own colours (`ART_INK`). The giant is made and moved in Blender (`render/ember-king.ts`). `render/fracture.ts` is the pass that cracks the picture like glass or slides its halves apart; it's only attached while something is broken, other players' arts only break your view close up, and the impact-frame setting turns it down or off.
- **No first-use hitches** (`paint-ahead.ts`): Chromium stalls for about 100 ms the first time it paints a new kind of CSS gradient or filter. The HUD pieces that only appear mid-fight are painted once, nearly invisible, while the page loads. Anything new that appears in a fight should be flat colour or be added there.
- **Power moves** (`render/power-moves.ts`, `render/impact.ts`, `render/afterimage.ts`): finishers, mantle skills, ultimates and hard dives. Each is a short list of key poses with its own timing: gather, strike, hold, recover. When one of yours lands, the fighters freeze for a moment and the screen is inked in black and white, flips to the mantle's colour, then snaps back with a zoom blur. Small blows ink only a patch around the hit. Your controls, camera and the network never slow down.
- **Flashes.** Full-screen inked frames are at least a second apart however fast you attack, and patches at least half a second. "No flashes" keeps the freeze and the blur without the ink, and is the default for anyone whose system asks for reduced motion.
- **Atmosphere** (`render/atmosphere.ts`, `render/ambience.ts`, ocean shader): sun shadows around the camera on medium/high (dropped automatically if the frame rate can't hold), a light colour grade, turquoise shallows and surf around every coast, sun glints, the beacon's fire and smoke, shrine motes, torch flames, and spray where the sea pours over the rim. Low quality skips shadows and grading.
- Quaternius packs come from Google Drive, which refused them with "download quota exceeded" — re-run `npm run fetch-assets` later, then `npm run build-env`; their isles switch from stand-ins automatically. KayKit Medieval Hexagon and Dungeon come from KayKit's official GitHub repositories (extracted into `.asset-cache/kaykit-medieval-hexagon` and `.asset-cache/kaykit-dungeon`); the other itch.io packs need a browser download.
- Credits: `apps/client/public/env/CREDITS.md`.

## How it fits together

```
packages/shared   movement + collision + world layout + character options — the ONLY copy, run by both sides
apps/server       Colyseus room (inputs at 30 Hz, state at 20 Hz), /api sign-in + character slots, Postgres/PGlite
apps/client       Babylon.js renderer, input, camera, HUD, menus; predicts the local player, interpolates others
```

- **Accounts.** The browser gets a Google ID token from Google Identity Services; the server verifies it against Google's keys and issues its own 30-day session token. Only Google's account id is stored — no email or name. Joining the world checks the token and that the character belongs to the account, and refuses a character that's already online.
- **Saving.** A character's last safe ground position, XP, level and mantle are saved every 20 s, on level-up and awakening, when the connection drops, and on leaving. A dropped player's place is held for 20 s while the client reconnects. Signing in again sooner, as after refreshing the page, takes that place over: health, cooldowns, ultimate charge and party carry on. A second tab is still refused while the first is connected.
- **Rooms.** `GameRoom` holds everything shared (auth, input loop, combat, revives, parties, saving); `WorldRoom` adds the overworld, shrine and gate; `ColossusRoom` is one private dungeon per party with its own arena geometry (`packages/shared/src/colossus.ts`). Parties live per server process (`parties.ts`) so they survive moving between rooms. Dungeon clears, their XP, tokens and item are written in one SQL statement keyed by run, so a reward can't be claimed twice. A player who disconnects mid-dungeon is sent back into it when they rejoin.
- **Local database lock.** PGlite only supports one process: the server takes `data/pglite.lock` and refuses to start if another live server holds it (two servers on one folder corrupt it).
- **Combat.** Attacks are input bits, so the swing and lunge are predicted like movement; the server resolves hits (`apps/server/src/combat.ts`), runs enemy AI (`enemies.ts`) and sends one batch of effects per tick. Every hit has separate health and guard damage; breaking guard staggers. Tuning lives in `packages/shared/src/combat.ts`. Kill credit goes to everyone who hit the enemy in the last 30 s. Power moves have a wind-up (`WINDUP` and `FINISHER_WINDUP`, 0.15 to 0.62 s): the server announces the move, then lands it when the wind-up ends, aimed where the player is looking by then. Going down first loses the blow, and an ultimate gives its charge back. Great powers gather on the server while R is held (`GREAT`, 1.5 s to full, thrown by themselves after 4 s); F, R and the boulder go for the enemy nearest the crosshair, or the ground there. Forbidden arts (`MANTLE_ARTS`, `ART`) are one at a time: called for 0.4 to 1.7 s, let go, and the last blow lands `lead` seconds later wherever the target was. Falling before it's let go cancels it. Each class has an art of its own under the same rules (`CLASS_ARTS`), which needs no mantle.
- **Basic attacks on screen.** All 24 hits (two strings of three per class, thrown by turns) are keyed in Blender (`scripts/blender/combos.py` writes `combos.ts`), each starting where the last ended; `power-moves.ts` plays them, and a runner's or flyer's legs stay their own. The slash is the blade's real path, worked out between frames (`CharacterRig.sweep`, `blade-trail.ts`); enemies are knocked the way it went. Timing and damage are still the server's: hits 1 and 2 land at once, the third after `FINISHER_WINDUP`.
- **Between the blows.** Dodges (a roll, a backflip, side flips), landings, skids, take-off, flinches, going down and getting up, kneeling to revive, cheers and idles are keyed in `scripts/blender/moments.py` (`moments.ts`). `CharacterRig.moments` notices when each is due; any blow or power takes the body straight over. A hit taken is a spring on top, so it never interrupts. None of it touches the rules: distances and timing are the server's. To film one: `__we.moment("dodge-b", 0.2)` with `?test`.
- **Emotes.** The list and the rules are in `packages/shared/src/emotes.ts`; the server keeps the current one on the player (`emote`, `emoteCount`), so someone who arrives later still sees who is sitting. Any input except looking round ends it, and so does being hit. To add one: a clip of the same name in `moments.py`, an entry in `EMOTES`, an icon `emote-<id>`, notes in `EMOTE_NOTES` (audio.ts), and its name in `STANDING` and `HANDS_FREE` (character.ts).
- **Power moves on screen.** The class arts' body moves are keyed in Blender (`scripts/blender/signatures.py` writes `signatures.ts`) and what they call up is modelled there (`scripts/blender/arts.py` writes `public/anim/arts.json`, drawn by `spirits.ts` and staged by `class-arts.ts`). `ink.ts` says how each power's impact frame is drawn: its paper, ink and motif (forks, brush strokes, broken ground, jaws and so on). Whole-screen frames stay at least a second apart. Anything that first appears mid-fight has to be drawn once at load: shaders by keeping one hidden copy alive, HUD pieces in `paint-ahead.ts`.

- **Gear** (`packages/shared/src/gear.ts`). Items, stats, drop chances and prices are one shared table, so the panel shows exactly what the server applies. Numbers follow from the item, its level and its quality; nothing is rolled. A character keeps one of each item: a better copy improves it, a useless one becomes marks. `apps/server/src/gear.ts` writes each change to the database first, one at a time per player, and tells the client second. Weapons scale every hit in `Enemies.hit`; charms live in `combat.ts`, keyed by id.
- **Sound** (`apps/client/src/audio/`). Everything is synthesised with WebAudio, so there are no files to load or license: `synth.ts` has the building blocks, `powers.ts` a wind-up, release and last blow for every power, `audio.ts` every other effect plus the wind, surf and falls, and `music.ts` a score that changes with exploring, night, combat and the boss. Browsers only allow sound after a click or key press.
- **HUD** (`hud.ts`, `objectives.ts`, `icons.ts`). The objective is worked out from the character's saved progress: awaken the mantle, finish the origin quest, hunt to level 5, find the Colossus.
- **Prediction.** The client applies its inputs immediately using `stepMovement`, sends them, and when the server's state arrives the Colyseus reconciler rewinds to it and replays unacknowledged inputs. Because both sides run identical code, corrections are normally zero.
- **Remote players** render ~100 ms in the past, interpolated between server snapshots.
- **World geometry** is generated deterministically in `packages/shared/src/world.ts`, so server collision and client rendering always match. Collision is axis-aligned boxes (invisible); everything drawn is a pack model.
- **Low-end rendering.** Each model is one draw call per area (thin instances). The ocean is a camera-following grid with a vertex-wave shader. When the frame rate drops, shadows go first, then the resolution scales down. `?quality=low` skips shadows and post-processing.

## Deploy

**Client → Vercel** (static files). `vercel.json` is already set up. In the Vercel project settings set `VITE_SERVER_URL=wss://your-game-domain`, then `npx vercel` (or connect the Git repo). Without it the deployed client runs solo.
Vercel's free Hobby plan is for non-commercial use; Cloudflare Pages works the same way (build `npm run build -w @worlds-edge/client`, output `apps/client/dist`).

**Server → a long-running host** (Oracle Cloud Always Free VM, any VPS, or your PC with Cloudflare Tunnel):

```sh
git clone <repo> worlds-edge && cd worlds-edge
npm ci && npm run build -w @worlds-edge/server
node apps/server/dist/index.js           # or install deploy/worlds-edge.service
```

Put Caddy in front for TLS (`deploy/Caddyfile`); browsers on an https page can only connect to `wss://`. Server settings are listed in `apps/server/.env.example`; production needs `SESSION_SECRET` and `GOOGLE_CLIENT_ID`. Without `DATABASE_URL` the server keeps using PGlite files on the VM's disk, which is fine for playtests; point it at Postgres (Supabase/Neon free tier or Postgres on the VM) before real players arrive. Simulate latency locally with `LATENCY=150 npm run dev -w @worlds-edge/server`.

### Turning on Google sign-in

1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials) create a project, configure the OAuth consent screen (External, app name, support email), then **Create credentials → OAuth client ID → Web application**.
2. Under **Authorized JavaScript origins** add every address the client is served from: `http://localhost:5173` for development and your production origin (e.g. `https://worlds-edge.vercel.app`). No redirect URIs are needed.
3. Set `GOOGLE_CLIENT_ID` on the **server** (`apps/server/.env`). The client reads it from the server, so there's nothing to set on Vercel.

## Status

The design document carries a full done / left checklist (section "Build status"). In short, still to build: the harder dungeon version, cosmetics and trophies, chat and guilds, and a test on real low-end hardware. Player characters are sculpted in code (`render/hero.ts`); monsters use the CC0 monster models in `apps/client/public/monsters`.
