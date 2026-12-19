File: dev.jsonl
Exact match: 32 of 50

answer: 1 of 6
needs_choice: 1 of 1
needs_choice/credit: 0 of 4
needs_choice/payment: 0 of 1
needs_new_customer/credit: 0 of 3
ready/cancel_last: 3 of 4
ready/change_amount: 2 of 4
ready/credit: 14 of 14
ready/payment: 9 of 11
unclear: 2 of 2

File: dev.jsonl
Exact match: 50 of 50

answer: 6 of 6
needs_choice: 1 of 1
needs_choice/credit: 4 of 4
needs_choice/payment: 1 of 1
needs_new_customer/credit: 3 of 3
ready/cancel_last: 4 of 4
ready/change_amount: 4 of 4
ready/credit: 14 of 14
ready/payment: 11 of 11
unclear: 2 of 2

## Held-out test, first run (prompt-v1)

File: test.jsonl
Exact match: 28 of 30

answer: 4 of 4
needs_choice: 1 of 1
needs_choice/credit: 2 of 2
needs_new_customer/credit: 2 of 2
ready/cancel_last: 2 of 2
ready/change_amount: 2 of 2
ready/credit: 9 of 10
ready/payment: 5 of 6
unclear: 1 of 1

## After fixes (no longer held-out)

File: test.jsonl
Exact match: 29 of 30

answer: 4 of 4
needs_choice: 1 of 1
needs_choice/credit: 1 of 2
needs_new_customer/credit: 2 of 2
ready/cancel_last: 2 of 2
ready/change_amount: 2 of 2
ready/credit: 10 of 10
ready/payment: 6 of 6
unclear: 1 of 1

File: dev.jsonl
Exact match: 52 of 53

answer: 6 of 6
needs_choice: 1 of 1
needs_choice/credit: 3 of 4
needs_choice/payment: 1 of 1
needs_new_customer/credit: 6 of 6
ready/cancel_last: 4 of 4
ready/change_amount: 4 of 4
ready/credit: 14 of 14
ready/payment: 11 of 11
unclear: 2 of 2


## Baseline Dec 19

Typed sentences against the live backend before this change. "With the app" adds the app's own rules, which step in when the AI gives nothing.

| File | AI alone | With the app |
| --- | --- | --- |
| dev.jsonl | 33 of 53 | 50 of 53 |
| dev.jsonl, 5 English sentences | 0 of 5 | 5 of 5 |
| test_B.csv | 3 of 15 | 15 of 15 |
| test_C.csv | 14 of 15 | 15 of 15 |

Most misses of the AI alone were rate limits: 37 of 38 were right when asked again slowly.

| Step, live backend | Median | Worst |
| --- | --- | --- |
| Clip to words, through S3 and a Transcribe job | 9.2 s | 12.5 s |
| Words to card (interpret) | 0.7 s | 2.6 s |
| Which customer (AI) | 0.6 s | 0.8 s |
| Yes or no (AI) | 0.5 s | 0.6 s |
| Voice (Polly) | 0.3 s | 0.6 s |

The time of a save was not measured, because that would change the shared demo shop.


## With Whisper and the new instructions, Dec 19

Backend run on a laptop with a free Groq key. Every answer came from `openai/gpt-oss-120b`, the words from `whisper-large-v3`.

| Clips, from sound to a right answer | Right | Median | Worst |
| --- | --- | --- | --- |
| 15 recorded clips (B) | 15 of 15 | 1.1 s | 1.3 s |
| 10 synthetic clips (Amazon Polly, not real voices) | 9 of 10 | 0.9 s | 1.2 s |

The one miss was Whisper turning Hindi into English ("has put in 200"). With a Hinglish line in its hint it wrote that clip, and six others, in the spoken words. All 25 clips were not scored again after that change.

