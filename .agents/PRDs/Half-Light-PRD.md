---
title: Half-Light — Product Requirements Document
type: prd
created: 2026-12-11
status: approved-for-planning
source: ../half-light-brief.md
jam: OpenGame Game Jam #1 (opengame.io) — Platformer track
deadline: 2026-12-18 23:59 PT
tags: [game-dev, threejs, platformer, prd, opengame-jam]
---

# Half-Light — Product Requirements Document

> **Pitch:** A precision 2D platformer where Day runs forward and Night runs backward. You are the only thing that doesn't rewind.
>
> **One-line experience:** The last glow of a lamp that went out long ago runs through a world whose past is being eaten — rewinding it, undoing it, and finally outrunning what is left when the past is gone.

---

## 1. Executive Summary

Half-Light is a single-player, desktop-browser precision platformer built for **OpenGame Game Jam #1 (Platformer track, entries close 2026-12-18 23:59 PT)**. The player is a glowing wisp — the last light of a small lamp — moving through 10 short levels in a world that is being un-written. The world runs forward in **Day** and backward in **Night**; the player alone moves forward in both. Swapping between Day and Night is the game's only special verb, and it is also a literal undo: swap to Night to rewind the world up to 6 seconds, make your move, swap back to Day, and the world resumes forward *from the rewound state*.

The fantasy is "running on top of a tape": Day is snappy and forward-driving, Night is hypnotic and slightly underwater, the world flowing past in reverse. The intended loop is *"wait, I can undo that"* → the click of a rewind landing exactly right → *"one more try."*

**Core value proposition:** a rewind mechanic that is not a preview or a reset, but a true, deterministic undo of the world — teachable in 30 seconds, readable at a glance (trails fade mint → red as history ages out), and hard in execution while generous in forgiveness.

**MVP goal:** Ship a complete, offline-playable browser build with all 10 levels, the Day/Night rewind, sparks, speedrun ghost, assist mode, and the un-rewindable finale — verifiable by scripted-input determinism tests — in time for the 2026-12-18 jam deadline, with a **7-day jam-sprint plan (Dec 11–18)**.

**Locked decisions (non-negotiable in the MVP):** tight-but-fair difficulty · flat vector minimal art · small narrative frame (no cutscenes) · glowing wisp protagonist · hidden sparks (3 per level) + speedrun ghost (PB replay) + assist mode · un-rewindable chase finale · 10–15 minute playthrough · title **Half-Light** · engine **Three.js (orthographic 2D)** · keyboard only · desktop browser only · no account, no server.

---

## 2. Mission

**Mission:** Make a short, finished precision platformer whose one idea — *you don't rewind* — is felt in the hands within the first minute and paid off in a finale that breaks its own rule.

**Core principles:**

1. **Mistakes are the player's, never the controls'.** Hard execution, generous forgiveness: coyote time, jump buffering, checkpoints before gauntlets, sub-half-second respawn. Deaths are cheap; restarting is instant.
2. **The rewind is honest.** Night is information, not forgiveness. Hazards still hurt in Night, but on a perfectly predictable retraced path. Swapping back to Day resumes the world forward from the rewound state — a true undo, never a preview.
3. **Progress is permanent; the world isn't.** The player, collected sparks, opened doors, and checkpoints are never rewound. Everything else is.
4. **Readable, hypnotic, fair — never floaty, punishing, or confusing.** Flat shapes, thick outlines, a visible finite history buffer (the fiction supports it: something is eating the past).
5. **Ship complete, offline, and deterministic.** No network calls, no external assets beyond audio/fonts, 60 fps on an ordinary laptop, and a simulation deterministic enough that scripted inputs *are* the test suite.

---

## 3. Target Users

### Primary persona — the jam player / precision-platformer fan

- Plays short browser games on a desktop with a keyboard; finds games via the OpenGame jam page and track listings.
- Adjacent tastes: *Celeste*, *Super Meat Boy*, *VVVVVV*, *Braid* (time/space mechanics) — enjoys mastery, speedrunning, and "one more try" loops.
- Will play 10–15 minutes start-to-finish, may replay levels for sparks and PBs.
- **Pain points addressed:** floaty or mushy controls; rewind mechanics that are previews rather than real undos; difficulty that feels like the game's fault; long respawns that kill momentum; unclear state in "reverse world" levels.

### Secondary persona — the jam judge / sponsor-track reviewer

- Skims dozens of entries; needs the hook readable from the title screen and Level 1 within 30 seconds.
- Scores on: originality of mechanic, feel, completeness, presentation, performance.
- **Pain points addressed:** entries that don't boot offline, don't explain their mechanic, or ship unfinished.

### Tertiary persona — the speedrunner / completionist

- Chases per-level best times, compares against their own PB ghost, hunts 3 hidden sparks per level (30 total).
- Needs determinism, a stable timer, and persistence across reloads.

**Technical comfort:** Primary users are comfortable with standard platformer controls (arrow keys / WASD + Space). Keyboard-only is stated up front on the title screen; no tutorial text wall — Level 1 teaches swap by doing.

**Key user needs:**

- Understand swap within 30 seconds of Level 1, without reading a manual.
- Trust the controls enough to attempt hard sequences (mid-air swap chains, Level 8).
- Always know *how much history is left* (mint → red trail aging, finite 6s / 10s window).

---

## 4. MVP Scope

### In Scope

#### Core Functionality

- [ ] Player wisp: run, variable-height jump, Day/Night swap — three verbs total. No dash, no double jump, no combat.
- [ ] Movement model per §3 of the brief: run ~9 tiles/s, near-instant ground acceleration, ~70% air control; jump ~3.2 tiles apex, asymmetric gravity (fast fall), coyote 0.10s, jump buffer 0.12s; swap instant with ~80ms cooldown, **velocity preserved exactly**.
- [ ] Day/Night world rewind: world recorded at fixed 60Hz into a ring buffer, **6s deep (10s in Assist)**; Night replays backward at 1× while the player moves freely forward; swap back to Day resumes forward from the rewound state.
- [ ] Never-rewound set: player, collected sparks, opened doors, activated checkpoints.
- [ ] Hazards fully lethal in Night (predictable retraced paths); trail rendering fades mint → red as history ages out of the buffer window.
- [ ] 10 levels exactly as briefed (§4 of brief): Swap, Momentum, The elevator, The stalker, The bridge, The cannon, The window, The chain, The knot, The finale (un-rewindable chase + epilogue screen).
- [ ] Narrative frame: 2–3 lines between levels, no cutscenes — the four locked lines after Levels 1, 5, 9, and the epilogue.
- [ ] Death & respawn: freeze-frame, particle burst, respawn from checkpoint in <0.5s, per-level death counter.
- [ ] Hidden sparks: 3 per level, collectible in either Day or Night, permanent once collected.
- [ ] Speedrun ghost: PB replays as a translucent wisp (60Hz position snapshots, localStorage, toggleable in pause).
- [ ] Assist mode: 0.75× game speed, 10s rewind buffer, one extra checkpoint per level; toggleable anytime from pause.
- [ ] UI flow: title screen ("Half-Light" logo, flickering "I") → level grid (lock state, sparks, best time, deaths) → HUD (tiny timer/deaths, top-center; no health bar — one hit = death) → level-complete card (time, deaths, sparks) → epilogue → pause menu (Resume / Restart / Ghost on-off / Assist on-off / Quit).

