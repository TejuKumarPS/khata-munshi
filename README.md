# Khata Munshi

**Your udhaar (credit) book, kept by voice. For every day in a kirana shop, and most of all in the winter and festive rush.**

Live app: **https://khata-munshi.amplify.app**

Built by Vinayak, Tejukumar and Tejaswi (Team Winter Stack) for WeMakeDevs Winter Hacks with AWS, December 2026.

![The Khata Munshi home page](docs/images/home.jpg)

## The problem

Small shops in India sell on trust. A regular takes milk today, says "likh lena" and pays next week, and the shopkeeper writes it in a paper khata. Entries get missed, two customers share the name Suresh, and asking for old dues is awkward.

This happens all year, and it is worst from November to January. Hands are cold and full, the counter is crowded, and weddings, Christmas, New Year, Lohri and Sankranti bring bigger orders. More is sold on udhaar, and more of it is never written down.

## What it does

The shopkeeper says "Suresh ne do sau ka udhaar liya". Khata Munshi asks which Suresh, reads the entry back, and saves it only after a "haan".

| Say this | What happens |
| --- | --- |
| "Kavita ne 120 liye aur Rafiq ne 200 diye" | Two entries from one sentence, saved together after one yes |
| "Who owes me the most?" | Answers from the shop's real balances |
| "Lakshmi ne gajar li" | Asks only for the missing amount |
| "Iqbal gave 1000" (the balance is 780) | Asks if you gave 220 back |
| "Cancel what I just said" | Finds the last entry and asks before removing it |

It understands Hindi, English and a mix of both, and replies in the language you used. It also writes WhatsApp reminders for old dues, shows a short report for each customer, and reads the day's totals aloud.

![The mic, checking two entries from one sentence, the ledger and the reminders](docs/images/app.jpg)

## Architecture

![Architecture: the browser app uses Amplify, Cognito and API Gateway. Two Lambdas use Transcribe, S3, DynamoDB and Polly. Groq and Gemini are outside AWS.](docs/images/architecture.png)

There are no servers to look after. The backend is two AWS Lambda functions, split so that slow AI work never holds up the ledger:

- **`khata-voice`** turns speech into a *proposed* entry. It can read the khata, but it has no code that writes to it.
- **`khata-data`** owns the khata. It saves an entry only when the app sends a confirmed one.

### One spoken entry

```mermaid
sequenceDiagram
    autonumber
    actor S as Shopkeeper
    participant App as App (browser)
    participant V as khata-voice
    participant AI as AI models
    participant D as khata-data
    participant DB as DynamoDB

    S->>App: "Rafiq ne paanch sau diye"
    App->>V: The sound clip
    V->>AI: Whisper: what was said?
    AI-->>App: The words
    App->>V: The words and the last few turns
    V->>DB: Read customers and balances
    V->>AI: What does it mean?
    AI-->>V: A proposal: Rafiq, payment, 500
    V->>V: Check the name, amount and balance in code
    V-->>App: A card to confirm
    App->>D: Speak it
    D-->>S: Polly reads the entry aloud
    S->>App: "Haan"
    App->>D: Save
    D->>DB: Entry and new balance, in one transaction
```

### Why the AI cannot spoil the khata

1. **It only proposes.** The AI's tools can search customers and read entries. None of them can save.
2. **Code checks every proposal.** The customer must exist in this shop and the amount must have been said. If something does not fit, the AI gets one chance to correct it. After that the app asks.
3. **Balances come from the database,** never from the AI.
4. **Nothing is saved without a yes.** A knock or background noise does not count as one.
5. **Nothing is erased.** A cancelled entry is marked and stays visible.

## How we use AWS

Everything runs in Mumbai (`ap-south-1`), except Polly's most natural voice, which is only offered in other regions and is called in Frankfurt.