| Typed sentences, AI alone | Big model (120b) | Small model (20b) |
| --- | --- | --- |
| test_B.csv | 13 of 15, one of them a rate limit | 15 of 15 |
| test_C.csv | 14 of 15 | 11 of 15 |
| Two entries in one sentence | 4 of 4 | 4 of 4 |
| English sentences from dev | 5 of 5 | not run |
| Every 4th sentence of dev | 14 of 14 | not run |

test_B on the big model was run before one instruction was added ("se mil gaye" means received), the rest after it. The full dev set was not run, to stay inside 100 requests a day.

The small model misreads some Hindi amounts ("ek sau bees" as 112), so it is used only when nothing else answers. The app checks every amount against its own number rules.

## With the assistant, Dec 19

The big Groq model had used up its 100 requests of the day, so these were answered by `gemini-3.5-flash-lite`, the second in line, with the other models switched off. In the app a busy Gemini is followed by the small Groq model and the app's own rules.

| Set | Right | Median | Worst | Missed |
| --- | --- | --- | --- | --- |
| agent.jsonl, 30 new sentences | 29 of 30 | 1.1 s | 3.2 s | An extra person in "which Ramesh", fixed since |
| test_B.csv, typed | 15 of 15 | 1.1 s | 2.4 s | |
| test_C.csv, typed | 14 of 15 | 1.1 s | 3.1 s | Gemini was busy |
| dev.jsonl, every 2nd sentence | 29 of 31 | 1.0 s | 3.8 s | Gemini was busy, and a new customer with a wrong number |
| 15 recorded clips, sound to answer | 13 of 15 | 1.5 s | 3.3 s | Gemini was busy, twice |
| 10 synthetic clips, sound to answer | 8 of 10 | 1.7 s | 2.7 s | Two new customers were asked about instead of proposed. Instructions changed since |

The instructions were improved between these runs, and the sets were not all run again. The big model answered every 3rd sentence of agent.jsonl later that day: 8 of 10, median 0.6 s, worst 0.8 s. It gave one right balance as a sentence instead of a balance card, and left out "Surf Excel" for a new customer. The small model got 7 of 10 of the new sentences, mostly because it wrote broken tool calls.

## Short answers and the checks after the phone test, Dec 20

No full scoring run this time, to stay inside the free limit. These are single checks, not scores.

One-word clips made with the Windows voices Ravi and Heera (Indian English, not real recordings). Six words, voice Ravi:

| Whisper model | yes | haan | nahi | ten | das | pachas | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| whisper-large-v3, with the word hints | Yess | Håhn | Nahi | Ten | Thust | Poochaas | 0.5 s |
| whisper-large-v3-turbo, with the word hints | Yes | Haan | Nahi | Ten | Vast | Puchas | 0.4 s |
| turbo, with Hindi expected (used now) | Yes | Haan | Nahi | 10 | Vast | Puchas | 0.4 s |

The app reads "Puchas" as 50, and "Vast" as 10 when it asked for an amount, which is always shown and read back before saving. A knock and a hum came back as "haan, nahi", the last words of the hint. Those are now thrown away, so a noise is never a yes.

In the app, from the moment the mic stopped (it stops 0.65 s after an answer and 1.2 s after a sentence):

| Step | Before | Now | Tries |
| --- | --- | --- | --- |
| Sentence, words to card, Groq 120b | 0.6 s median, 0.8 s worst | 0.7 s median, 1.2 s worst | 12 |
| Sentence, when Groq was used up (Gemini, then the small Groq model) | 1.1 s median, 3.2 s worst | 1.5 s, 2.3 s and 2.2 s | 3 |
| Yes or no, and the overpay question | not measured | 0.1 to 0.5 s | 7 |
| Amount | not possible, it looped | 0.5 s | 1 |

Whisper adds 0.4 to 0.5 s to a sentence. It was left out of these sentence times, because their words were given as text.

All nine sentences from the phone test gave the right card. Two needed a fix first: "cancel what I just said" was not understood, and once it was answered with "cancelled" although nothing had been. That sentence is now handled in code, without the AI.