#### Technical

- [ ] Three.js orthographic camera as the 2D renderer; all art procedural (shapes + shaders), no external textures; one embedded sans font.
- [ ] Fixed-timestep 60Hz simulation (accumulator) decoupled from render; **fully deterministic** (seeded RNG only, input sampled per tick, no render-dt dependence).
- [ ] Ring-buffer history with snapshot/restore of all rewindable entity state; rewind roundtrip invariant (rewind X seconds, play X seconds forward → identical world state).
- [ ] TypeScript + Vite static build; `index.html` entry at build root; boots offline, first frame with no network.
- [ ] Post FX (afterimage on swap, wisp bloom, Night-only mild chromatic aberration + vignette), **toggleable**, degraded gracefully on low-end laptops.
- [ ] localStorage persistence (versioned keys): progress/locks, sparks, best times, PB ghost, settings (assist, ghost, post FX, audio).
- [ ] Responsive to window resize; 60fps target on an ordinary laptop; low draw calls.

#### Integration

- [ ] Audio: one looping soundtrack; on swap to Night, music + SFX reverse (or pre-reversed variant) and pitch-slip back on return. SFX: jump, land, swap (whoosh with tape-stop tail), death, spark, door.
- [ ] **Audio sourcing (MVP-safe):** procedural WebAudio loop + reversed SFX generated at runtime is the MVP baseline — playable and complete with zero external audio assets. ElevenLabs stems/texture are an *enhancement* gen­erated offline and shipped as embedded assets for sponsor-track eligibility; they are **never** a runtime API call and never block the build.
- [ ] Jam submission packaging for OpenGame (static build zip, well under the 4 GB packed limit; realistically a few MB).

#### Deployment

- [ ] Static build only — no server, no account, no ads, no payments, no analytics/network calls at runtime.
- [ ] Keyboard-only desktop browser play; controls listed on title screen (move ←/→ or A/D · jump Space/↑ · swap Shift or X · pause Esc · restart R).

### Out of Scope (MVP)

- [ ] Combat, inventory, or any verb beyond move / jump / swap.
- [ ] Cutscenes or story beyond the four locked narrative lines and the epilogue screen.
- [ ] Multiplayer of any kind.
- [ ] Mobile / touch controls.
- [ ] Level editor or user-created levels.
- [ ] Gamepad support (optional post-MVP).
- [ ] Accounts, cloud saves, leaderboards, server anything.
- [ ] Runtime API calls of any kind (including ElevenLabs at runtime).
- [ ] Post-jam content: extra levels, harder modes, new mechanics — see §13 Future Considerations.

---

## 5. User Stories

### US-1 — First-time player learns swap by doing

> **As a** first-time player, **I want to** reach a ledge that only exists in the other layer in Level 1, **so that** I understand swap within 30 seconds without reading instructions.

**Concrete example:** In *Swap*, the player runs right toward a high ledge with no reachable path. A prompt shows `SHIFT / X — swap`. The player swaps mid-run: the palette inverts to Night, static geometry stays, but a platform that was "not there" in Day is solid. The player jumps it, lands, swaps back — the world state is unchanged (static level), but the player has *used* the verb. No text beyond one prompt line.

### US-2 — Precision player chains momentum swaps

> **As a** precision-platformer player, **I want to** jump, swap mid-air, and land where a platform stood a second ago, **so that** my execution — not the controls — is the only challenge.

**Concrete example:** In *Momentum* (Level 2), a platform slides right and out of position. The player jumps at its trailing edge, taps swap at the apex (velocity preserved exactly, 80ms cooldown), Night rewinds the platform leftward back under the player's arc, and the player lands on it. Because coyote is 0.10s and buffer is 0.12s, a slightly-late jump still works; a missed swap is visibly the player's timing.

### US-3 — Player uses Night as information to cross a gone bridge

> **As a** player, **I want to** cross a bridge that collapsed in Day by moving through Night, **so that** I learn the world can be undone, not merely scouted.

**Concrete example:** In *The bridge* (Level 5), the bridge crumbles 2 seconds after the player steps on it. The player swaps to Night: the bridge reassembles backward, mint trail glowing. The player sprints across the restored bridge while it un-collapses behind them. Swapping back to Day mid-crossing would resume the collapse from the rewound state — the trap that teaches the rule. Trail segments near the far end are already fading to red: history is running out.

### US-4 — Player dies cheaply and retries instantly

> **As a** player who just died, **I want to** respawn from the last checkpoint in under half a second, **so that** I immediately try again instead of quitting.

**Concrete example:** In *The chain* (Level 8), the player misses the third mid-air swap over shrinking platforms and falls. Freeze-frame (60ms), wisp particle burst, respawn at the checkpoint before the chasm in <0.5s total. Death counter ticks to 4 on the tiny top-center HUD. No health bar, no lives screen, no loading.

### US-5 — Speedrunner races their own PB ghost

> **As a** speedrunner, **I want to** race a translucent replay of my best time on each level, **so that** I can chase milliseconds without a second player or a leaderboard server.

**Concrete example:** The player finishes *The window* (Level 7) in 0:42.18. On replay, their previous PB wisp — recorded at 60 snapshots/second, deterministic sim — ghosts ahead through the long Day sequence. The player watches where the ghost swaps early (saving history) and adjusts. PB, ghost, and best time persist across browser reloads via localStorage. Ghost can be toggled off in pause for a clean run.

### US-6 — Player uses assist mode without stigma or friction

