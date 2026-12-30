# GOLI 5 — The Streets Are Our Stadium

3D 5v5 Bangladeshi street football for desktop and mobile browsers.

## Setup
Needs Node.js 18 or newer.

    npm install
    npm start          # http://localhost:3000

To play on a phone on the same Wi-Fi, open `http://<computer-ip>:3000`.

## Structure
    shared/sim.js      match engine: physics, rules, AI (used by server and browser)
    shared/kits.js     maps, kits, input cleaning
    server/            Express + WebSocket server, rooms, player store
    client/            menus, Three.js renderer, controls, synthesised audio
    scripts/           builds the single-file offline version into dist/
    tests/             engine and multiplayer tests

## Controls
Desktop: click once to lock the mouse (Esc frees it). WASD move, mouse camera, left click shoot (hold for power),
right click pass, Q through pass, Shift sprint, Space tackle or keeper dive, Tab switch, wheel zoom.
Touch: left joystick, right buttons, swipe the pitch to turn the camera.

## Testing
    npm test

Manual checklist before release (the 3D output has NOT been visually verified yet):
1. Each of the four pitches loads; players, ball, goals and nets are visible.
2. Run, shoot, pass, tackle and keeper dive animations look right.
3. Desktop Chrome, Firefox, Edge: mouse lock and all keys.
4. Android Chrome, including a low-end phone: joystick + button together, frame rate on Low.
5. Two devices: create a room, join by code, start, turn off Wi-Fi on one for 10 s, confirm it rejoins.

## Deployment
The server serves the client too, so one Node host with WebSocket support is enough (Render, Railway, Fly.io, a VPS).
- Build: `npm install`; start: `npm start`; health check: `/health`.
- Use HTTPS. Run ONE instance: rooms live in memory.
- `PORT`, `DATA_DIR` (must be a persistent disk, or stats are lost on redeploy).
- Separate static hosting: upload `client/`, `shared/` (at /shared) and `node_modules/three/build` (at /vendor/three);
  set `window.GOLI_SERVER` in `client/config.js`, and `ALLOWED_ORIGINS=https://your-site` on the server.

## Data structure (`data/players.json`)
    { "<playerId>": { id, tokenHash, name,
        stats:   { matches, wins, losses, draws, goals, assists, cleanSheets, rating },
        history: [ { at, result, score, goals, assists, delta } ] } }

Only online matches are recorded, by the server. Rating starts at 1000: Elo result plus a capped bonus for goals,
assists and clean sheets; matches without human opponents count 30%.

## Differences from the brief
- **Physics** is a small purpose-built engine, not Rapier/Cannon-es.
- **Networking** uses `ws`, not Socket.IO.
- **Not built yet:** Firebase Auth (email, Google) and Firestore, friends, requests, online status, invitations,
  recent players and public profiles. Accounts are guest-only, kept in the browser.
- **Partial:** tournaments are against AI only; performance options are Low/Medium/High (no model LOD or asset
  compression, as there are no asset files); interpolation but no client-side prediction, so online controls lag
  by your ping plus about 100 ms; kits follow the first player on each side.

## Android APK
GitHub Actions (`.github/workflows/apk.yml`) builds an offline APK on every push to `main` and attaches it to a release.
It contains practice, custom matches and the cup; online play is not in the APK yet.
It is a debug build: remove the old app before installing a newer one.
