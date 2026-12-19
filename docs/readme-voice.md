# Voice and AI Pipeline

**Listen with Whisper:** The app records up to 15 seconds and stops by itself after a short silence. `POST /voice/whisper` sends the clip to Whisper large v3 on Groq's free tier, with the shop's customer names as a spelling hint. Nothing is stored. Set `VITE_STT=transcribe` when building the app to skip Whisper.

Amazon Transcribe listens live at the same time. When Whisper is busy, its words are used. Only when both fail does the app use the slower steps 2 and 3.

1. **Record:** The app captures up to 15 seconds of audio from the shopkeeper's microphone (using live PCM streaming via Amazon Transcribe Streaming when enabled, or `webm`/`mp4` recording as the batch fallback).
2. **Upload:** In batch mode, `POST /voice/upload-url` returns a short-lived presigned S3 PUT URL, and the browser uploads the audio clip straight to S3 without passing through Lambda.
3. **Transcribe:** `POST /voice/transcribe` starts an Amazon Transcribe job that works out Indian English or Hindi by itself (`LANGUAGE_MODE=multi`), and `GET /voice/transcribe` polls until the transcript is ready.
4. **Understand with an assistant:** `POST /voice/interpret` gives the model the customers with their balances, the last 4 turns and today's date. It answers through tools: `find_customers` and `get_last_entries` only read, `propose` is the final answer. Most sentences need one request, and never more than three. The order is Groq GPT-OSS 120b, then Gemini, then OpenRouter if it is set, then Groq's small model, then the app's own rules. No tool can save.

   *The older way, still used for Bedrock:* sends the transcript and the shop's customer list to Amazon Bedrock, or straight to Groq when `MODEL_ID` is blank, to get only structured JSON: up to 4 actions, each with `intent`, `customer_ids`, `new_customer_name`, `amount` and `note`. It also corrects words that were misheard, and writes names in English letters. One model gets 6 seconds, all of them together 18.
5. **Check in code:** `backend/voice/guard.py` checks every proposal. Customers must exist in this shop, amounts must have been said (or follow from what was said), and a full balance is read from the database. Paying more than is owed is asked about first, unless "advance" was said. If the AI's spoken sentence does not match the card, the app says its own.

   `backend/voice/decide.py` then checks the fields against DynamoDB and return one of five statuses (`ready`, `needs_choice`, `needs_new_customer`, `answer`, or `unclear`) using fixed English templates.
6. **Read back with Polly:** Before anything is saved, the app reads the confirmation sentence aloud via Amazon Polly (`POST /speak`, voice Kajal, in Hindi, Hinglish or English like the shopkeeper), and saves to DynamoDB only after the shopkeeper taps Confirm or says yes.

**Why the model never writes spoken numbers:** LLMs can hallucinate or miscalculate totals, so `decide.py` computes every balance and formats every readback sentence from deterministic templates and DynamoDB data. The card is always in English. The app speaks the language the shopkeeper just spoke.

## Free limits

Groq allows 10 requests a minute and 100 a day for each model. One spoken entry uses 2 Whisper requests (the sentence and the yes) and 1 from the large model. Yes, no and "the dairy one" are understood in the app, without an AI model. Past the limit the app keeps working with the live words from Transcribe and its own rules.

| Lambda setting (`khata-voice`) | Meaning |
| --- | --- |
| `FALLBACK1_KEY` | The Groq key. Used for Whisper and for understanding |
| `FALLBACK2_KEY`, `FALLBACK2_MODEL` | Gemini. It takes over when Groq is busy, so set it |
| `FAST_MODEL` | Small model for answers. Default `openai/gpt-oss-20b` |
| `WHISPER_MODEL` | Default `whisper-large-v3`. Also `whisper-large-v3-turbo` |
| `LANGUAGE_MODE` | Keep `multi`, for the slower Transcribe path |

**Short answers:** When the app asks something, the mic stops 0.65 s after the answer, or after 4 s. The clip goes to `whisper-large-v3-turbo` with the words to expect, and the app reads yes, no, amounts and "the dairy one" in code (`frontend/src/lib/read.ts`). After two answers it could not read, it points at the buttons.

**Second look:** `guard.problem` compares each proposal with the sentence: the amount was said, the named customer is the one used, and "took" or "gave" fits. If not, the model gets one chance to correct it, with the reason. If it still does not fit, the app asks a short question. "Cancel what I just said" never goes to the AI, because the last turn is known.