> **As a** player stuck on *The knot* (Level 9), **I want to** toggle assist mid-run, **so that** I can finish the game at a gentler speed with a deeper rewind window.

**Concrete example:** Esc → Assist on. Game speed drops to 0.75× (sim still 60Hz ticks, tick rate scaled), rewind buffer deepens from 6s to 10s (360 → 600 snapshots), and an extra checkpoint appears mid-level. The player finishes the knot — enemy + elevator + crumbling floor, no hints. Toggling assist off restores 1× / 6s immediately. No restart required, no separate "easy mode" save file.

### US-7 — Completionist hunts hidden sparks

> **As a** completionist, **I want to** find 3 hidden sparks per level, **so that** I have a reason to explore and replay levels I have already beaten.

**Concrete example:** In *The cannon* (Level 6), bullets fly home in Night. One spark sits in the bullet lane — only safely reachable in Night, threaded between two returning bullets. The player collects it; it does **not** rewind away when they swap back to Day. The level grid tile for *The cannon* now shows 1/3 sparks, updating persistently. 30 sparks total across the game; the grid is the collection record.

### Technical user story — determinism as the test suite

> **As the** developer, **I want to** complete every level with a scripted input sequence and assert the rewind roundtrip, **so that** "all 10 levels completable" and "rewind X, replay X → identical state" are automated checks, not hopes.

**Concrete example:** A headless test feeds a recorded per-tick input array for Level 10 into the sim (no rendering), runs the finale chase, and asserts the goal flag is set. A second test snapshots world state at tick T, rewinds to T−180, replays the same inputs forward 180 ticks, and asserts deep equality of all rewindable entity state (the player is excluded by design — see §6).

---

## 6. Core Architecture & Patterns

### Approach: deterministic fixed-timestep simulation, decoupled rendering

Half-Light is **Three.js used as an orthographic 2D renderer**, not a 3D game. The simulation is a self-contained, deterministic 60Hz fixed-step world that knows nothing about Three.js, the DOM, or wall-clock time. Rendering reads sim state and draws flat shapes; audio reacts to sim events. This separation is what makes the rewind, the ghost, and the scripted-input tests possible.

```
┌──────────────────────────────────────────────────────────────┐
│  INPUT (keyboard)                                            │
│  sampled once per tick → InputFrame {move, jump, swap}       │
└──────────────────────────────┬───────────────────────────────┘
                               ▼  per tick (60Hz, accumulator)
┌──────────────────────────────────────────────────────────────┐
│  SIM  (deterministic, render-free, headless-testable)        │
│ ┌─────────────┐  ┌──────────────┐  ┌───────────────────────┐ │
│ │   Player    │  │  World       │  │  RewindBuffer         │ │
│ │  (never     │  │  entities:   │  │  ring of snapshots    │ │
│ │   rewound)  │  │  movers,     │  │  360 @6s / 600 @10s   │ │
│ │             │  │  enemies,    │  │  write in Day,        │ │
│ │             │  │  projectiles,│  │  read-back in Night   │ │
│ │             │  │  crumbling   │  │                       │ │
│ └─────────────┘  └──────────────┘  └───────────────────────┘ │
│  Persistent (never rewound): sparks collected, doors opened, │
│  checkpoints activated, death counter, level timer           │
└──────────────────────────────┬───────────────────────────────┘
                               ▼  read-only state + events
┌──────────────────┐  ┌──────────────────┐  ┌─────────────────┐
│  RENDER (Three)  │  │  AUDIO (WebAudio)│  │  UI (DOM/Three) │
│  ortho camera,   │  │  loop + reversed │  │  title, grid,   │
│  flat shapes,    │  │  variant, SFX    │  │  HUD, pause,    │
│  Day/Night pal.  │  │  synth + stems   │  │  complete card  │
└──────────────────┘  └──────────────────┘  └─────────────────┘
         ▲                      ▲
         └────── STORAGE (localStorage, versioned) ──────┘
              progress · sparks · best times · ghost · settings
```

### Key patterns