| Service | What it does here |
| --- | --- |
| **AWS Amplify Hosting** | Builds and publishes the app on every push to `main` |
| **Amazon API Gateway** | The single address for all calls. Checks the login token and limits the request rate |
| **AWS Lambda** | Runs all backend code: `khata-voice` and `khata-data`, Python 3.12 |
| **Amazon DynamoDB** | Keeps shops, customers, entries, reminders and daily summaries. An entry and the new balance are written in one transaction |
| **Amazon Cognito** | Sign-up, email codes, login and password reset |
| **Amazon Transcribe** | Listens when Whisper is busy: live from the browser, or from a recorded clip |
| **Amazon S3** | Holds clips for Transcribe. The bucket is private and deletes them after one day |
| **Amazon Polly** | The assistant's voice, Kajal. Neural voice for Hindi. Generative voice for English, or neural when that is not available |
| **Amazon EventBridge Scheduler** | Prepares reminders at 9 am and the day's summary at 9 pm, India time |
| **Amazon CloudWatch and SNS** | Logs, a dashboard, and an email when a Lambda fails |
| **Amazon Bedrock** | We planned to use it for understanding sentences, but our new AWS account was not given model access in time. The code for it is in place and off by default, so Groq and Gemini do this job for now. Setting `MODEL_ID` on `khata-voice` turns it on |

**Outside AWS:** Groq runs Whisper large v3, which hears the words, and GPT-OSS 120b, which understands them. Google Gemini takes over when Groq is busy. If no AI answers, simple sentences are still read by fixed rules in the app.

**Privacy:** each account has its own shop, taken from the login token and never from what the browser claims. The words spoken, customer names, descriptions and balances are sent to the AI services to understand a sentence. Saved phone numbers are not.

**Cost:** pay per use. AWS Cost Explorer showed $0.00 for 1 to 19 December 2026, within the free tier and credits.

More detail: [docs/aws-resources.md](docs/aws-resources.md), [docs/readme-aws.md](docs/readme-aws.md) and [docs/readme-voice.md](docs/readme-voice.md).

## How well it works

Small tests on our own sentences and recordings, run on 19 December 2026 with free AI limits.

| Test | Right | Typical time |
| --- | --- | --- |
| 15 recorded clips, sound to answer, Groq | 15 of 15 | 1.1 s |
| Same clips, Gemini as the backup | 13 of 15 | 1.5 s |
| 30 new assistant sentences, typed, Gemini | 29 of 30 | 1.1 s |

The instructions changed after some of these runs, and not every set was run again. The misses and all other runs are in [eval/results.md](eval/results.md).

**Known limits:** on the free plan each Groq model allows 10 requests a minute and 100 a day. Listing customers scans the table, which is fine for a few hundred of them and needs a better key beyond that.

## Try it

**Online:** open https://khata-munshi.amplify.app, register with your email, and choose **Load sample customers**: 18 made-up people with 8 weeks of entries, always up to today. The assistant needs a real account. Allow the microphone when asked.

