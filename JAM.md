# Half-Light — jam submission copy

## Pitch

**Day runs forward. Night runs backward. You are the only thing that doesn't rewind.**

Half-Light is a precision platformer about a small light crossing ten rooms where
the world remembers backward. Run, jump, and swap: Night replays history in
reverse while you keep moving through it. Rewind a bridge before it collapses,
ride a lift back up, slip behind a stalker, and escape the one shape that is not
part of the past.

## Controls

- Move: `←` / `→` or `A` / `D`
- Jump: `Space` or `↑`
- Swap Day / Night: `Shift` or `X`
- Pause: `Esc`
- Restart level: `R`

Keyboard only, in a desktop browser. Three verbs: move, jump, swap.

## What is in the build

- Ten levels, three hidden sparks per level (30 total), checkpoints, per-level
  best times, PB ghosts, and Assist mode.
- Title, level grid, HUD, pause, level-complete, narrative and epilogue screens.
- Day/Night palette swap with afterimage and reversed procedural audio.
- The finale chaser is persistent: Night never rewinds it.
- All art and audio are generated in the browser. No external textures, fonts,
  audio files, analytics, accounts, or runtime API calls.

## Build and package

```sh
npm ci
npm run verify:jam
```

`verify:jam` runs the production build, writes
`artifacts/half-light-jam.zip`, reopens the zip, serves its extracted contents
over HTTP, checks `GET /health` (`200 ok`) and `GET /` (`Half-Light`), and
replays all ten authored level tapes to `GoalReached`.

Individual steps:

```sh
npm run build                       # Vite static output in dist/
npm run package:jam                 # build + artifacts/half-light-jam.zip
npm run package:jam -- --no-build   # package the existing dist/
npm run serve:jam                   # serve dist/ with /health
```

The zip has `index.html` at its root, needs no server code, and must stay under
10 MB (the current build is well under 1 MB). Extract it anywhere and serve the
folder as static files; the game boots offline with zero requests after the
initial HTML/JS/favicon load. Asset URLs are relative, so the folder also
works served from a sub-path of the jam host.

## Verification notes

- `npm test` covers the simulation, rewind roundtrip, all ten scripted tapes,
  persistence, audio, post FX, UI flow, and packaging helpers.
- `npm run check:determinism` rejects ambient randomness and wall-clock reads in
  simulation and entity code.
- Post FX is on by default, toggleable from pause, and auto-degrades to the flat
  renderer if the composer cannot start or FPS stays below 45 for three seconds.
- Audio unlocks on the first key/pointer interaction, as browsers require; no
  audio asset is fetched.

## Sponsor-track note

The shipped build uses procedural WebAudio only. ElevenLabs stems are an
optional enhancement generated offline and are not required for this entry; no
API key or runtime API call is present in the artifact.
