# Khata Munshi

A credit (udhaar) ledger for kirana shops that you run by talking. Say "Ramesh ne do sau ka udhaar liya". The app asks which Ramesh, reads the entry back, and saves it only after a yes.

Built by Team Winter Stack for WeMakeDevs Winter Hacks with AWS, December 2026.

## Status

| Part | Folder | Owner | State |
| --- | --- | --- | --- |
| Frontend | `frontend/` | C | **Ready.** Every screen works on a built-in sample shop |
| Voice and AI (Lambda `khata-voice`) | `backend/voice/` | A | Not in the repo yet |
| Ledger and data (Lambda `khata-data`) | `backend/data/` | B | Not in the repo yet |
| Shared Python (`llm.py` A, `db.py` and `http.py` B) | `backend/shared/` | A, B | Not in the repo yet |
| Accuracy tests | `eval/` | A | Not in the repo yet |
| Deploy and seed scripts | `scripts/` | B | Not in the repo yet |

**All data you see in the app today is dummy data.** The customers, balances and voice answers come from `frontend/src/mock.ts`, which runs inside the browser. Nothing reaches a server. When your API is ready, the settings file switches the app over to it.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.12 or newer, and Git. No AWS account or keys.

```
git clone https://github.com/TejuKumarPS/khata-munshi.git
cd khata-munshi/frontend
npm install
```

Copy the settings file. On Windows PowerShell:

```
Copy-Item .env.example .env
```

On Mac, Linux or Git Bash:

```
cp .env.example .env
```

Open `.env`, check that it says `VITE_USE_MOCK=true`, then start the app:

```
npm run dev
```

Open http://localhost:5173 in Chrome or Edge, and log in with ID `demo` and password `demo123`. Allow the microphone when asked. Press `Ctrl+C` in the terminal to stop.

| Problem | Fix |
| --- | --- |
| `npm` is not recognised | Install Node.js, then open a new terminal |
| PowerShell blocks `npm` scripts | Use `npm.cmd install` and `npm.cmd run dev` |
| Every screen shows an error | `VITE_USE_MOCK` is not `true`, or `.env` is missing. Restart `npm run dev` after changing it |
| Port 5173 is busy | Open the address that the terminal prints |
| The mic does nothing on a phone | Phones allow the mic only over HTTPS. Use `localhost` on a laptop |

In sample mode the mic really records, but the words it "hears" are fixed demo sentences, in order. Use **Type instead** to try your own:

- `Ramesh ne do sau ka udhaar liya` (two customers are called Ramesh, so it asks which one)
- `Aslam ne paanch sau rupaye wapas diye`
- `How much does Vikram owe?`

### Other commands

Run these inside `frontend/`.

| Command | What it does |
| --- | --- |
| `npm run build` | Production files in `dist/` |
| `npm test` | Unit tests for the sample shop |
| `npm run typecheck` | TypeScript, strict |
| `npm run lint` | Code checks |

## For the backend and AI teammates

Read [docs/API.md](docs/API.md) first. It lists every route the app calls, who owns it, and the exact JSON. Three files are the source of truth in code:

| File | Use it for |
| --- | --- |
| `frontend/src/lib/types.ts` | The exact shape of every request and response |
| `frontend/src/api.ts` | The paths, methods, headers, timeouts and error handling |
| `frontend/src/mock.ts` | A working example of every answer, with the 12 sample customers |

### Connect the app to your API

Edit `frontend/.env` and restart `npm run dev`:

| Variable | Value |
| --- | --- |
| `VITE_USE_MOCK` | `false` |
| `VITE_API_BASE` | The API Gateway URL, with no slash at the end |
| `VITE_DEMO_KEY` | The value your API expects in the `x-demo-key` header. Remove it once every route uses login |
| `VITE_STREAMING` | `true` only once `frontend/src/stream.js` exists (see docs/API.md) |
| `VITE_REQUIRE_LOGIN` | `true` allows real accounts only. Anything else also offers the demo shop |
| `VITE_USER_POOL_ID` | The login pool, from `docs/aws-resources.md`. Not the identity pool, which is only for live transcription |
| `VITE_USER_POOL_CLIENT_ID` | The login pool's app client, from the same file |

Add `http://localhost:5173` to the CORS origins of API Gateway and of the S3 audio bucket. Every `VITE_` value ends up in public JavaScript, so never put a real secret in one.

