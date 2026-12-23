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
- Each page is its own HTML file (`index.html`, `check/index.html`, `lab/index.html`), because GitHub Pages cannot redirect unknown addresses. List new ones in `vite.config.ts`.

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

**Phase 1 (the watercolor engine) is done: the owner said "Yeah it feels great" about version 26, and the speed test passed. Phase 2 (a complete small app) waits for the owner's go. Do not start it before that.**

- Round 1, speed and feel: `/lab` with paper, six paints, Brush, Water, drying, sliders and a speed test.
- Round 2, real watercolor: all twelve paints, three papers, Lift, Spatter, seven named demos, wet map, "Dry it", and finer grain, smoother edges and stronger pools of color to match `design/assets/`.
- Round 3, never lose anything, in the owner's order, with a stop to test after each:
  1. Saving, wet paint included. Done, passed in version 22 ("How a painting is saved and brought back" in `docs/ENGINE.md`).
  2. Undo and redo, wet paint included, at least 20 steps. Done, passed in version 23 ("Undo and redo" in `docs/ENGINE.md`).
  3. Two fingers zoom and move the page, and the paper grows. Done, passed in version 24 ("The sheet, zoom and moving" in `docs/ENGINE.md`), with the whole page wet at 60 frames a second.
  4. Export a picture, and record the strokes for the replay. Done, passed in version 25 ("Taking a picture" and "The recording" in `docs/ENGINE.md`). The replay on the Duo was exactly the same picture.
  5. Smooth edges instead of small steps, which the owner asked for after seeing a saved picture. Done, passed in version 26 ("Smooth edges" in `docs/ENGINE.md`), with the whole page wet at 60 frames a second.

- Done: project setup, publishing, `/check`, and the first run on the Duo. Results are in `docs/BRIEF.md` under "Measured on the Duo".
- Left to solve in Phase 2: after returning from another app, the open page sometimes loses 82 units at the top until the app is restarted. Folding, or turning the phone in the other app, did not set it off. See `docs/BRIEF.md`.

Decisions:

- The code and the website are public.
- A finger paints until the app first senses a Pencil, then it stops.
- Every one of the twelve paints has its own place in the engine, so swapping paints never touches the page.
- A full wash dries in about 60 seconds, with a slider. Wet paint waits while the app is closed.
- The brush refills each time the Pencil lifts.
- On the lab's sliders, Paper texture is 50% and "Paper shows in the paint" is 34%: the owner's settings when they approved the look.
- Wet bare paper shows as a cool tone until it is dry, because the owner lost sight of it after two or three strokes of water. It never changes the color of paint.
- No grey bands around the paper. The painting keeps its size and stays centered when the phone opens or turns. Every sheet is large enough for all positions from the start (951 x 934), and the phone shows more or less of it.
- The closed phone cannot show the whole sheet at once, because zooming out stops where grey would show. The owner is fine with that.
- Undo starts anew after the app was fully closed or the graphics were lost. Folding and rotating keep it. The owner is fine with that.
- No white paint: leave paper bare, or use Lift.
- A saved picture looks as if the page had been taped down and the tape taken off: the painting trimmed in a clean straight line, with bare paper around it. The whole sheet stays as a second choice. Tape while painting comes with screens 09 (Phase 3) and 14 (Phase 5).
- The owner has no other engine notes so far, so `docs/ENGINE.md` is the only source.

## Open questions

Not decided. Ask the owner; the suggestions are only proposals.

- Phase 1, round 3: the first round 2 engines lost Safari's graphics on the Duo (error 37442). **Solved in version 15**: having the chip add up which tiles are wet was the cause, and `src/engine/wetTiles.ts` replaced it. See the last points of `docs/ENGINE.md` before adding any drawing or reading back. Still open: returning from another app with a wet wash sometimes loses the graphics (once in an earlier version, once in version 16, most returns are fine). Version 18 returns gently; **not proven** to help: so far all returns with wet paint were fine, at least seventeen, after 4 to 33 seconds. From version 22 the painting comes back by itself when that happens. That worked once on the Duo, as far as the report shows with the Crash test. Undo uses up to 189 MB more graphics memory from version 23, the larger sheet about 46 MB more from version 24, and smooth edges about 11 MB more from version 26, so keep watching this.
- Phase 1: is the grid fine enough? The small steps along edges did bother the owner, and version 26 smooths them. A finer grid would be more work for the chip and changes the look, so only if that is not enough.
- Before Phase 2: about 1 in 200 ends of a stroke get a straight side with a square corner ("Smooth edges" in `docs/ENGINE.md`). Suggested: solve it before there are real paintings, because it changes how every edge falls a little.
- Phase 2: the clock and battery strip takes the right 84 units, where the designs put buttons (such as undo on 06 and 07, and the icons on 01). Closed screens have 382 units of width, not 466. Suggested: move the buttons left and let the paper run under the strip.
- Phase 2: screens 08 and 15 have no closed layout, and Home (01) has no open one. Suggested: propose them for approval.
- Phases 2 and 6: a column on screen 15 and the middle cards on 17 cross the fold. Suggested: shift them.
- Phase 2: the text for screen 15 says empty days stay empty, but the picture skips them. Suggested: follow the picture.
- No phase given: the mixing tray on 07 (suggested Phase 3), "Print the month" and "Make a video" (suggested Phase 6). Hide each until built.
