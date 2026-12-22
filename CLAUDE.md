# Field Book

A watercolor sketchbook for the iPhone Duo and Apple Pencil (USB-C). Web app first, iOS later.

## Where things are

- `docs/BRIEF.md`: what the app does, the build phases, decisions already made.
- `docs/ENGINE.md`: the watercolor engine and its contract.
- `design/README.md`: index of the 19 screens. Before building a screen, open its picture in `design/screens/` and its markup in `design/html/`.
- `src/engine/` watercolor engine, `src/platform/` device access, `src/ui/` interface, `tests/` tests.

## Commands

- `npm run dev`: run locally. `npm test`: tests. `npm run build`: type check and build.
- Merging to `main` tests and publishes to https://vibecodesupr3me.github.io/FieldBook/ (`.github/workflows/site.yml`).
- Each page is its own HTML file (`index.html`, `check/index.html`), because GitHub Pages cannot redirect unknown addresses. List new ones in `vite.config.ts`.

## The owner

New to coding. Explain decisions in plain language. Say exactly what to click or type. They test on a real iPhone Duo with a real Pencil, so give a short list of things to try after each piece of work.

## Rules

- `src/engine/` never imports from `src/ui/`. The interface uses the engine only through the contract in `docs/ENGINE.md`.
- Anything that touches the device (storage, camera, fold state, haptics, sharing) sits behind an interface in `src/platform/`.
- The Pencil has no pressure. Never read `pressure`. Use tilt and speed.
- Nothing tappable or readable sits on the fold line. Touch targets are at least 44 x 44.
- Opening, closing or rotating the phone never loses a painting, a wet wash, the selected paint or the undo history.
- Bundle fonts and assets. The app works offline.
- The swatches in `design/assets/` may be used in the app. Never ship the paintings there as fake user paintings.
- Never commit passwords, keys or tokens. The repository is public.
- Stop at the end of each phase and wait for the owner to test. Do not start the next phase.

## Status

Update this section and the current phase at the end of every phase.

**Current phase: 0 is done. Phase 1 (the watercolor engine) waits for the owner's go-ahead.**

- Done: project setup, publishing, `/check`, and the first run on the Duo. Results are in `docs/BRIEF.md` under "Measured on the Duo".
- Left to confirm on the Duo: the direction of lean and whether a resting palm sends touches (Phase 1), and why the open page sometimes loses 82 units at the top (Phase 2).

Decisions:

- The code and the website are public.
- A finger paints until the app first senses a Pencil, then it stops.
- The engine keeps spare paint slots for paints swapped out while still wet.
- The owner has no other engine notes so far, so `docs/ENGINE.md` is the only source.

## Open questions

Not decided. Ask the owner; the suggestions are only proposals.

- Phase 2: the closed page (678 tall) is slightly taller than the open screen (669). Suggested: add paper at the sides, keep the full height, pan to reach the last 9.
- Phase 2: the clock and battery strip takes the right 84 units, where the designs put buttons (such as undo on 06 and 07, and the icons on 01). Closed screens have 382 units of width, not 466. Suggested: move the buttons left and let the paper run under the strip.
- Phase 2: screens 08 and 15 have no closed layout, and Home (01) has no open one. Suggested: propose them for approval.
- Phases 2 and 6: a column on screen 15 and the middle cards on 17 cross the fold. Suggested: shift them.
- Phase 2: the text for screen 15 says empty days stay empty, but the picture skips them. Suggested: follow the picture.
- No phase given: the mixing tray on 07 (suggested Phase 3), "Print the month" and "Make a video" (suggested Phase 6). Hide each until built.
