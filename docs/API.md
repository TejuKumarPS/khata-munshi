# API contract

What the frontend calls today, and what it expects back. The same shapes are in `frontend/src/lib/types.ts`, and `frontend/src/mock.ts` is a working example of each answer.

Owners: **A** is voice and AI (Lambda `khata-voice`), **B** is backend and data (Lambda `khata-data`).

## Rules for every call

- The base URL comes from `VITE_API_BASE`. There is no `/v1` prefix.
- The app sends `authorization: Bearer <Cognito ID token>`, and the shop comes from the token's `sub`. API Gateway checks the token first. Only `GET /health` and `GET /voice/health` are open.
- The code still accepts an `x-demo-key` header when `DEMO_KEY` is set on a Lambda, for your own tests. It is not set on the live one.
- A 401 to a call that carried a token logs the shopkeeper out, so use 401 only for a bad token.
- Answer `OPTIONS` with 200 and no login on every route, or browsers block the real call.
- Every POST has `content-type: application/json`. Allow both `authorization` and `content-type` in CORS.
- Every answer is JSON, including errors: `{"error": "short message"}` with 400 (bad input), 401 (token), 404 (no such route), 500, or 503 (Whisper is busy).
- Money is whole rupees. Times are ISO 8601 in UTC. Days are Indian dates, such as `2026-12-18`.
- The app gives up on a call after 20 seconds. It never repeats a save by itself.

## Routes

| Route | Owner | Request | Answer |
| --- | --- | --- | --- |
| `POST /voice/upload-url` | A | `{"ext": "webm"}` | `{"upload_url", "s3_key"}` |
| `POST /voice/transcribe` | A | `{"s3_key"}` | `{"job_name"}` |
| `GET /voice/transcribe?job=NAME` | A | | `{"status", "transcript"}` |
| `POST /voice/whisper` | A | `{"audio": "<base64>", "ext": "webm", "expect"?, "hint"?}` | `{"transcript", "language", "ms"}`, or 503 when Whisper is busy or has no key. The app then uses its other ways to listen |
| `POST /voice/interpret` | A | see below | see below |
| `GET /ledger` | B | | `{"customers": [...], "total_due"}` |
| `GET /entries?customer_id=c001` | B | | `{"entries": [...]}`, newest first |
| `POST /customers` | B | `{"name", "name_hi", "description", "phone"}`, phone is optional | `{"customer_id", "name", "phone"}` |
| `POST /customers/phone` | B | `{"customer_id", "phone"}` | `{"customer_id", "phone"}` |
| `POST /entries` | B | see below | `{"ok": true, "entry_id", "balance"}` |
| `POST /speak` | B | `{"text", "lang", "name"}`, `lang` is `en-IN` or `hi-IN`, name is optional | `{"audio_base64", "content_type": "audio/mpeg", "engine", "region"}` |
| `GET /reminders`, `POST /reminders/refresh` | B | | `{"reminders": [...]}` |
| `GET /summary`, `POST /summary/refresh` | B | | the summary object |
| `POST /demo/reset` | B | `{"load_sample": true}` | `{"ok": true}` |
| `GET /me` | B | login only | `{"user", "shop"}`, with `shop` as `null` before setup |
| `POST /shop` | B | login only: `{"shop_name", "load_sample"}` | `{"user", "shop"}` |

The app sends `hi-IN` for Hindi and Hinglish, and `en-IN` for English. Hindi uses Kajal's neural voice, which pauses briefly after `name`, the customer in the sentence. English uses her generative voice. `text` can have up to 500 characters.

## One spoken entry, step by step

1. The app records up to 15 seconds and sends the clip to `/voice/whisper`. `ext` depends on the browser.
2. If Whisper cannot answer, the app uses the live words from Transcribe, when that is turned on.
3. If there are none, it takes the slow way. It asks for an upload URL and sends the audio with a plain `PUT` to `upload_url`, with **no extra headers**. Do not sign a content type into the URL. Then it starts transcription and asks for the result every 1.5 seconds for up to 60 seconds. `status` is `IN_PROGRESS`, `COMPLETED` or `FAILED`.
4. It sends the words to `/voice/interpret` with `"mode": "entry"`.
5. If several customers match, the shopkeeper taps one or says which (`"mode": "choose"`).
6. It plays `reply`, or its own sentence, through `/speak` and shows a confirm card. The shopkeeper taps Confirm or says yes (`"mode": "yesno"`).
7. Only then does it call `POST /entries`.

