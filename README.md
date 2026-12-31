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
Side-on broadcast camera; directions are screen directions.
Desktop: WASD move, left click shoot (hold for power), right click pass, Q through pass, E call for the ball,
Shift sprint, Space tackle, Tab switch, wheel zoom.
Touch: left joystick; the right buttons change with play (Shoot/Pass/Through, Call/Switch, or Tackle/Switch) plus Sprint.
Shots go at goal; hold up or down on the stick to pick the corner.

## Co-op (2v2 and 3v3)
Two or three people share one five-a-side team, against other people or the AI. Each has a coloured cursor, nobody can
take a teammate's player, control follows your pass to an AI teammate, and Call asks an AI holder for the ball.
It needs the online server. In the APK, enter its address under Co-op.

## Put the server online
Open https://render.com/deploy?repo=https://github.com/Alvi1768/goli5 (uses `render.yaml`).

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
The 3D pitches are rendered on CI by pushing to the `preview` branch (screenshots land on the `shots` branch).

## Differences from the brief
- **Physics** is a small purpose-built engine, not Rapier/Cannon-es.
- **Networking** uses `ws`, not Socket.IO.
- **Not built yet:** Firebase Auth (email, Google) and Firestore, friends, requests, online status, invitations,
  recent players and public profiles. Accounts are guest-only, kept in the browser.
- **Partial:** tournaments are against AI only; performance options are Low/Medium/High (no model LOD or asset
  compression, as there are no asset files); interpolation but no client-side prediction, so online controls lag
  by your ping plus about 100 ms; kits follow the first player on each side.

## Android APK
To publish an app update, change `VERSION` and push to `main`: GitHub Actions builds the APK and attaches it to a release.
The installed app checks the latest release when it opens, and offers to download and install it.
Matches and the cup work offline; co-op connects to your server.
It is a debug build: remove the old app before installing a newer one.
