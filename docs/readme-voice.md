# Voice and AI Pipeline

1. **Record:** The app captures up to 15 seconds of audio from the shopkeeper's microphone (using live PCM streaming via Amazon Transcribe Streaming when enabled, or `webm`/`mp4` recording as the batch fallback).
2. **Upload:** In batch mode, `POST /voice/upload-url` returns a short-lived presigned S3 PUT URL, and the browser uploads the audio clip straight to S3 without passing through Lambda.
3. **Transcribe:** `POST /voice/transcribe` starts an Amazon Transcribe job that works out Indian English or Hindi by itself (`LANGUAGE_MODE=multi`), and `GET /voice/transcribe` polls until the transcript is ready.
4. **Extract with Bedrock:** `POST /voice/interpret` sends the transcript and the shop's customer list to Amazon Bedrock (Converse API) to extract only structured JSON (`intent`, matching `customer_ids`, `new_customer_name`, `amount`, and `note`).
5. **Decide in code:** Pure Python rules in `backend/voice/decide.py` validate the extracted fields against DynamoDB (`db.latest_entry`, `db.balance`) and return one of five statuses (`ready`, `needs_choice`, `needs_new_customer`, `answer`, or `unclear`) using fixed English templates.
6. **Read back with Polly:** Before anything is saved, the app reads the confirmation sentence aloud via Amazon Polly (`POST /speak`, voice Kajal), and saves to DynamoDB only after the shopkeeper taps Confirm or says yes.

**Why the model never writes spoken numbers:** LLMs can hallucinate or miscalculate totals, so `decide.py` computes every balance and formats every readback sentence from deterministic templates and DynamoDB data. The app speaks and writes English; the shopkeeper can speak Hindi, Hinglish, or English.
