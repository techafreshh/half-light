---
type: project
created: 2026-12-11
status: active
tags: [game-dev, threejs, platformer, opengame-jam, build-brief]
---

# Half-Light — Final Game Brief

**Jam:** OpenGame Game Jam #1 (opengame.io) — Platformer track. $100K cash pool, 10 genre tracks + sponsor tracks (ElevenLabs, fal, Meshy). Max **2 entries per person**, entries close **2026-12-18 23:59 PT**. Browser game, desktop keyboard, individual creator.

**Locked decisions:** tight-but-fair difficulty · flat vector minimal art · small narrative frame · glowing wisp protagonist · hidden sparks + speedrun ghost + assist mode · un-rewindable chase finale · 10–15 minute playthrough · title: **Half-Light** · engine: **Three.js** (orthographic 2D).

## 1. Pitch

A precision 2D platformer where Day runs forward and Night runs backward. You are the only thing that doesn't rewind.

You're the last glow of a lamp that went out long ago, moving through a world whose past is being eaten. Night shows you what was there a moment ago; the dark shape that hunts you in the finale is what's left when the past is gone.

## 2. Fantasy & feel

You feel like you're running on top of a tape. Day is snappy and forward-driving; Night is hypnotic, slightly underwater, the world flowing past you in reverse. The loop is *"wait, I can undo that"* → the click of a rewind landing exactly right → *one more try*.

Design against: **snappy, readable, hypnotic, fair.** Never: floaty, punishing, confusing.

**Difficulty (tight but fair):** hard execution, generous forgiveness. Coyote time, jump buffering, checkpoints before long gauntlets, sub-half-second respawn. Deaths are cheap; mistakes are the player's, never the controls'.

## 3. Core mechanics

**Controls (keyboard only):** move ←/→ or A/D · jump Space/↑ (variable height) · swap Shift or X · pause Esc · restart R.

**Movement (starting values, tunable; 1 tile ≈ player height):**
- Run ~9 tiles/s, near-instant ground acceleration, ~70% air control
- Jump ~3.2 tiles apex, asymmetric gravity (fast fall), coyote 0.10s, buffer 0.12s
- Swap: instant, ~80ms cooldown, **preserves velocity exactly**
- Three verbs total. No dash, no double jump, no combat.

**The rewind:**
- World recorded at fixed 60Hz into a ring buffer, **6s deep** (10s in Assist).
- In Night the world replays backward at 1×; you move freely and forward.
- Swapping back to Day **resumes the world forward from the rewound state**: a true undo, not a preview.
- **Never rewound:** you, sparks, opened doors, checkpoints. Progress is permanent; the world around it isn't.
- Hazards still hurt in Night, but retrace a perfectly predictable path. Night is information, not forgiveness.
- The trail fades mint → red as history ages out of the window (the red-trail level teaches this).
- Visible buffer + finite depth is supported by the fiction: something is eating the past.

**Death & respawn:** freeze-frame, particle burst, respawn from checkpoint in <0.5s. Death counter per level.

## 4. Levels & narrative (10 levels, 10–15 min)

1. **Swap** — static geometry, reach a ledge that only exists in the other layer.
2. **Momentum** — jump, swap mid-air, land where a platform stood a second ago.
3. **The elevator** — ride a lift down in Day; in Night ride it back up.
4. **The stalker** — an enemy advances in Day, retreats in Night. Slip behind it.
5. **The bridge** — a bridge collapses in Day; rewind to cross it in Night.
6. **The cannon** — bullets fly home in Night. Thread the gap.
7. **The window** — a long Day sequence where the history you need is aging out of the buffer.
8. **The chain** — mid-air swap chains over a chasm of shrinking platforms.
9. **The knot** — enemy + elevator + crumbling floor, no hints.
10. **The finale** — the un-rewindable chase: a black shape exists outside the history, so Night doesn't un-chase it. Escape, then an epilogue screen.

**Narrative frame** (2–3 lines between levels, no cutscenes):
- After 1: *"The lamp went out a long time ago. You're what's left of it."*
- After 5: *"The dark remembers backward. Something down there is eating the rest."*
- After 9: *"It isn't part of the past. It's what's left when the past is gone."*
- Epilogue: *"You were the last light of a small lamp. It's enough."*

## 5. Art direction

Flat geometric shapes, thick confident outlines, no textures. **Day:** cream background, coral/amber platforms, warm haze. **Night:** deep navy, mint/violet geometry, faint stars, ghost trails on everything rewinding. Player: glowing wisp with squash-and-stretch, accent color inverts on swap. Orthographic side-view camera, subtle shape parallax, slight shake on land/death. Post FX: afterimage on swap, bloom on the wisp, mild chromatic aberration + vignette only in Night.

## 6. Audio

One looping soundtrack; on swap to Night, music and SFX reverse (or a pre-reversed variant) and pitch-slip back on return. SFX: jump, land, swap (whoosh with tape-stop tail), death, spark, door. ElevenLabs for stems/texture (sponsor-track entry).

## 7. UI/UX & extras

- Title screen: "Half-Light" logo, the "I" flickering forward/backward.
- Level grid: 10 tiles with lock state, **sparks** (3 hidden per level), best time, deaths.
- HUD: tiny timer/deaths top-center. No health bar (one hit = death).
- Complete card: time, deaths, sparks. Pause: Resume / Restart / Ghost on-off / Assist on-off / Quit.
- **Speedrun ghost:** PB replays as a translucent wisp trail (position snapshots at 60Hz, localStorage; deterministic sim makes it exact).
- **Assist mode:** 0.75× game speed, 10s rewind buffer, extra checkpoint per level. Toggleable anytime.

## 8. Technical

- **Three.js**, orthographic camera as 2D renderer; fixed-timestep 60Hz simulation (accumulator) decoupled from render, fully deterministic (required for the rewind).
- All art procedural (shapes + shaders), no external textures. One embedded sans font.
- Desktop browser only, keyboard only: no account, no server, no ads, no payments; first frame draws offline; responsive to window resize.
- 60fps on an ordinary laptop, low draw calls, post FX toggleable.
- Static build, `index.html` at root, well under jam limits (4 GB packed).
- Persistence: localStorage for sparks, best times, ghost, settings.

## 9. Out of scope

Combat, inventory, cutscenes, multiplayer, mobile, level editor, gamepad (optional later), anything beyond the epilogue's four lines.

## 10. Definition of done

- Boots offline with no console errors; renders the title screen.
- All 10 levels completable by a scripted input sequence (determinism doubles as the test suite).
- Rewind roundtrip: rewind X seconds, then play X seconds forward → identical world state.
- No network calls; no external assets beyond audio/fonts.
- 60fps budget met; ghost, sparks and assist all persist across reloads.
- A first-time player finishes in 10–15 minutes and understands swap within 30 seconds of level 1.