### How a sentence is read

`POST /voice/interpret` asks an AI model on Amazon Bedrock. When it answers `unclear`, the app tries fixed rules of its own, in `src/lib/read.ts`. They cover simple sentences in English, Hinglish and Hindi, and ask again when a sentence could mean two things. Nothing is saved before the shopkeeper confirms. Accuracy numbers from `eval/` measure the API only, not these rules.

### Login and register

With `VITE_USER_POOL_ID` and `VITE_USER_POOL_CLIENT_ID` set and sample mode off, people can register, confirm their email with a code, log in, and reset a forgotten password. Amazon Cognito does all of it. The app never stores a password.

Beside that there is a demo login: **Try the demo shop**, or `demo` / `demo123`. It is checked in the browser and protects nothing. `VITE_REQUIRE_LOGIN=true` removes it. Sample mode has only the demo login.

Calls from a real account carry `authorization: Bearer <ID token>`. If the server answers 401, the app goes back to the login page and says the session ended. The screens have been tested only with made-up server replies, not yet with a real new account.

**Today the API checks the token only on `/me` and `/shop`.** On every other route the demo key opens the shared demo shop, so every account sees the same customers. To give each account its own shop:

1. **B:** put the Cognito authorizer on every route except `OPTIONS` and the two health checks.
2. **C:** set `VITE_REQUIRE_LOGIN=true`, remove `VITE_DEMO_KEY`, rebuild and redeploy.

Do both together. Google sign-in is not built yet.

## Rules when changing the code

These are for people and for coding assistants working in this repo.

1. Stay in your own folder. Ask the owner before changing someone else's.
2. Do not rename a route, field or `status`. If one must change, agree in the group, then update `types.ts`, `api.ts`, `mock.ts` and `docs/API.md` together.
3. Nothing is saved without a yes. `POST /voice/interpret` must never write to the database.
4. The model only extracts the intent, name, amount and note. Balances and spoken sentences come from code and the database.
5. Entries are never deleted. A correction marks the old entry `voided` and keeps it visible.
6. Money is whole rupees. Never use decimals.
7. Text shown or spoken is English. The app must understand English, Hindi and a mix of both.
8. Fields ending in `_hi` keep their names but are never shown on screen. `message_hi` and `text_hi` hold English text.
9. Use fake names only, with no phone numbers.
10. Never commit keys or `.env`. This repo is public.

Work on `main`, run `git pull` before every `git push`, and start each commit message with `[A]`, `[B]` or `[C]`.

## Pages

| Address | Page |
| --- | --- |
| `/` | Landing page |
| `/#/about`, `/#/privacy`, `/#/terms` | About and legal pages |
| `/#/login`, `/#/setup` | Login and shop setup |
| `/#/app/speak` | Speak or type an entry |
| `/#/app/ledger` | All customers |
| `/#/app/ledger/:id` | One customer's account |
| `/#/app/reminders` | WhatsApp reminders |
| `/#/app/today` | The day's totals, read aloud |

## Where things are

```
frontend/src
  api.ts        every ledger and voice call
  mock.ts       the sample shop, same interface as the API
  audio.ts      recording, mic level, playback
  account/      login, shop setup and the session
  app/          speak, ledger, customer, reminders, today, settings, menu
  site/         landing page, about, legal pages
  voice/        the steps of a voice entry (a state machine)
  ui/           shared pieces: wave, sheet, picture, amount pad
  lib/          types, wording, formats, motion, shared shop data
  styles/       base.css (tokens), app.css, site.css, account.css
docs/API.md     the contract between the app and the backend
docs/DESIGN.md  colours, type, layout and motion
frontend/public/brand/  the logo as SVG. After changing one, run `npm run icons` to remake the icon files
tools/lines.py  draws the line pattern on the red backgrounds
```

Still placeholders: the team names and the contact address on the About page.

## Deploy the frontend (Amplify Hosting)

Live app: https://khata-munshi.amplify.app

Amplify is connected to this repo, so every push to `main` builds and publishes the app. No zip upload. The `VITE_` settings live in Amplify under Environment variables. Changing one needs a new build.

If the address changes, add the new one to the CORS origins of API Gateway and of the S3 audio bucket.

Addresses use a hash (`/#/app/speak`), so no rewrite rules are needed.