**On your computer,** with a sample shop and no AWS account or keys. You need [Node.js](https://nodejs.org) 22.12 or newer.

```
git clone https://github.com/TejuKumarPS/khata-munshi.git
cd khata-munshi/frontend
npm install
cp .env.example .env
npm run dev
```

On Windows PowerShell, use `Copy-Item .env.example .env` for the fourth line. Check that `.env` says `VITE_USE_MOCK=true`, open http://localhost:5173, and choose **Try the demo shop** (or `demo` / `demo123`).

In this sample mode nothing reaches a server, and the words the mic "hears" are fixed demo sentences. Use **Type instead** to try your own.

| Problem | Fix |
| --- | --- |
| PowerShell blocks `npm` scripts | Use `npm.cmd install` and `npm.cmd run dev` |
| Every screen shows an error | `VITE_USE_MOCK` is not `true`, or `.env` is missing. Restart after changing it |
| The mic does nothing on a phone | Phones allow the mic only over HTTPS. Use the live app |

| Command, inside `frontend/` | What it does |
| --- | --- |
| `npm run build` | Production files in `dist/` |
| `npm test` | Unit tests |
| `npm run typecheck`, `npm run lint` | Code checks |

Backend tests, from the main folder. They use a pretend AWS, so no account is needed:

```
pip install pytest "moto[dynamodb]" tzdata
python -m pytest backend/tests
```

## Connect the app to your own backend

Edit `frontend/.env`, add the lines that are missing, and restart. Every `VITE_` value ends up in public JavaScript, so never put a secret in one.

| Variable | Value |
| --- | --- |
| `VITE_USE_MOCK` | `false` |
| `VITE_API_BASE` | The API Gateway address, with no slash at the end |
| `VITE_USER_POOL_ID`, `VITE_USER_POOL_CLIENT_ID` | The Cognito login pool and its app client |
| `VITE_REQUIRE_LOGIN` | `true` removes the demo login |
| `VITE_STREAMING` | `true` turns on live words from Transcribe. Also needs `VITE_AWS_REGION` and `VITE_COGNITO_POOL_ID`, the Cognito identity pool |
| `VITE_STT` | `transcribe` skips Whisper |

Add your site's address to the CORS origins of API Gateway and of the S3 bucket. The settings of the two Lambdas are in [docs/readme-voice.md](docs/readme-voice.md).

## Deploy

- **App:** push to `main`. Amplify builds and publishes it. The `VITE_` settings live in Amplify under Environment variables.
- **Backend:** with the AWS CLI logged in, run `./scripts/deploy.sh data` and then `./scripts/deploy.sh voice`. Amplify does not deploy these.

## Where things are

```
frontend/src
  voice/        the steps of a spoken entry (a state machine)
  app/          speak, ledger, customer, reminders, today, settings
  site/         home, about, contact, legal pages
  account/      login, shop setup and the session
  ui/           shared pieces: the voice wave, sheets, snow
  lib/          types, wording, sentence rules, formats
  api.ts        every call to the backend
  mock.ts       sample mode, same interface as the API
  sample-shop.json  the sample customers, the same file as backend/shared/sample_shop.json
backend
  voice/        khata-voice: agent.py (the AI), guard.py (the checks), stt.py (listening)
  data/         khata-data: ledger, reminders, summary, speech
  shared/       database, model calls, names and numbers
  tests/        backend tests
eval/           test sentences, clips and results
scripts/        deploy and sample data
docs/API.md     every route and its exact JSON
docs/DESIGN.md  colours, type, layout and motion
```

React 19, TypeScript, Vite and Motion in the app. Python 3.12 and boto3 in the backend.

## Rules when changing the code

1. Nothing is saved without a yes. `POST /voice/interpret` must never write to the database.
2. Balances come from code and the database, never from the AI.
3. Entries are never deleted. A correction marks the old one `voided` and keeps it visible.
4. Money is whole rupees, never decimals.
5. If a route, field or `status` must change, update `types.ts`, `api.ts`, `mock.ts` and `docs/API.md` together.
6. Use made-up names and numbers only. The sample phone numbers are not real customers, so do not send the messages.
7. Never commit keys or `.env`. This repo is public.

Run `git pull` before every `git push`, and start each commit message with `[A]`, `[B]` or `[C]`.

## Licence and credits

Our code is under the [MIT licence](LICENSE): anyone may use it if they keep our names on it.

| What | From | Licence |
| --- | --- | --- |
| Character and shop pictures | Made by us with Google Gemini | |
| Fonts: Plus Jakarta Sans, Instrument Serif, Yatra One, Kalam | Fontsource | SIL Open Font License 1.1 |
| Icons | Phosphor Icons | MIT |
| Service icons in the architecture diagram | AWS Architecture Icons | Belong to Amazon Web Services |
| React, React Router, Motion, Lenis and other packages | npm, listed in `frontend/package.json` | Their own open-source licences |
