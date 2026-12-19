# Design

A red shop, glass on top of it, and paper inside. Speaking happens on red. Reading the khata happens on paper.

## Colour

| Name | Value | Used for |
| --- | --- | --- |
| Brand red | `#A3161F` | Speak screen, hero, main buttons |
| Logo red | `#C8102E` | The logo, icons and browser bar only |
| Paper | `#FFFDF8` | Ledger, reminders, today, website sections |
| Green | see `--got` | Money received, saved |
| Due red | see `--due` | Money owed |

No yellow in the interface; it appears only inside the illustrations. Tokens are at the top of `frontend/src/styles/base.css`. Use tokens, not raw values.

## Type

Plus Jakarta Sans for everything. Instrument Serif italic for one word in the landing headline, nowhere else. Both are served from the app. Numbers use tabular figures and Indian grouping (₹1,20,000).

## Layout

- Phone: one column, bottom bar in thumb reach.
- From 1000px: side menu on the red and paper beside it. The ledger and an open account sit side by side, reminders form a grid, Today has two columns, and sheets open in the centre. The width is set in `lib/wide.ts` and `styles/app.css`.

## Lines

`styles/lines.svg` is the pattern on every red background: two ribbons of thin lines that pinch and spread like a voice. It is drawn by `tools/lines.py`. Add the class `lines` to use it.

## Glass

`.glass` is for things that float over content: the nav, the bottom bar, sheets. Add `.clear` when the piece moves or sits on plain colour. It looks the same and skips the live blur, which is slow on cheap phones.

## The wave

`ui/Wave.tsx` is the voice. It follows the mic while you talk, runs along the line while the app thinks, and moves when the app speaks. On the landing page it starts beside Sharma ji's phone and crosses into the next section.

## Motion

- Only transform and opacity move. Values are in `lib/motion.ts`.
- The hero loads like a pop-up book, shifts in depth with the cursor, and separates in layers on scroll.
- The section after it stays in place while scrolling plays one entry from speech to saved.
- With reduced motion on, there is no parallax, tilt, smooth scrolling or looping movement.

## Saved, at once

"Saved" shows as soon as the save is sent, because the new balance is already known. If the save fails, the card comes back and says so, or a message does when the shopkeeper has moved on. Nothing is ever sent again by itself. New customers and corrections without a known balance still wait for the server.

## Words

- English on screen. The app understands English, Hindi and a mix.
- Plain verbs. Errors say what happened and what to do next.
- No invented customers, reviews or statistics. Sample numbers are labelled as a sample.
- A save that times out is never retried automatically, because it may have gone through.
