# AWS Architecture & Operations Summary

All services run serverless in **Asia Pacific (Mumbai), `ap-south-1`**. The one exception is Polly's generative voice, which is called in Frankfurt (`eu-central-1`).

## AWS Services Used

| Service | Role in Khata Munshi |
| --- | --- |
| **Amazon API Gateway (HTTP API)** | Single entry point (`khata-api`) with CORS, rate throttling (`20` req/s, burst `40`), and Cognito JWT verification (`khata-cognito`) |
| **AWS Lambda (`khata-data`, `khata-voice`)** | Python 3.12 serverless compute separating fast ledger/data calls from slower voice/AI calls |
| **Amazon DynamoDB** | On-demand tables (`khata_shops`, `khata_customers`, `khata_entries` with `by_day` GSI, `khata_reminders`, `khata_summaries`) with `<shop_id>#` key prefixing for per-account isolation |
| **Amazon S3** | Private audio bucket with Block Public Access enabled, CORS for presigned `PUT`/`GET`, and a 1-day lifecycle expiry (`expire-1-day`) |
| **Amazon Transcribe** | The backup listener for Hindi, English, and Hinglish, when Whisper is busy (live from the browser, or a batch job on the recorded clip) |
| **Amazon Bedrock** | Supported, and off by default. With `MODEL_ID` set on `khata-voice`, a Bedrock model steps in when no other model answers. It returns only structured JSON, and code checks every field |
| **Amazon Polly** | `Kajal`: Hindi (`hi-IN`) with the neural engine in `ap-south-1`, English (`en-IN`) with the generative engine in `eu-central-1`, or neural when that fails. `POLLY_GENERATIVE_REGION` set to empty keeps it neural. Generative is free only up to 100,000 characters a month for an account's first 12 months. She speaks readbacks, balance answers, and daily summaries |
| **Amazon Cognito** | User Pool (`khata-web`) for email/password login + JWT tokens; Identity Pool (`khata-identity-pool`) with guest IAM role restricted solely to Transcribe streaming |
| **Amazon EventBridge Scheduler** | Daily 9:00 AM IST reminders job and 9:00 PM IST summary job targeting `khata-data` |
| **Amazon CloudWatch & SNS** | Dashboard (`khata-munshi`), Lambda error logs, and `khata-data-errors` / `khata-voice-errors` email alarms |

## Privacy & Security

* **Per-account isolation:** Every customer, entry, reminder, and summary partition key is prefixed with `<shop_id>#`, where `shop_id` comes strictly from the verified Cognito token's `sub` claim (never from the request body).
* **Open health checks only:** `GET /health`, `GET /voice/health`, and `OPTIONS` preflight routes stay unauthenticated; every data and voice route enforces Cognito JWT verification at API Gateway (`x-demo-key` and `DEMO_KEY` removed after cutover).
* **Voice privacy:** Uploaded audio recordings are automatically deleted from S3 after 1 day via lifecycle policy, and Whisper clips are not stored by the app at all. A customer's phone number is optional. It is kept in that shop's own records to open the right WhatsApp chat, and is not added to what the AI reads.
* **No keys in git:** Only public identifiers (API URL, User Pool ID, App Client ID, Identity Pool ID) are documented; secrets and tokens are excluded from the repository.
* **Known hackathon shortcuts:** Demo customers are fictional; both Lambdas currently share `khata-lambda-role` (production should use separate least-privilege roles per Lambda).

## Keeping the Lambdas awake

A Lambda that nobody used for a while needs 1 to 2 seconds to start. An EventBridge rule that calls both health checks every 5 minutes avoids most of that. Scheduled rules are free, and about 17,000 calls a month is far inside Lambda's free million. Run once, in CloudShell:

```bash
REGION=ap-south-1
ACCOUNT=$(aws sts get-caller-identity --query Account --output text)
aws events put-rule --region $REGION --name khata-keep-warm --schedule-expression "rate(5 minutes)"
for T in "data /health" "voice /voice/health"; do
  set -- $T
  aws lambda add-permission --region $REGION --function-name khata-$1 --statement-id khata-keep-warm \
    --action lambda:InvokeFunction --principal events.amazonaws.com \
    --source-arn arn:aws:events:$REGION:$ACCOUNT:rule/khata-keep-warm
  INPUT="{\\\"rawPath\\\":\\\"$2\\\",\\\"requestContext\\\":{\\\"http\\\":{\\\"method\\\":\\\"GET\\\"}}}"
  aws events put-targets --region $REGION --rule khata-keep-warm \
    --targets "[{\"Id\":\"$1\",\"Arn\":\"arn:aws:lambda:$REGION:$ACCOUNT:function:khata-$1\",\"Input\":\"$INPUT\"}]"
done
```

## Saving

- The running balance is kept on the customer, so a save does not read every old entry. The entry and the balance are written in one transaction. A customer without a stored balance gets one from their entries at the next save.
- The Lambda role needs `dynamodb:PutItem`, `UpdateItem` and `GetItem` on the customers and entries tables.
- Each `/entries`, `/voice/whisper` and `/voice/interpret` call writes one JSON line to CloudWatch with its times. Names, amounts and words are left out.
- **Known limit:** the customers table has only `customer_id` as its key, so listing a shop's customers scans the table. That is fine for a few hundred customers. For real use, the key should be `shop_id` with `customer_id` as the sort key.

## Measured Performance & Cost

* **Warm ledger read (`GET /ledger`):** `90 ms` (`225 ms` on first call), well under the `500 ms` target.
* **30-way parallel burst test:** `26/30` returned `200`; `4` returned `503 Service Unavailable` under the new AWS account's burst/concurrency limit.
* **Cost:** Serverless pay-per-use with a `10 USD` monthly AWS Budget alert. Cost Explorer net spend for **Dec 1–19, 2026** (estimated): **`$0.00 USD`** across all services (Free Tier / credits applied).

**Which voice was used:** every `/speak` writes one line in the log of `khata-data`, for example `{"at": "speak", "engine": "neural", "region": "ap-south-1", "lang": "hi-IN", "ms": 310, "why": "..."}`. `why` is the reason the generative voice was not used. To compare the two voices by ear, run `python eval/voice_samples/make.py` in CloudShell.