Typing an entry skips steps 1 to 3.

## Interpret, mode `entry`

```json
{
  "transcript": "and 50 more for milk", "mode": "entry", "language": "english",
  "customers": [{"id": "c003", "balance": 400}],
  "history": [{"said": "Sunita took 100 of rice", "did": "SAVED: credit 100 (rice) for Sunita [c003]"}],
  "customer_ids": ["c003"]
}
```

With `customers`, the assistant in `backend/voice/agent.py` answers. Names come from the database, not from the request, and the balances sent are only for the AI to read: every amount shown or saved is worked out from the database. `history` is the last 4 turns. `language` is what Whisper heard, or empty for typed text. Without `customers`, the older single answer is used.

`customer_ids` is optional: the customers the app knows. The backend keeps each shop's list for 60 seconds, and reads it again when these differ. The ids are only compared, never trusted.

The answer always has a `status` and the `transcript`.

| `status` | When | Other fields |
| --- | --- | --- |
| `ready` | One customer matches | `action`, `customer`, `amount`, `note`, `target_entry`, `balance_after`, `readback_text` |
| `needs_choice` | Several match | `action`, `amount`, `note`, `question_text`, `candidates` |
| `needs_amount` | Only the amount is missing | `action`, `note`, `customer` (or null and `new_customer_name`), `text` (the question in English) |
| `needs_new_customer` | A credit for an unknown name. A payment for one is `unclear` | `action`, `new_customer_name`, `amount`, `note`, `readback_text` |
| `answer` | A balance question | `customer`, `balance`, `readback_text` |
| `say` | A short question back, or the answer to a general question. Nothing to save | `text` (English, for the screen), `listen` (true when an answer is expected) |
| `unclear` | Not understood | `readback_text` |

The assistant also adds `lang` (`en`, `hi` or `hinglish`: the language to answer in), `reply` (what to say aloud, only when it says the same as the card) and `overpaid` (true when more is paid than is owed, so the app asks first). In `needs_choice`, a candidate can have an own `amount`: "Ramesh paid everything" is another amount for each Ramesh.

`focus` in the request is the id of the customer the talk is about, so "he" and "usne" are understood. A `ready` answer has `"overpaid": true` when a customer gave more than they owe. The app then asks if the rest was given back or is kept as credit.

`expect` in `/voice/whisper` says which question is being answered: `yes_no`, `amount`, `customer_choice` or `overpay_choice`. Without it the clip is a sentence. For `customer_choice`, `hint` holds the names and descriptions.

`action` is `credit`, `payment`, `change_amount` or `cancel_last`. In `needs_choice` it can also be `query_balance`.

```json
{
  "status": "ready",
  "action": "credit",
  "customer": {"id": "c001", "name": "Ramesh", "description": "dairy wala"},
  "amount": 200,
  "note": "chai patti",
  "target_entry": null,
  "balance_after": 650,
  "readback_text": "Got it. Ramesh, dairy wala, took 200 rupees on credit. Shall I save it?",
  "transcript": "Ramesh ne do sau ka udhaar liya"
}
```

```json
{
  "status": "needs_choice",
  "action": "credit",
  "amount": 200,
  "note": "",
  "question_text": "Which Ramesh: the dairy one, or the one from B-block?",
  "candidates": [
    {"id": "c001", "name": "Ramesh", "description": "dairy wala", "confirm_text": "Got it. Ramesh, dairy wala, took 200 rupees on credit. Shall I save it?", "target_entry": null, "balance_after": 650},
    {"id": "c002", "name": "Ramesh", "description": "bhaiya, B-block", "confirm_text": "Got it. Ramesh, bhaiya, B-block, took 200 rupees on credit. Shall I save it?", "target_entry": null, "balance_after": 1400}
  ],
  "transcript": "Ramesh ne do sau ka udhaar liya"
}
```

