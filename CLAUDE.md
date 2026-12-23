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
- Each page is its own HTML file (`index.html`, `check/index.html`, `lab/index.html`, `finder/index.html`), because GitHub Pages cannot redirect unknown addresses. List new ones in `vite.config.ts`.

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

**Current phase: 1 (the watercolor engine), in three rounds. Round 1 passed on the Duo (60 frames a second, "feels great", texture to refine). Round 2 is built and waits for the owner's test.**

- Round 1, speed and feel: `/lab` with paper, six paints, Brush, Water, drying, sliders and a speed test.
- Round 2, real watercolor: all twelve paints, three papers, Lift, Spatter, seven named demos, wet map, "Dry it", and finer grain, smoother edges and stronger pools of color to match `design/assets/`.
- Round 3, never lose anything: undo, save and load, export, recording, growing the page, pan and zoom, recovery when graphics memory is lost.

- Done: project setup, publishing, `/check`, and the first run on the Duo. Results are in `docs/BRIEF.md` under "Measured on the Duo".
- Left to solve in Phase 2: after folding, the open page can lose 82 units at the top until the app is restarted.

Decisions:

- The code and the website are public.
- A finger paints until the app first senses a Pencil, then it stops.
- Every one of the twelve paints has its own place in the engine, so swapping paints never touches the page.
- A full wash dries in about 60 seconds, with a slider. Wet paint waits while the app is closed.
- The brush refills each time the Pencil lifts.
- No white paint: leave paper bare, or use Lift.
- The owner has no other engine notes so far, so `docs/ENGINE.md` is the only source.

## Open questions

Not decided. Ask the owner; the suggestions are only proposals.

- Phase 1: Safari takes the lab's graphics away on the Duo (error 37442), and then refuses every new page until Field Book is closed (probably WebKit bug 328185, pull request 77629). **The cause is not known.** Versions 3 to 11 each removed a suspect and it still happened: too much work at once, the background, `flat` values, redrawing the paper, wiping the page. What the logs share: nearly always the first stroke on a new sheet, perhaps one time in six, so a few good tries prove nothing. `/finder` now makes first strokes by itself with one engine change at a time (`src/ui/finder/plan.ts`, `Trial` in `src/engine/types.ts`). Results so far, with no Pencil: as it is crashed on stroke 5, warmed up on 4 (before the first picture was shown, so in the preparation), wetness read directly on 1, four textures at a time on 9. So none of those three helps, and the crash does not need several sheets to build up. Waiting after each step crashed on 4. Whole view each time crashed on 4. All six came after a pause of 0.2 or 0.4 seconds between the new sheet and the stroke (6 of 15), none after 0.7 or 1.2 (0 of 12); that is 1 in 59 by luck. But four of the six were also the fourth sheet since the page loaded, so it may be the count of sheets instead. Finder 3 tests a long pause, plain paper, water without brush, brush without water, no measuring, whole view and a small sheet, 20 strokes each. Results were found again after closing the app; an earlier report that they were gone is unexplained. The part buttons only show while nothing runs (Stop brings them back). Round 3 must check that a save survives a crash and a close. **Use its results before changing anything else**, then remove the finder and the trials that lost. Round 3 must save the painting before the app goes to the background and bring it back by itself.
- Phase 1: is the grid fine enough? Seen very close, edges show small steps. Look at this only once the crash is understood.
- Phase 2: the closed page (678 tall) is slightly taller than the open screen (669). Suggested: add paper at the sides, keep the full height, pan to reach the last 9.
- Phase 2: the clock and battery strip takes the right 84 units, where the designs put buttons (such as undo on 06 and 07, and the icons on 01). Closed screens have 382 units of width, not 466. Suggested: move the buttons left and let the paper run under the strip.
- Phase 2: screens 08 and 15 have no closed layout, and Home (01) has no open one. Suggested: propose them for approval.
- Phases 2 and 6: a column on screen 15 and the middle cards on 17 cross the fold. Suggested: shift them.
- Phase 2: the text for screen 15 says empty days stay empty, but the picture skips them. Suggested: follow the picture.
- No phase given: the mixing tray on 07 (suggested Phase 3), "Print the month" and "Make a video" (suggested Phase 6). Hide each until built.
