# DEDBOOTH

Online photobooth. Take photos alone, or open a private room and come out in one photograph with someone far away.

```sh
npm install
npm run dev      # http://localhost:5173 (web) + :8787 (rooms)
npm run build && npm start   # production, everything on :8787
npm test         # unit tests
```

Browsers allow the camera only on `localhost` or HTTPS. To use a phone or invite someone, serve it over HTTPS.

## Screens

- `/` is the booth (`src/pages/Guided.tsx`): name, invite, strip or grid, effect, background, pose ideas (two people), timed photos, download. `/j/<room>` is the same flow for the invited person.
- `/welcome`, `/about` and `/privacy` are plain pages.

Photos exist only in the open page. There is no gallery and nothing is stored, apart from the typed name.

## How it works

- `src/core/engine.ts`: WebGL 2 compositor. Background, shadows, cut-out people, light matching, then one filter pass.
- `src/core/segment.ts`: MediaPipe person segmentation, on the device. A small model runs live, a larger one runs on each captured frame.
- `src/core/nearness.ts`, `src/core/pose.ts`: who is in front, decided per body part. MediaPipe Pose (on the device) finds arms and hands. A sideways arm goes behind the other person once its hand has passed their middle, and the hand stays in front; an arm towards the camera goes in front. The engine compares the two people pixel by pixel and adds a contact shadow. Positions go to the partner over a WebRTC data channel, and with each captured frame.
- `src/core/look.ts`: the `Look` object is the recipe for a picture, shared between both people. Also places people by head size.
- `src/core/useBooth.ts`: camera, room, countdown and capture. `src/core/print.ts` lays out the strip or grid and types the caption.
- `src/net/room.ts`: WebRTC between the two browsers. On capture each side sends its original frame and mask, so both render the same full-quality photo.
- `server/`: used by `npm run dev`, or for hosting without Supabase. Serves the build and relays room messages. Rooms are in memory only, so run a single instance. It never receives images.

- `src/net/link.ts` and `src/net/supabase-link.ts`: the two ways a room can pass messages, the Node server or Supabase.

## Host on Vercel and Supabase

1. **Supabase**: create a project. In SQL Editor, paste all of `supabase/setup.sql` and press Run. In Realtime Settings, make sure public access to channels is allowed. Copy the project URL and the *publishable* key. Never put the secret key in this app.
2. **Vercel**: import the GitHub repository. Before deploying, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` as environment variables. `vercel.json` covers the rest. After changing a variable, redeploy, because the values are built into the page.
3. Open the `https://` address, invite someone, and test from a second network.

Channels are public but have a secret random name, which the database gives only to the two people holding a seat. Someone who once held the guest seat could still know it, so open a new room if that matters.

A custom Supabase domain must be added to `connect-src` in `vercel.json`. This setup has no TURN relay, so some strict office and mobile networks will not connect.

## Host on one Node server instead

Leave the Supabase variables out and run `npm run build && npm start`. These settings apply only to that server:

| Name | Use |
| --- | --- |
| `PORT`, `HOST` | Listen address. Default `0.0.0.0:8787` |
| `ALLOWED_ORIGIN` | Public origin, such as `https://booth.example.com`. Set this in production |
| `TRUST_PROXY` | Set to `1` behind a reverse proxy, so rate limits use the visitor's address |
| `STUN_URL` | Defaults to Google's public STUN server. Empty turns it off |
| `TURN_URL`, `TURN_SECRET` | coturn with `use-auth-secret`. Needed for people on strict office or mobile networks |

## Browser tests

`tests/e2e.mjs` drives a Chromium browser with fake cameras (MJPEG files):

```sh
npm run build
BROWSER_PATH=/usr/bin/brave-browser node tests/e2e.mjs together /tmp/out a.mjpeg b.mjpeg   # or: solo, pages

# The same through Supabase's side, using an embedded Postgres and a stand-in for Realtime:
VITE_SUPABASE_URL=http://localhost:8812 VITE_SUPABASE_PUBLISHABLE_KEY=test npx vite build --outDir /tmp/dist-sb
BACKEND=supabase DIST=/tmp/dist-sb TEST_PORT=8812 node tests/e2e.mjs together /tmp/out a.mjpeg b.mjpeg
```

Background photos are CC0 from StockSnap, credited in `src/photo-backgrounds.json` and on the About page.
