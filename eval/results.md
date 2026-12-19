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
