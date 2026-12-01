# Cozy Hangout World — Public Version (v1.5)

A standalone, deploy-ready copy of Cozy Hangout World that can live on the
public internet, so **anybody** who installs it gets their **own** player and
shares **one** town with everyone else.

This fixes the v1.4 problem (Marcita's install showed George's player)
because v1.4 saved everything inside one phone. Here, the town lives on
this server instead:

- **Your own profile/persona** — each install creates its own player
  (name, look, color) with **500 starter coins**, remembered on that
  device by a private token, so you always come back as *you*.
- **One shared world** — Town Square, Cozy Café, Central Park, Job Center,
  Cozy Shop, Cozy Lane, plus lounges in New York, Los Angeles, Chicago,
  Miami, Nashville, and Seattle.
- **Presence** — see who is in town, who is online, and who is in the
  same place as you.
- **Town Phone chat** — one shared chat for the whole town.
- **Jobs** — café help, deliveries, park cleanup, DJ sets pay pretend
  coins (with a short rest between shifts).
- **Shop** — hats and clothes (Baseball Cap, Party Hat, Sunglasses, Cozy
  Hoodie), plus a Bicycle, Scooter, and Cozy Car.
- **Houses** — Cozy Lane houses (Cottage, Family House, Lake House);
  buying one records the owner's name for everyone to see, and a sold
  house can't be bought twice.
- **Family-friendly, no real money.** Coins are pretend and can only be
  earned in-game. Nothing in this game takes a payment.

## Files

| File | What it is |
|---|---|
| `server.js` | The whole server. Zero dependencies — plain Node.js (v18+), no `npm install` of packages needed. |
| `public/index.html` | The game client (one page, works in a phone browser). |
| `data/db.json` | The saved world (players, chat, house owners). Created automatically. Set the `DATA_DIR` environment variable to point it at a persistent disk/volume. |
| `test/smoke-test.js` | End-to-end test: `npm test`. |
| `render.yaml` / `Procfile` | Ready-made deploy settings for Render / Railway-style hosts. |
| `package.json` | `npm start` runs the server on the host's `PORT`. |

Run it locally:

```bash
npm start          # then open http://localhost:3000
npm test           # runs the two-player end-to-end test
```

## Test results (2026-11-27, local)

All 14 checks passed (`npm test`), including: two **distinct** players
joining (separate identities and tokens — the exact v1.4 bug), 500 starter
coins each, duplicate names refused, presence (one player sees the other
at the Café, online), chat delivered between players, a job paying
+40 coins, a shop purchase (Baseball Cap, balance and inventory correct),
persistence across a full server restart, and a house purchase with the
owner recorded for the other player to see (and not re-sellable).
The homepage and game catalogue were also verified over HTTP (200 OK).

**Not yet verified:** anything on a real public host, on Marcita's phone,
or inside the Android app — that needs the hosting step below first.

## Putting it live — hosting options (free / no-card first)

The game needs a small always-on Node server with a public HTTPS address.
Options checked 2026-11-27 (free tiers change often — re-check at signup):

1. **Railway (recommended first try)** — railway.com
   - Free plan: **no credit card required**. New accounts get a 30-day
     trial with a one-time $5 credit, then a Free plan with $1/month of
     usage. Services sleep when idle on Free and wake on the next visit.
   - Has **volumes (persistent storage)**, so the saved world
     (`DATA_DIR`) can survive restarts — set `DATA_DIR` to the volume
     mount path in the service settings.
   - Caveat: on the $1/month Free plan the game may stop late in the
     month if credit runs out; fine for testing with Marcita.
2. **Render** — render.com
   - Free web service: **no credit card required**, 750 free hours/month,
     public `*.onrender.com` address.
   - Caveats: the service **sleeps after ~15 minutes idle** (first visit
     after that takes ~a minute to wake), and the free filesystem is
     **ephemeral — the saved world resets when the service restarts**.
     Good for a first look, not for a lasting town. `render.yaml` in this
     folder is already set up for it.
3. **Fly.io** — fly.io — can run this app, but its free allowances have
   changed over time and a card is commonly required; listed third for
   that reason.
4. **George's own computer / mini PC at home** — free, and the world is
   fully persistent, but the address changes and the machine must stay
   on; better as a later option with a tunnel service. Not recommended
   as the first step.

### Exactly what George needs to do (Railway route)

Abby cannot create this account for George — it has to be his.

1. On his phone or computer, go to **railway.com** and choose
   **Sign up / Login with GitHub** (his GitHub is already authorized;
   if asked, approve the Railway app). No card is asked for on the
   free/trial path — if a card is ever demanded, stop and tell Abby.
2. Tell Abby: **"Railway is ready."** Abby then hands over this folder
   as a GitHub repo (or a zip) with the deploy settings filled in.
3. In Railway: **New Project → Deploy from GitHub repo**, pick the
   Cozy Hangout repo, and let it build (it auto-detects Node and runs
   `npm start`).
4. In the service's **Settings → Networking**, click **Generate Domain**.
   That creates the public address, like
   `https://cozy-hangout-world-production.up.railway.app`.
5. (For a lasting world) In **Settings**, add a **Volume** mounted at
   `/data`, and set the variable `DATA_DIR` to `/data`.
6. Send Abby that public address. She will test it from outside with
   two test players before anything is shared with Marcita.

**Nothing to buy at any step.** If George later wants the town awake
24/7 with no sleep and a guaranteed-lasting world, hosts charge roughly
$5–7/month for that — that decision is George's alone, later, and is
NOT needed to test with Marcita.

## After it's live — the v1.5 Android APK for Google Drive

Once a public address exists:

1. Abby rebuilds the thin Android app (same project as v1.4, same
   signing key) so it simply opens the public game address in a
   full-screen app view. The app itself holds no town data — the town
   is on the server — so George's install and Marcita's install each
   ask the player to create **their own** profile on first run.
2. **Version numbers:** the APK must be **versionName 1.5 /
   versionCode 6** (v1.4 was versionCode 5) so it installs *over* the
   old copy without uninstalling first.
3. **⚠️ The file MUST be named with `.apk` at the end**
   (e.g. `CozyHangoutWorld-1.5.apk`). Lesson from v1.4: the file once
   arrived on George's phone *without* the `.apk` extension, Android
   treated it as a document and only offered Google/Google Wallet to
   open it, and it would not install until George renamed it to add
   `.apk`. Every future build must be checked for the extension before
   it is sent or uploaded.
4. Abby uploads the finished `.apk` to George's Google Drive; George
   shares it with Marcita himself; she installs it, creates her own
   player, and the two of them test chat, jobs, shopping, and a house
   purchase together.
5. Later, the same public server is what a Google Play Store release
   would point at — Play submission is a separate, later step and
   nothing is submitted anywhere by this project today.
