# Voice and AI Pipeline

**Listen with Whisper:** The app records up to 15 seconds and stops by itself after a short silence. `POST /voice/whisper` sends the clip to Whisper large v3 on Groq's free tier, with the shop's customer names as a spelling hint. Nothing is stored. Set `VITE_STT=transcribe` when building the app to skip Whisper.

Amazon Transcribe listens live at the same time. When Whisper is busy, its words are used. Only when both fail does the app use the slower steps 2 and 3.

1. **Record:** The app captures up to 15 seconds from the microphone and stops 1.2 seconds after the last word. The clip goes to Whisper, and live sound goes to Amazon Transcribe Streaming when that is turned on.
2. **Upload (backup only):** `POST /voice/upload-url` returns a short-lived presigned S3 PUT URL, and the browser uploads the clip straight to S3 without passing through Lambda.
3. **Transcribe (backup only):** `POST /voice/transcribe` starts an Amazon Transcribe job that works out Indian English or Hindi by itself (`LANGUAGE_MODE=multi`), and `GET /voice/transcribe` polls until the transcript is ready.
4. **Understand with an assistant:** `POST /voice/interpret` gives the model the customers with their balances, the last 4 turns and today's date. It answers through tools: `find_customers` and `get_last_entries` only read, `propose` is the final answer. Most sentences need one request, and never more than three to one model. The order is Groq GPT-OSS 120b, then Gemini, then a third model if one is set, then Groq's small model, then the app's own rules. Each request gets 6 seconds, all of them together 18. No tool can save.
5. **Check in code:** `backend/voice/guard.py` checks every proposal. Customers must exist in this shop, amounts must have been said (or follow from what was said), and a full balance is read from the database. Paying more than is owed is asked about first, unless "advance" was said. `backend/voice/decide.py` then works out the balances from DynamoDB and builds the card. The possible answers are listed in [API.md](API.md).
6. **Read back with Polly:** Before anything is saved, the app reads the confirmation sentence aloud via Amazon Polly (`POST /speak`, voice Kajal, in Hindi, Hinglish or English like the shopkeeper). It saves to DynamoDB only after the shopkeeper taps Confirm or says yes.

**Who decides the numbers:** AI models can get totals wrong, so every balance is worked out in code from DynamoDB, and the card is built by code. The AI may word the spoken sentence, but `guard.reply_fits` compares it with the card first. If a name, an amount or "took" and "gave" does not match, or it claims something is already saved, the app says its own sentence instead. The card is always in English. The voice uses the language the shopkeeper just spoke.

**The older way, for Bedrock:** with `MODEL_ID` set, a Bedrock model is asked when no other model gives an answer. It has no tools and returns only JSON: up to 4 actions, each with `intent`, `customer_ids`, `new_customer_name`, `amount` and `note`. The same checks follow.

## Free limits

Groq allows 10 requests a minute and 100 a day for each model. One spoken entry uses 2 Whisper requests (the sentence and the yes) and 1 from the large model. Yes, no and "the dairy one" are understood in the app, without an AI model. Past the limit the app keeps working with the live words from Transcribe and its own rules.

| Lambda setting (`khata-voice`) | Meaning |
| --- | --- |
| `FALLBACK1_KEY` | The Groq key. Used for Whisper and for understanding |
| `FALLBACK2_KEY`, `FALLBACK2_MODEL` | Gemini. It takes over when Groq is busy, so set it |
| `FALLBACK3_KEY`, `FALLBACK3_MODEL`, `FALLBACK3_URL` | Optional third model, for example from OpenRouter |
| `FAST_MODEL` | Small model for answers. Default `openai/gpt-oss-20b` |
| `WHISPER_MODEL` | For sentences. Default `whisper-large-v3` |
| `WHISPER_ANSWER_MODEL` | For short answers. Default `whisper-large-v3-turbo` |
| `BUCKET` | The S3 bucket for Transcribe clips |
| `MODEL_ID`, `BEDROCK_REGION` | Optional. A Bedrock model as the last AI to ask |
| `LANGUAGE_MODE` | Keep `multi`, for the slower Transcribe path |

**Short answers:** When the app asks something, the mic stops 0.65 s after the answer, or after 4 s. The clip goes to `whisper-large-v3-turbo` with the words to expect, and the app reads yes, no, amounts and "the dairy one" in code (`frontend/src/lib/read.ts`). After two answers it could not read, it points at the buttons.

**Second look:** `guard.problem` compares each proposal with the sentence: the amount was said, the named customer is the one used, and "took" or "gave" fits. If not, the model gets one chance to correct it, with the reason. If it still does not fit, the app asks a short question. "Cancel what I just said" never goes to the AI, because the last turn is known.
