# Khata Munshi — AWS Resources

Region for all resources: **`ap-south-1` (Asia Pacific, Mumbai)**

> **Security note:** Never commit `DEMO_KEY`, IAM access keys, or passwords to this file. Share temporary secrets privately with teammates only.

## Core Endpoints & IDs (for Team Integration)

| Resource | Name / ID | Region | Purpose |
| --- | --- | --- | --- |
| **HTTP API (`khata-api`)** | `https://2oitt63n9c.execute-api.ap-south-1.amazonaws.com` | `ap-south-1` | Shared backend base URL (`ANY /voice/{proxy+}` → `khata-voice`, `ANY /{proxy+}` → `khata-data`, CORS enabled) |
| **Cognito User Pool** | `khata-web` (`ap-south-1_Hj4MeNtgN`) | `ap-south-1` | Email + password login (JWT authorizer on API Gateway) |
| **Cognito App Client ID** | `thgi64a6uku746gmrtkfjifem` | `ap-south-1` | SPA client ID (no secret, 30-day refresh token) |
| **Cognito Identity Pool** | `khata-identity-pool` (`ap-south-1:42f027ac-bb73-4492-a72a-31679f97f305`) | `ap-south-1` | Temporary unauthenticated credentials for browser live-streaming to Amazon Transcribe only |
| **S3 Audio Bucket** | `khata-munshi-audio-<6-char-suffix>` *(fill in exact bucket suffix)* | `ap-south-1` | Private bucket (Block Public Access ON, CORS for `PUT`/`GET`/`HEAD`, `expire-1-day` lifecycle rule) |

## Compute & Roles

| Resource | Name | Region | Purpose |
| --- | --- | --- | --- |
| **Lambda (`khata-data`)** | `khata-data` (Python 3.12, `x86_64`, 512 MB, 30s timeout) | `ap-south-1` | Per-shop ledger API (`/me`, `/shop`, `/ledger`, `/entries`, `/customers`), Polly `/speak`, `/reminders`, `/summary`, `/demo/reset` |
| **Lambda (`khata-voice`)** | `khata-voice` (Python 3.12, `x86_64`, 512 MB, 60s timeout) | `ap-south-1` | Voice upload URLs, Amazon Transcribe jobs, Amazon Bedrock `/voice/interpret` |
| **Lambda Execution Role** | `khata-lambda-role` | Global (IAM) | Shared execution role (`AWSLambdaBasicExecutionRole`, DynamoDB, S3, Transcribe, Polly, Bedrock) |
| **Cognito Guest Role** | `khata-guest-role` *(auto-created guest role)* | Global (IAM) | Inline policy allowing only `transcribe:StartStreamTranscription` and `transcribe:StartStreamTranscriptionWebSocket` |

## Database (DynamoDB, On-Demand)

All customer/entry/reminder/summary partition keys are prefixed with `<shop_id>#` inside `backend/shared/db.py`.

| Table | Partition Key | Sort Key / Index | Purpose |
| --- | --- | --- | --- |
| `khata_shops` | `shop_id` (String) | — | One row per user shop (`shop_id`, `shop_name`, `created_at`) |
| `khata_customers` | `customer_id` (String) | — | Shop customer profiles (`<shop_id>#c001`, `shop_id`, `name`, `name_hi`, `description`, `description_hi`, `created_at`) |
| `khata_entries` | `customer_id` (String) | `ts` (String) + GSI `by_day` (`day`, `ts`, All) | Udhaar/payment entries, voiding/corrections, and daily index for summaries |
| `khata_reminders` | `customer_id` (String) | — | Overdue customer reminders (`message_hi`, `whatsapp_url`, `balance`, `days_since_last_entry`) |
| `khata_summaries` | `date` (String) | — | Daily store summary snapshots (`<shop_id>#YYYY-MM-DD`, totals, `top_dues`, `text_hi`) |

## Account, Access & Cost Safety

| Resource | Name | Region | Purpose |
| --- | --- | --- | --- |
| **IAM Users** | `khata-a`, `khata-b`, `khata-c` | Global (IAM) | Console/CLI access for the 3 team members (delete after hackathon) |
| **AWS Budget** | Monthly cost budget (`10 USD`) | Billing | Email alert to all 3 team members |

## Scheduled & Monitoring Resources (Pending / To Update)

* **API Gateway Authorizer:** `khata-cognito` (JWT, issuer `https://cognito-idp.ap-south-1.amazonaws.com/ap-south-1_Hj4MeNtgN`, audience `thgi64a6uku746gmrtkfjifem`)
* **EventBridge Schedules:** `khata-reminders-daily` (`0 9 * * ? *` IST), `khata-summary-daily` (`0 21 * * ? *` IST)
* **API Throttling:** `$default` stage rate/burst caps (`20` / `40`)
* **CloudWatch:** Dashboard `khata-munshi` + Lambda error alarms (SNS)
