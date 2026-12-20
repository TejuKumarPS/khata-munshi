# Khata Munshi — AWS Resources

Region for all resources: **`ap-south-1` (Asia Pacific, Mumbai)**. `khata-data` also calls Polly's generative voice in `eu-central-1` (Frankfurt), which needs no resource there.

> **Security note:** Never commit IAM access keys, API keys, or passwords to this file. All protected API routes require a verified Cognito ID token (`Authorization: Bearer <ID token>`).

## Core Endpoints & IDs (for Team Integration)

| Resource | Name / ID | Region | Purpose |
| --- | --- | --- | --- |
| **HTTP API (`khata-api`)** | `https://2oitt63n9c.execute-api.ap-south-1.amazonaws.com` | `ap-south-1` | Shared backend base URL (`ANY /voice/{proxy+}` → `khata-voice`, `ANY /{proxy+}` → `khata-data`, CORS enabled) |
| **Cognito User Pool** | `khata-web` (`ap-south-1_Hj4MeNtgN`) | `ap-south-1` | Email + password login (JWT authorizer on API Gateway) |
| **Cognito App Client ID** | `thgi64a6uku746gmrtkfjifem` | `ap-south-1` | SPA client ID (no secret, 30-day refresh token) |
| **Cognito Identity Pool** | `khata-identity-pool` (`ap-south-1:42f027ac-bb73-4492-a72a-31679f97f305`) | `ap-south-1` | Temporary unauthenticated credentials for browser live-streaming to Amazon Transcribe only |
| **S3 Audio Bucket** | `khata-munshi-audio-k7m2p9` | `ap-south-1` | Private bucket (Block Public Access ON, CORS for `PUT`/`GET`/`HEAD`, `expire-1-day` lifecycle rule) |

## Compute & Roles

| Resource | Name | Region | Purpose |
| --- | --- | --- | --- |
| **Lambda (`khata-data`)** | `khata-data` (Python 3.12, `x86_64`, 512 MB, 30s timeout) | `ap-south-1` | Per-shop ledger API (`/me`, `/shop`, `/ledger`, `/entries`, `/customers`), Polly `/speak`, `/reminders`, `/summary`, `/demo/reset` |
| **Lambda (`khata-voice`)** | `khata-voice` (Python 3.12, `x86_64`, 512 MB, 60s timeout) | `ap-south-1` | The assistant (`/voice/interpret`), Whisper (`/voice/whisper`), upload URLs and Amazon Transcribe jobs. Calls Groq and Gemini. Bedrock only if `MODEL_ID` is set |
| **Lambda Execution Role** | `khata-lambda-role` | Global (IAM) | Shared execution role (`AWSLambdaBasicExecutionRole`, DynamoDB, S3, Transcribe, Polly, Bedrock) |
| **Cognito Guest Role** | `khata-guest-role` *(auto-created guest role)* | Global (IAM) | Inline policy allowing only `transcribe:StartStreamTranscription` and `transcribe:StartStreamTranscriptionWebSocket` |

## Database (DynamoDB, On-Demand)

All customer/entry/reminder/summary partition keys are prefixed with `<shop_id>#` inside `backend/shared/db.py`.

| Table | Partition Key | Sort Key / Index | Purpose |
| --- | --- | --- | --- |
| `khata_shops` | `shop_id` (String) | — | One row per user shop (`shop_id`, `shop_name`, `created_at`) |
| `khata_customers` | `customer_id` (String) | — | Shop customer profiles (`<shop_id>#c001`, `shop_id`, `name`, `name_hi`, `description`, `description_hi`, `phone`, the running `balance`, `created_at`) |
| `khata_entries` | `customer_id` (String) | `ts` (String) + GSI `by_day` (`day`, `ts`, All) | Udhaar/payment entries, voiding/corrections, and daily index for summaries |
| `khata_reminders` | `customer_id` (String) | — | Overdue customer reminders (`message_hi`, `whatsapp_url`, `balance`, `days_since_last_entry`) |
| `khata_summaries` | `date` (String) | — | Daily store summary snapshots (`<shop_id>#YYYY-MM-DD`, totals, `top_dues`, `text_hi`) |

## Account, Access & Cost Safety

| Resource | Name | Region | Purpose |
| --- | --- | --- | --- |
| **IAM Users** | `khata-a`, `khata-b`, `khata-c` | Global (IAM) | Console/CLI access for the 3 team members (delete after hackathon) |
| **AWS Budget** | Monthly cost budget (`10 USD`) | Billing | Email alert to all 3 team members |

## Scheduled, Security & Monitoring Resources

| Resource | Name / Setting | Region | Purpose |
| --- | --- | --- | --- |
| **API Gateway Authorizer** | `khata-cognito` (JWT, issuer `https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_Hj4MeNtgN`, audience `thgi64a6uku746gmrtkfjifem`) | `ap-south-1` | Verifies Cognito ID tokens before invoking Lambda on all routes (`GET /me`, `POST /shop`, `ANY /{proxy+}`, `ANY /voice/{proxy+}`). Open routes: `GET /health`, `GET /voice/health`, `OPTIONS /{proxy+}`, `OPTIONS /voice/{proxy+}`. Legacy `DEMO_KEY` and `x-demo-key` CORS header removed after cutover. |
| **EventBridge Schedule** | `khata-reminders-daily` (`0 9 * * ? *`, `Asia/Kolkata`) | `ap-south-1` | Invokes `khata-data` with `{"task": "reminders"}` daily at 9:00 AM IST |
| **EventBridge Schedule** | `khata-summary-daily` (`0 21 * * ? *`, `Asia/Kolkata`) | `ap-south-1` | Invokes `khata-data` with `{"task": "summary"}` daily at 9:00 PM IST |
| **API Throttling** | `$default` stage: rate `20`, burst `40` | `ap-south-1` | Caps runaway API and AI usage |
| **CloudWatch Dashboard** | `khata-munshi` | `ap-south-1` | Tracks Lambda invocations, errors, duration, and API Gateway metrics |
| **CloudWatch Alarms** | `khata-data-errors`, `khata-voice-errors` (`Errors >= 1` in 5m) | `ap-south-1` | SNS email alerts on Lambda errors |

## Latest Verification Snapshot (Dec 19, 2026)

Measured before the sample shop changed from 12 to 18 customers on Dec 20.

* **Failure checks:** Missing/bad key → `401`; `>500` char `/speak` → `400`; amount `0`/`-5` → `400`; unknown customer `c999` → `400`; bad JSON → `400`.
* **Latency (`GET /ledger`):** `225 ms` (call 1), `90 ms` (warm call 2).
* **30-way parallel burst (`GET /ledger`):** `26` × `200`, `4` × `503 Service Unavailable` (new-account Lambda burst/concurrency throttling limit during verification).
* **Multi-shop isolation:** Verified `demo` (12 customers), `test1@example.com` (12 customers), and `test2@example.com` (0 customers).
* **AWS Cost Explorer (Dec 1–19, 2026, estimated):** `$0.00 USD` across all services (Lambda, API Gateway, DynamoDB, S3, Bedrock, Polly, CloudWatch, SNS — Free Tier / credits applied; `$10` budget alert active).
* **Hygiene audit:** `DEMO_KEY` removed from both Lambdas, `x-demo-key` removed from CORS, S3 Block Public Access + `expire-1-day` enabled, both EventBridge schedules enabled, `MODEL_ID` / `BEDROCK_REGION` / `BUCKET` match across both Lambdas, `0` secret hits in git history.