- `target_entry` is filled only for corrections: `{"entry_id", "type", "amount", "ts"}`, the customer's newest entry that is not voided, or an older one if that was asked for.
- For a balance question about two people with one name, `action` is `query_balance` and each `confirm_text` is the answer. Nothing is saved.
- For a new customer, the app calls `POST /customers` after the yes, then `POST /entries` with the new id.
- A new customer also has `new_customer_description` and `new_customer_phone`. Each is null if it was not spoken.

- **Two entries in one sentence** ("Kiran took 100 and paid 50"): the first is in the usual fields, the others are in `more`: `[{"action": "payment", "amount": 50, "note": ""}]`. `balance_after` is the balance after all of them. If one is for another customer, it also has its own `customer` and `balance_after`. `more` can come with `ready`, `needs_choice` and `needs_new_customer`.

## Interpret, modes `choose` and `yesno`

The app understands plain answers by itself. It asks here only when it cannot.

```json
{"transcript": "dairy wala", "mode": "choose", "candidates": [{"id": "c001", "name": "Ramesh", "description": "dairy wala"}]}
```

Answer: `{"status": "chosen", "customer_id": "c001"}` or `{"status": "unclear"}`.

```json
{"transcript": "haan sahi hai", "mode": "yesno"}
```

Answer: `{"status": "yes"}`, `{"status": "no"}` or `{"status": "unclear"}`.

## Save an entry

```json
{"action": "credit", "customer_id": "c001", "amount": 200, "note": "chai patti", "transcript": "Ramesh ne do sau ka udhaar liya"}
```

| `action` | Also needs |
| --- | --- |
| `credit`, `payment` | `amount` |
| `change_amount` | `entry_id` and the new `amount` |
| `cancel_last` | nothing |

Up to 4 entries from one sentence are saved together, or not at all. The answer then also has `results`, one for each entry:

```json
{"entries": [{"action": "credit", "customer_id": "c001", "amount": 100, "note": "dal"}, {"action": "payment", "customer_id": "c001", "amount": 50, "note": ""}], "transcript": "...", "request_id": "..."}
```

Send a `request_id` with every save. The same one never writes twice. The app never repeats a save by itself.

A change or a cancel marks the old entry `voided`. It stays in the list and the app strikes it out.

## Objects

| Object | Fields |
| --- | --- |
| Ledger customer | `customer_id`, `name`, `name_hi`, `description`, `description_hi`, `phone`, `balance`, `last_entry_ts`, `days_since_last_entry`, `overdue` |
| Entry | `entry_id`, `ts`, `type` (`credit` or `payment`), `amount`, `note`, `voided`, `voided_reason` |
| Reminder | `customer_id`, `name`, `balance`, `days_since_last_entry`, `message_hi`, `whatsapp_url` |
| Summary | `date`, `total_credit`, `total_paid`, `entries_count`, `total_due`, `top_dues`, `text_hi` |

- `balance` is credits minus payments, leaving out voided entries. Below zero means the customer has credit.
- `overdue` is true when the balance is above 0 and the last entry was 7 or more days ago.
- `whatsapp_url` is `https://wa.me/?text=` plus the encoded message, with no phone number. The app builds its own link, with the number when it has one.
- `phone` is `+91XXXXXXXXXX`, or null. One number belongs to one customer in a shop. The ledger sends it for every customer, and the app shows it and can change it.
- A number that is already taken gets a 400 that ends in `already belongs to NAME`. The app finds that customer and uses them. An answer of `{"customer_id", "name", "existing": true}` works too, and is better when two customers share a name.
- `top_dues` is a list of `{"name", "balance"}`.
- `message_hi` and `text_hi` hold English text. The names are from an earlier version.

## Live transcription (A)

`frontend/src/stream.js` sends the microphone to Amazon Transcribe Streaming straight from the browser. Set `VITE_STREAMING=true`, `VITE_AWS_REGION` and `VITE_COGNITO_POOL_ID` to turn it on. Its one function:

```js
// Calls back with the text so far, and the final text. `mic` is a microphone that is already open.
// Gives a function that stops, and resolves with everything that was heard.
export async function startStream(onPartial, onFinal, mic) {}
```