1. **Fixed-timestep accumulator.** Render frames add elapsed time to an accumulator; the sim consumes it in exact 1/60s ticks (an integer tick counter is the only clock). Input is sampled per tick. The sim therefore produces identical results regardless of display refresh rate — required both for the rewind and for an exact ghost.
2. **Ring-buffer snapshot / restore (the rewind).** Every tick in Day, the sim snapshots the state of all *rewindable* entities into a ring buffer (360 entries at 6s / 600 at 10s — trivial memory: each snapshot is a flat array of numbers, one per rewindable entity's dynamic fields). In Night, the "present" read cursor walks backward through the buffer at 1× while the player simulates forward normally and independently. On swap back to Day, the write cursor is set to the current read position (the future beyond it is truncated/overwritten) and recording resumes forward. Rewind is thus state restoration, not animation playback.
3. **Explicit rewound / never-rewound partition.** Every entity type declares itself rewindable (movers/lifts, enemies, projectiles, crumbling platforms) or persistent (player, sparks, opened doors, checkpoints). Persistent state lives outside the snapshot struct entirely — it *cannot* be rewound by construction, which is the game's core rule enforced by the type system.
4. **Input as data.** A run is fully described by `(levelId, per-tick InputFrame[])`. The PB ghost stores per-tick player positions derived from a run; the test suite stores per-tick inputs. Both replay through the same sim entry point.
5. **Seeded RNG only.** Any randomness (particle jitter, star placement) uses an in-sim seeded PRNG whose state is either outside gameplay or part of the snapshot. `Math.random` is banned in sim code (lint-enforced).
6. **Render interpolation is presentation-only.** If render fps ≠ 60Hz, the renderer may interpolate between the last two sim states for smoothness; interpolated values are never fed back into the sim.

### Day/Night swap semantics (normative)

| Situation | Behaviour |
|---|---|
| Day → Night (swap) | Palette inverts; world read-cursor begins moving backward at 1× from the current write head; player keeps position + velocity exactly; 80ms swap cooldown starts. |
| Night, ongoing | World entities rendered/collided at read-cursor state (which retreats one tick per sim tick). Player simulates forward. Hazards collide normally. |
| Night → Day (swap) | Palette inverts back; write head = current read position; entries after it are discarded; forward simulation + recording resume from the rewound world state. Player unchanged. |
| Night at buffer floor (oldest snapshot) | World holds at oldest snapshot (history exhausted — the fiction: the past was eaten). Player can still move/swap; swapping to Day resumes from that floor state. |
| Day, buffer full | Oldest snapshots overwritten (ring). Typical 10–15 min levels never depend on >6s history except *The window*, which teaches exactly this limit. |
| Death (either mode) | Freeze-frame + burst; respawn player at checkpoint; world resets to checkpoint-time state (buffer re-initialised at spawn state); collected sparks / opened doors / deaths persist. |
| Finale (`The finale`) | The stalker-chase entity is **persistent, not rewindable**: it is excluded from snapshots, so Night does not un-chase the player. The one entity outside history. |

### Directory structure (TypeScript + Vite)

```
index.html                  # Vite entry (build root)
package.json
vite.config.ts
public/
  audio/                    # optional ElevenLabs stems (offline-generated, embedded)
src/
  main.ts                   # boot: storage → audio → game state machine
  game/
    Game.ts                 # state machine: Title / Grid / Playing / Paused / Complete / Finale / Epilogue
    Loop.ts                 # accumulator + tick scheduling, resize handling
  input/
    Keyboard.ts             # keymap → per-tick InputFrame sampling
    InputFrame.ts           # { move: -1|0|1, jumpPressed, jumpHeld, swapPressed }
  sim/
    Sim.ts                  # tick pipeline: input → player → world → collisions → events → snapshot
    Player.ts               # run/jump/coyote/buffer/swap physics (brief §3 values)
    World.ts                # entity containers, collision queries (AABB, axis-separated)
    RewindBuffer.ts         # ring buffer, record(tick), cursor read-back, truncate-on-resume
    rng.ts                  # seeded PRNG (mulberry32 or equivalent)
    events.ts               # typed sim events out: Jumped, Landed, Swapped, Died, Spark, Door, Goal
  entities/                 # one module per rewindable/persistent behaviour
    Mover.ts                # lifts/elevators, sliding platforms (record/restore position)
    Enemy.ts                # stalker patrol/advance (record/restore state)
    Projectile.ts           # cannon bullets (record/restore position+velocity)
    Crumble.ts              # collapsing bridge/floors (record/restore integrity)
    Spark.ts                # persistent collectible (never rewound)
    Door.ts  Checkpoint.ts  Goal.ts
  levels/
    types.ts                # LevelDef (see §7)
    level-01-swap.ts        # … one module per level, explicit entity lists, stable IDs
    …level-10.ts
    index.ts                # ordered registry, lock graph (linear 1→10)
  render/
    Renderer.ts             # Three scene, orthographic camera, resize, draw-call budget
    Palette.ts              # Day/Night palettes, trail-age → mint→red mapping
    Shapes.ts               # procedural flat geometry + outlines (no textures)
    PostFx.ts               # composer: afterimage, bloom (wisp), Night CA+vignette; toggleable
    Wisp.ts                 # player rendering: squash-and-stretch, accent inversion on swap
  audio/
    AudioEngine.ts          # WebAudio: loop playback, reversed variant, pitch-slip, SFX synth
    stems.ts                # optional embedded ElevenLabs stems (enhancement layer)
  ui/
    Title.ts  LevelGrid.ts  Hud.ts  Pause.ts  CompleteCard.ts  Epilogue.ts
  storage/
    SaveStore.ts            # versioned localStorage schema, quota-safe (see §9)
  ghost/
    GhostRecorder.ts        # per-tick player position capture during a PB run
    GhostPlayer.ts          # translucent wisp replay, follows sim tick of current run
tests/
  scripted/                 # per-level InputFrame[] completions; roundtrip invariant test
index.html (built)          # static build output for jam packaging
```

### Technology-specific patterns

- **Three.js orthographic only:** `OrthographicCamera` framed in tile units; world rendered with `PlaneGeometry`/`ShapeGeometry` meshes + `LineSegments` outlines; no textures, no lights needed for flat colour (emissive/basic materials). Camera: subtle shape parallax, small shake on land/death only.
- **No per-frame allocation in the sim hot path:** snapshots are preallocated `Float32Array`s / flat number arrays; entity pools reused across respawns.
- **TypeScript strict mode:** the rewound/persistent partition is expressed in types (`RewindableState` flat struct vs. `PersistentState`), so adding an entity that forgets to declare its class is a compile error.

---

## 7. Tools / Features — detailed feature specifications

### 7.1 Player controller

| Parameter | Starting value (tunable) | Source |
|---|---|---|
| Run speed | ~9 tiles/s, near-instant ground acceleration | Brief §3 |
| Air control | ~70% of ground authority | Brief §3 |
| Jump apex | ~3.2 tiles, **variable height** (release = cut jump) | Brief §3 |
| Gravity | Asymmetric: fast fall > rise | Brief §3 |
| Coyote time | 0.10s | Brief §3 |
| Jump buffer | 0.12s | Brief §3 |
| Swap | Instant, ~80ms cooldown, velocity preserved exactly | Brief §3 |
| Collision | Axis-separated AABB; 1 tile ≈ player height | Brief §3 |

Controls: move ←/→ or A/D · jump Space/↑ · swap Shift or X · pause Esc · restart R (R = instant level restart from checkpoint-less spawn; counts no extra death).

### 7.2 Rewind system (the core feature)

- **Recording:** at every Day sim tick, write all rewindable entity state to ring slot `tick % capacity`. Capacity 360 (6s) or 600 (Assist 10s).
- **Night playback:** read cursor = write head at swap moment, then −1 per tick, floored at `writeHead − capacity + 1`. Entities are *simulated* (collision, rendering) at read-cursor state; their own forward logic is suspended — state is restored from snapshot each tick.
- **Resume:** swap to Day sets write head = read cursor; future slots are invalidated. The next Day ticks overwrite them with the newly-forwards branch.
- **Trails:** every rewindable entity renders faint ghost trails in Night. Colour encodes age: `age = writeHead − snapshotTick`; mint (fresh) → violet → red (about to age out / at buffer floor). *The window* (Level 7) is designed so needed history visibly reddens.
- **Enemy/projectile nuance:** in Night, enemies retreat and bullets fly home along their recorded paths — and remain lethal. Predictability is the fairness guarantee.

### 7.3 Levels (10, 10–15 minutes total)

| # | Name | Teaches / demands | Key entities |
|---|---|---|---|
| 1 | Swap | Swap exists; a ledge exists only in the other layer | Static geometry differing per mode (mode-solid blocks) |
| 2 | Momentum | Mid-air swap; velocity preservation | Sliding platform |
| 3 | The elevator | Riding movers both directions | Lift (ride down in Day, back up in Night) |
| 4 | The stalker | Enemy advances in Day, retreats in Night; slip behind it | Patrolling/advancing enemy |
| 5 | The bridge | Collapse + undo; buffer limit teased | Crumbling bridge |
| 6 | The cannon | Bullets reversed in Night; threading gaps | Projectile emitters |
| 7 | The window | History aging out (mint→red) over a long Day run | Mixed; long sightline, timed return |
| 8 | The chain | Mid-air swap chains over shrinking platforms | Shrinking/crumbling platforms |
| 9 | The knot | Enemy + elevator + crumbling floor, **no hints** | All of the above |
| 10 | The finale | Un-rewindable chase; black shape outside history | Persistent chaser (never rewound), escape route, epilogue |

Narrative lines (locked verbatim):

- After 1: *"The lamp went out a long time ago. You're what's left of it."*
- After 5: *"The dark remembers backward. Something down there is eating the rest."*
- After 9: *"It isn't part of the past. It's what's left when the past is gone."*
- Epilogue: *"You were the last light of a small lamp. It's enough."*

Plus the pitch line on the title/level-1 context: *"Day runs forward. Night runs backward. You are the only thing that doesn't rewind."*

### 7.4 Level data format

Levels are **TypeScript data modules** (no network fetch, no external files — supports offline boot). All units in tiles, origins stable, entity IDs stable strings for tests/ghost/save compatibility.

```ts
// src/levels/types.ts
interface LevelDef {
  id: string;              // "level-03-the-elevator"
  name: string;            // "The elevator"
  spawn: Vec2;             // player start (tile units)
  goal: Vec2;              // exit door rect
  solids: Rect[];          // static; optional mode?: "day" | "night" | "both"
  movers: MoverDef[];      // lifts/platforms: path waypoints, period, phase
  crumbles: CrumbleDef[];  // delay-to-collapse, restore behaviour
  enemies: EnemyDef[];     // patrol/advance paths
  emitters: EmitterDef[];  // cannon position, fire rate, bullet speed
  sparks: Vec2[];          // exactly 3
  checkpoints: Vec2[];     // ordered; assist adds one extra (see §7.7)
  hints?: { at: Vec2; text: string }[];  // in-world prompt lines, Levels 1–8 only
  narrativeAfter?: string; // locked line shown on the transition card
}
```

### 7.5 Death, checkpoints, sparks, doors

- **Death:** touching any hazard (spikes, projectiles, enemy contact, fall-out) in either mode → 60ms freeze-frame, particle burst, respawn at last checkpoint in <0.5s total; world buffer reset to spawn-state snapshot; persistent state (sparks, doors, deaths, timer) retained.
- **Checkpoints:** activated on touch; placed before every long gauntlet (fairness budget). Assist mode inserts one additional checkpoint per level at a level-defined alternate position.
- **Sparks:** 3 per level, hidden but fair (visible once on screen; reachable using the level's taught mechanic). Collected → persistent, spark SFX + burst, grid counter updates. Never rewound.
- **Doors:** opened once (by reaching/triggering), then permanent — the canonical example of "progress is permanent" in fiction terms.

### 7.6 Speedrun ghost

- During a run that ends as the level PB, record player `x, y` (tile units, quantised to 1/100 tile) and mode/facing per sim tick into the ghost slot. Typical level ≈60–90s ≈ 3,600–5,400 ticks — well within localStorage limits as a flat number array.
- Replay spawns a translucent wisp driven by the *current run's tick counter* (not wall time), so pause/assist (0.75×) stay in sync. Toggleable in pause; off by default on a level's first completion.
- Ghost persists across reloads; replaced only by a strictly faster PB time.

### 7.7 Assist mode

Toggled anytime from pause (no restart, no separate save):

- Sim tick consumption at 0.75× wall speed (accumulator scaled; sim still steps at exact 1/60 ticks).
- Rewind capacity 360 → 600 snapshots (10s).
- One extra checkpoint enabled per level (level-defined alternate).
- Timer/deaths still record; assist runs are flagged in the grid (small marker) so PBs remain honest.

### 7.8 Presentation

- **Day:** cream background, coral/amber platforms, warm haze. **Night:** deep navy, mint/violet geometry, faint stars, ghost trails on everything rewinding.
- Player: glowing wisp, squash-and-stretch on jump/land/death, accent colour inverts on swap, bloom glow.
- Camera: orthographic side view, subtle parallax from background shapes, slight shake on hard land/death.
- Post FX: afterimage on swap; bloom on wisp; mild chromatic aberration + vignette **only in Night**. All toggleable in pause/settings; auto-off if FPS drops persistently (see §12 Phase 4 validation).

### 7.9 Audio

- One looping soundtrack; Night plays the reversed (or pre-reversed) variant; returning to Day pitch-slips back. Implementation: procedural baseline renders the loop via WebAudio (synth pads/melody) and generates the reversed buffer at runtime (reverse an `AudioBuffer` once at load) — zero external assets, works day one.
- SFX (synth now, stems may layer later): jump, land, swap (whoosh with tape-stop tail), death, spark, door, checkpoint, goal.
- ElevenLabs (sponsor track): stems/texture generated **offline by the developer**, exported as audio files, embedded in the build (or layered over the synth bed). The game makes **no ElevenLabs API call at runtime** and contains no API keys. If stems are late/unavailable, the procedural MVP ships unchanged.

### 7.10 UI screens

1. **Title:** "Half-Light" logo (the "I" flickers forward/backward — two-frame glyph swap on a timer tied to mode), controls line, Continue (if progress), level grid entry, settings toggles (audio, post FX).
2. **Level grid:** 10 tiles, linear lock state (finish N unlocks N+1), per-tile: name, spark count (x/3), best time, deaths, assist marker.
3. **HUD:** tiny timer + deaths top-center only. No health bar. Mode is communicated by palette + wisp accent, not chrome.
4. **Complete card:** time, deaths, sparks; narrative line if this level has one; Next / Replay / Grid actions.
5. **Pause (Esc):** Resume / Restart level / Ghost on-off / Assist on-off / Post FX on-off / Audio mute / Quit to grid.
6. **Epilogue:** after the finale escape — the final line, total time, total deaths, total sparks (x/30), "play again" resetting to grid with PBs retained.

---

## 8. Technology Stack

| Layer | Choice | Version / notes |
|---|---|---|
| Language | **TypeScript** (strict) | Latest stable at scaffold time (Dec 2026); `strict: true`, no `any` in sim |
| Build/dev | **Vite** | Static production build; jam zip = build output (`index.html` + hashed assets), first frame offline |
| Engine/renderer | **Three.js** | Orthographic 2D only; `three` package; postprocessing from `three/examples` (EffectComposer, UnrealBloomPass) behind the toggle |
| Audio | **WebAudio API** (native) | Procedural synth + buffer-reverse; no audio library required |
| Font | One embedded sans (self-hosted, subset) | OFL-licensed font file in repo; no Google Fonts network call at runtime |
| Persistence | **localStorage** (native) | Versioned keys (§9); no cookies, no server |
| Testing | Headless sim tests (Node + Vitest or equivalent) | Scripted-input level completions + roundtrip invariant; runs without rendering/GPU |
| Optional enhancement | ElevenLabs-generated stems | Offline-generated audio files embedded in build; sponsor-track entry |

**Explicitly not used:** physics engines (custom AABB is deterministic and sufficient — Box2D/Planck would fight the snapshot/restore model), game frameworks layered on Three.js, external texture/model assets, analytics, ads.

**Rationale for TS + Vite:** the rewind's correctness lives in data structures (flat snapshot structs, rewound/persistent partition). Types make "forgot to declare whether this entity rewinds" a compile error, and Vite gives a fast dev loop with a trivially static output that satisfies "boots offline, `index.html` at root of the shipped build."

---

## 9. Security & Configuration

### Security posture

This is a fully offline, client-only static game. There is no attack surface beyond the player's own browser profile:

- **No authentication, no accounts, no server, no payments, no ads** — nothing to secure server-side, by design.
- **No network calls at runtime.** No CDN scripts, fonts, or APIs. The shipped build must pass a network-panel check: zero requests after load.
- **No secrets in the repo or the build.** ElevenLabs (if used) is called only from the developer's machine during asset generation; API keys never enter the codebase, and generated stems ship as plain audio files.
- **localStorage is the only storage.** Keys are versioned and namespaced (below); values are JSON numbers/strings/arrays written by the game only. Corrupt/missing data falls back to defaults (never crashes boot). No `eval`, no innerHTML with untrusted content (there is no untrusted content — level data is authored code).
- **Content Security:** the build is compatible with a strict CSP (no inline `eval`; Vite bundle as external module scripts).

### Configuration

| Config | Where | Default |
|---|---|---|
| Movement/feel constants (§7.1) | `src/sim/Player.ts` constants | Brief values; tunable in one place |
| Rewind depth | `Sim` capacity: 360 ticks (600 assist) | 6s |
| Assist (speed 0.75×, +checkpoint) | Pause toggle → settings | Off |
| Ghost on/off | Pause toggle → settings | On after first PB exists |
| Post FX on/off | Pause/settings | On, auto-degrades (§12) |
| Audio mute/volume | Settings | On |
| Level content | `src/levels/*.ts` data modules | — |

### Persistence schema (localStorage, versioned)

```
hl:v1:progress   { unlockedTo: number, completed: string[] }
hl:v1:sparks     { [levelId]: number /* bitmask of 3 */ }
hl:v1:best       { [levelId]: { timeMs, deaths, assist } }
hl:v1:ghost:<id> { levelId, timeMs, assistside?: boolean, frames: number[] /* [x,y]*quantised per tick */ }
hl:v1:settings   { assist, ghost, postFx, muted, volume }
```

All writes are try/catch-wrapped; `QuotaExceededError` degrades by dropping the oldest ghost (and flagging it in-console), never by breaking play.

### Deployment considerations

- Ship the Vite production build as the jam zip (well under 4 GB; expected <10 MB incl. optional stems). `index.html` at the archive root of the build.
- Verify in a clean local server **and** from `file://`-equivalent static hosting before submission; verify offline boot (airplane-mode / DevTools offline) with zero console errors.

---

## 10. API Specification

### External API: **none**

Half-Light makes no network calls, exposes no endpoints, and integrates with no runtime third-party API. (ElevenLabs is a developer-side asset-generation step only — §7.9, §9.)

### Internal contracts (the "API" between modules)

#### 10.1 Input

```ts
interface InputFrame { move: -1 | 0 | 1; jumpPressed: boolean; jumpHeld: boolean; swapPressed: boolean; }
type InputTape = InputFrame[]; // index = sim tick; used by ghost tests + scripted completions
```

#### 10.2 Simulation tick + events

```ts
// Sim.ts — the only entry points render/audio/ui/tests use
class Sim {
  constructor(level: LevelDef, opts: { assist: boolean });
  tick(input: InputFrame): SimEvent[];   // advances exactly 1/60s of game logic
  state: Readonly<SimState>;             // player, entities-at-cursor, mode, tick, timer, deaths
  setMode / swap is expressed via input.swapPressed
}
type SimEvent = "Jumped" | "Landed" | "SwappedDay" | "SwappedNight"
  | "Died" | "SparkCollected" | "DoorOpened" | "Checkpoint"
  | "GoalReached" | "ChaserCaught" | "ChaserEscaped";
```

#### 10.3 Rewind buffer

```ts
class RewindBuffer {
  constructor(capacityTicks: number);      // 360 normal / 600 assist
  record(state: RewindableState): void;    // Day: every tick
  readAt(tick: number): RewindableState;   // Night: cursor retreats 1/tick from write head
  resumeFrom(tick: number): void;          // Night→Day: truncate future, write head = tick
  ageOf(tick: number): number;             // ticks behind head → trail colour mint→red
}
```

**Roundtrip invariant (test-asserted):** for any reachable state at tick *T*, `record` through *T*, `readAt(T−k)`, then re-simulate the recorded inputs for *k* ticks — all rewindable entity state deep-equals the state at *T*. Player, sparks, doors, checkpoints, timer, and deaths are excluded from `RewindableState` by type.

#### 10.4 Storage

Versioned `hl:v1:*` keys per §9. `SaveStore` is the sole reader/writer; sim and render never touch `localStorage` directly. Schema changes bump the version prefix (no migrations needed for a jam build).

#### 10.5 Scripted-input test format

```ts
// tests/scripted/level-07.ts
export const tape: InputTape = [ /* one InputFrame per tick, from spawn to goal */ ];
// Runner: new Sim(level07).tick through tape; assert GoalReached && tickCount == tape.length
```

---

## 11. Success Criteria

### Definition of done (MVP) — all must pass before submission

- [ ] Boots offline with **no console errors**; renders the title screen.
- [ ] All 10 levels completable by a **scripted input sequence** (headless sim test per level — determinism doubles as the test suite).
- [ ] **Rewind roundtrip:** rewind X seconds, then play X seconds forward → identical world state (automated invariant test, §10.3).
- [ ] No network calls; no external assets beyond audio/fonts (network-panel check = 0 requests post-load).
- [ ] 60fps budget met on an ordinary laptop (post FX on; toggle off path verified).
- [ ] Ghost, sparks, and assist all persist across reloads.
- [ ] A first-time player finishes in **10–15 minutes** and understands swap within **30 seconds** of Level 1 (playtest check).

### Functional requirements (checkable)

- [ ] Three verbs only: move, variable jump, swap. Swap preserves velocity exactly; 80ms cooldown.
- [ ] Coyote 0.10s and jump buffer 0.12s demonstrably active (ledge-edge and pre-landing inputs succeed).
- [ ] Night rewinds the world at 1× while the player moves forward; Day resumes from the rewound state.
- [ ] Player, sparks, opened doors, checkpoints never rewind (verified in Level 5/6 playtests and by type).
- [ ] Hazards kill in Night on retraced paths; trails fade mint → red with age.
- [ ] Death → respawn <0.5s at checkpoint; per-level death counter increments.
- [ ] Finale chaser is not rewound by Night; escape triggers epilogue with totals (time, deaths, sparks x/30).
- [ ] Assist (0.75×, 10s buffer, extra checkpoint) toggles mid-run from pause; ghost toggleable; recordings persist.
- [ ] Level grid locks, spark counts, best times, deaths reflect stored state after reload.

### Quality indicators

- [ ] Zero `Math.random` in sim code; zero sim allocations of consequence per tick (spot-checked by profiling a full level).
- [ ] One-hit deaths read as fair in playtest: in post-death interviews, players attribute deaths to their timing, not controls.
- [ ] Title screen communicates the hook in <5 seconds (pitch line + controls + flickering logo).

### User experience goals

- [ ] Level 1 teaches swap without a text wall; Levels 2–8 each teach exactly one new idea; Level 9 combines with no hints; Level 10 breaks the rule.
- [ ] Session length landed at 10–15 minutes for a first-time completion (excluding spark-hunting replays).
- [ ] The swap moment *clicks*: afterimage + reversed audio + palette inversion fire together, every time, in both directions.

---

## 12. Implementation Phases (7-day jam sprint: Dec 11–18, 2026)

Timeline is compressed to the fixed jam deadline (**2026-12-18 23:59 PT**). Every phase ends with a playable, testable build; descoping, if needed, cuts *enhancements* (stems, extra polish) — never the rewind, the finale, or a level's core lesson.

### Phase 1 — Core sim + rewind spike (Dec 11–13)

**Goal:** Prove the one idea: deterministic 60Hz sim, Day/Night true-undo rewind, player feel — in a single throwaway-greybox level.

- [ ] Scaffold TypeScript + Vite + Three.js (orthographic) project; repo layout per §6.
- [ ] Fixed-timestep accumulator loop; per-tick keyboard sampling; seeded RNG.
- [ ] Player physics to brief values (run/jump/coyote/buffer/swap, velocity-preserving swap).
- [ ] `RewindBuffer` + snapshot/restore for movers/crumbles; Day record / Night read-back / resume-truncate per §6 semantics.
- [ ] Greybox Levels 1–3 (Swap, Momentum, Elevator) with mode-solid blocks and one mover.
- [ ] Headless roundtrip invariant test (§10.3) green.
- [ ] Primitive Day/Night palette rendering + trails (mint→red).

**Validation criteria:** Scripted tape completes greybox Level 1–3; roundtrip test passes; swap feels right to the developer's own hands (the 30-second learn check, self-playtested); 60fps in dev build.

### Phase 2 — Content core: Levels 4–8, entities, UI shell (Dec 13–15)

**Goal:** Every taught mechanic exists as a reusable entity; the first eight levels are playable end-to-end.

- [ ] Entities: Enemy (stalker), Crumble (bridge/floors), Projectile emitters (cannon), mode-solids; record/restore for each.
- [ ] Levels 4–8 authored as data modules (§7.4): stalker, bridge, cannon, window (aging-trail lesson), chain.
- [ ] Persistent systems: sparks (never rewound), doors, checkpoints, death/respawn (<0.5s), counters/timer.
- [ ] UI shell: title screen + logo flicker, level grid with locks, HUD, pause menu, complete card, narrative cards.
- [ ] Audio baseline: procedural loop + reversed variant + synth SFX (jump/land/swap/death/spark/door); swap pitch-slip.
- [ ] Scripted-input completion tape for Levels 1–8.

**Validation criteria:** All 8 levels completable by tape and by hand; death/respawn timing measured <0.5s; a fresh player (or first-time self-play) understands swap by Level 1 end; no console errors.

### Phase 3 — Finale, ghost, assist, presentation (Dec 15–17)

**Goal:** The game is *complete*: finale rule-break, speedrun layer, assist, and final look/sound.

- [ ] Level 9 (The knot: enemy + elevator + crumble, no hints) and Level 10 (The finale: persistent un-rewindable chaser, escape, epilogue screen with totals).
- [ ] Speedrun ghost: PB recording (per-tick quantised positions), replay wisp, pause toggle, persistence.
- [ ] Assist mode: 0.75× speed, 600-tick buffer, extra checkpoint per level, mid-run toggle, grid marker.
- [ ] localStorage SaveStore (versioned schema §9) wired for progress/sparks/best/ghost/settings; reload-persistence verified.
- [ ] Art pass: palettes, outlines, parallax shapes, stars, wisp squash-and-stretch, accent inversion; post FX (afterimage, bloom, Night CA/vignette) behind toggle.
- [ ] Narrative lines placed verbatim; epilogue totals.
- [ ] Optional (non-blocking): ElevenLabs stems generated offline and layered in; sponsor-track assets checked in.

**Validation criteria:** Full 10-level run by hand in 10–15 min; scripted tapes for Levels 9–10 green (incl. chaser-catch and escape branches); ghost replays in sync under pause and assist; sparks/best/settings survive reload; stems either in or explicitly waived (sponsor entry is enhancement-only).

### Phase 4 — Hardening, performance, jam submission (Dec 17–18, submit before 23:59 PT)

**Goal:** A shippable, verified static build with buffer to spare before the deadline.

- [ ] Full Definition-of-Done pass (§11): offline boot, zero console errors, zero network requests, roundtrip + all-tape tests green.
- [ ] Performance: 60fps on an ordinary laptop with post FX on; auto-degrade (post FX off) under sustained low FPS; draw-call sanity.
- [ ] Fixed-dt independence check: same tape → same result at 30/60/144Hz displays.
- [ ] Playtest (at least one first-time player): swap understood <30s into Level 1; total time 10–15 min; deaths feel fair.
- [ ] Build packaging: production zip (`index.html` at root), size check (≪4 GB), jam page copy (pitch, controls, sponsor-track note if stems shipped).
- [ ] **Submit with ≥12h buffer** before 2026-12-18 23:59 PT; keep the local build runnable for any post-submit fix window jam rules allow.

**Validation criteria:** Every §11 checkbox demonstrably green on the *submitted artifact* (tested from the zip, not the dev server); submission confirmation recorded.

---

## 13. Future Considerations

Post-jam only — none of this is in MVP scope, and none of it may endanger the Dec 18 submission:

- **Gamepad support** (optional per brief): map sticks/buttons onto the same per-tick `InputFrame` — the sim contract already isolates input, so this is a sampling-layer addition.
- **Sponsor-track polish:** if ElevenLabs stems ship in the jam build, post-jam could deepen the reversed-audio identity (per-level stems, dynamic layers).
- **Extra sparks / levels:** a second world after the epilogue ("the lamp relit" chapter) reusing all entities with new combinations.
- **Online leaderboards / cloud saves:** would require a server — explicitly out of the jam design (offline-first); only if post-jam scope ever justifies it.
- **Level editor / sharing:** the `LevelDef` data format is editor-friendly by construction; an editor would be a UI over the same types plus tape-based validation.
- **Mobile/touch:** would need a control redesign (three verbs → touch zones) — a separate product decision, not a port tweak.

---

## 14. Risks & Mitigations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | **Rewind state divergence** — a rewindable entity's state isn't fully captured/restored, so "resume from rewound state" drifts (the roundtrip invariant breaks) | Core mechanic silently unfair/broken; ghost replays diverge | Snapshot struct per entity type is the definition of its dynamic state (reviewed against a per-entity checklist); automated roundtrip test per entity + per level from Phase 1; persistent state kept outside snapshot types so it cannot leak in |
| R2 | **7-day scope crunch** — 10 levels + ghost + assist + audio + polish is a lot for one developer by Dec 18 | Late/unfinished submission (the only total-loss outcome) | Phase plan ships a playable build at every phase boundary; levels are data over shared entities (no per-level code); descoping order pre-agreed: ElevenLabs stems → extra post-FX polish → spark-placement niceties. Never cut: rewind correctness, finale, any level's core lesson |
| R3 | **Audio reversal quality/effort** — live-reversed music can sound muddy; pre-reversed variants double production work | Swap feedback (core juice) feels wrong | Procedural baseline reverses an `AudioBuffer` once at load (instant, exact); swap SFX synthesised with tape-stop tail so it reads correctly in both directions; ElevenLabs stems are enhancement-only with a hard waive-by date in Phase 3 |
| R4 | **Performance** — bloom/postprocessing + trails on low-end laptops drops below 60fps | Judges on ordinary hardware see the worst version | Post FX strictly toggleable + auto-off on sustained low FPS; flat-shape rendering keeps draw calls tiny (target: dozens, not hundreds); Phase 4 includes a low-end check on the submitted artifact |
| R5 | **Determinism across machines/refresh rates** — float or dt leaks make ghost/tests machine-dependent | Ghost desync; scripted tests flaky; PBs meaningless | Integer tick clock is the only time source; input sampled per tick; seeded RNG only (no `Math.random` in sim, lint-enforced); fixed-dt independence test at multiple display rates in Phase 4 |

---

## 15. Appendix

### A. Source brief

This PRD is derived from `half-light-brief.md` (2026-12-11, status: active), which remains the locked design authority. Where this PRD elaborates (architecture, storage schema, phase plan), the brief's numbers, level list, narrative lines, and definition of done govern.

### B. Locked reference values (from the brief)

- Controls: ←/→ or A/D move · Space/↑ jump · Shift or X swap · Esc pause · R restart.
- Run ~9 tiles/s · jump ~3.2 tiles apex · coyote 0.10s · buffer 0.12s · swap cooldown ~80ms, velocity preserved.
- Rewind: 60Hz ring buffer, 6s (10s Assist) · Night replays at 1× · never rewound: player, sparks, opened doors, checkpoints.
- Assist: 0.75× speed, 10s buffer, +1 checkpoint per level.
- 10 levels, 3 sparks each (30 total), 10–15 minute playthrough.
- Jam: OpenGame Game Jam #1, Platformer track, max 2 entries/person, closes **2026-12-18 23:59 PT**, sponsor tracks: ElevenLabs, fal, Meshy.

### C. Assumptions made in this PRD (flagged for review)

1. **Solo developer, Dec 11–18 sprint.** Phases assume one developer working full-time-ish across the 7 days; the plan rebalances hours, not scope.
2. **TypeScript + Vite build output is the jam artifact.** "index.html at root" is satisfied by the production build's root entry; if the jam uploader prefers a single file, assets are inlined at packaging time (Phase 4 check) — gameplay code is unaffected.
3. **Procedural audio is the MVP baseline; ElevenLabs is enhancement-only.** Chosen so the sponsor track can never block submission. If sponsor eligibility turns out to *require* shipped stems, flip the Phase 3 waive-date into a hard milestone (scope change: revisit R2/R3).
4. **Level authoring as typed data modules** (`LevelDef`), not visual/rule files — fastest to author and validate by tape within the sprint.
5. **Ghost storage quantisation** (1/100 tile, flat array, per-tick): levels are short enough that this is a few hundred KB worst-case per PB across all levels — comfortably inside localStorage limits, with quota fallback (§9).
6. **Bloom via Three.js example postprocessing** behind the toggle (vs. hand-rolled shader) — sprint-appropriate; the toggle + auto-degrade contains the performance risk (R4).

### D. Recommended next steps

1. Review this PRD against `half-light-brief.md` (especially Appendix C assumptions) and amend if any call differs.
2. Create the implementation plan from §12: `/plan .agents/PRDs/Half-Light-PRD.md`
3. Scaffold the TypeScript + Vite + Three.js project and start Phase 1 (sim + rewind spike) the same day.
