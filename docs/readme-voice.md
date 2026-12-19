# Voice and AI Pipeline

**Listen with Whisper:** The app records up to 15 seconds and stops by itself after a short silence. `POST /voice/whisper` sends the clip to Whisper large v3 on Groq's free tier, with the shop's customer names as a spelling hint. Nothing is stored. Set `VITE_STT=transcribe` when building the app to skip Whisper.

Amazon Transcribe listens live at the same time. When Whisper is busy, its words are used. Only when both fail does the app use the slower steps 2 and 3.

1. **Record:** The app captures up to 15 seconds of audio from the shopkeeper's microphone (using live PCM streaming via Amazon Transcribe Streaming when enabled, or `webm`/`mp4` recording as the batch fallback).
2. **Upload:** In batch mode, `POST /voice/upload-url` returns a short-lived presigned S3 PUT URL, and the browser uploads the audio clip straight to S3 without passing through Lambda.
3. **Transcribe:** `POST /voice/transcribe` starts an Amazon Transcribe job that works out Indian English or Hindi by itself (`LANGUAGE_MODE=multi`), and `GET /voice/transcribe` polls until the transcript is ready.
4. **Extract with an AI model:** `POST /voice/interpret` sends the transcript and the shop's customer list to Amazon Bedrock, or straight to Groq when `MODEL_ID` is blank, to get only structured JSON: up to 4 actions, each with `intent`, `customer_ids`, `new_customer_name`, `amount` and `note`. It also corrects words that were misheard, and writes names in English letters. One model gets 6 seconds, all of them together 18.
5. **Decide in code:** Pure Python rules in `backend/voice/decide.py` check the fields against DynamoDB and return one of five statuses (`ready`, `needs_choice`, `needs_new_customer`, `answer`, or `unclear`) using fixed English templates.
6. **Read back with Polly:** Before anything is saved, the app reads the confirmation sentence aloud via Amazon Polly (`POST /speak`, voice Kajal), and saves to DynamoDB only after the shopkeeper taps Confirm or says yes.

**Why the model never writes spoken numbers:** LLMs can hallucinate or miscalculate totals, so `decide.py` computes every balance and formats every readback sentence from deterministic templates and DynamoDB data. The app speaks and writes English; the shopkeeper can speak Hindi, Hinglish, or English.

## Free limits

Groq allows 10 requests a minute and 100 a day for each model. One spoken entry uses 2 Whisper requests (the sentence and the yes) and 1 from the large model. Yes, no and "the dairy one" are understood in the app, without an AI model. Past the limit the app keeps working with the live words from Transcribe and its own rules.

| Lambda setting (`khata-voice`) | Meaning |
| --- | --- |
| `FALLBACK1_KEY` | The Groq key. Used for Whisper and for understanding |
| `FAST_MODEL` | Small model for answers. Default `openai/gpt-oss-20b` |
| `WHISPER_MODEL` | Default `whisper-large-v3`. Also `whisper-large-v3-turbo` |
| `LANGUAGE_MODE` | Keep `multi`, for the slower Transcribe path |
