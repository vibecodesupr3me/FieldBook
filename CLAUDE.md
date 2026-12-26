# Field Book

A watercolor sketchbook for the iPhone Duo and Apple Pencil (USB-C). Web app first, iOS later.

## Where things are

- `docs/BRIEF.md`: what the app does, the build phases, decisions already made.
- `docs/ENGINE.md`: the watercolor engine and its contract.
- `design/README.md`: index of the 19 screens. Before building a screen, open its picture in `design/screens/` and its markup in `design/html/`.
- `design/phase-2/`: the same screens fitted to the real phone, and the layouts that were missing. The owner approved them, so they win over the pictures in `design/screens/`.
- `src/engine/` watercolor engine, `src/platform/` device access, `src/ui/` interface, `tests/` tests.
- `src/ui/useSheet.ts`: a sheet of paper on the screen, with everything that keeps it safe. The painting screen (`src/ui/paint/`) and the lab both use it.
- `src/ui/keeper.ts` stores a painting while it is made, `src/ui/pages.ts` knows all pages, `src/ui/month/` shows them.
- `src/ui/settings.ts`: the version number, and the settings the owner approved.

## Commands

- `npm run dev`: run locally. `npm test`: tests. `npm run build`: type check and build.
- Merging to `main` tests and publishes to https://vibecodesupr3me.github.io/FieldBook/ (`.github/workflows/site.yml`).
- The app is one page, `index.html`, and `src/ui/App.tsx` shows its screens. `check/index.html` and `lab/index.html` are pages of their own, because GitHub Pages cannot redirect unknown addresses. List new ones in `vite.config.ts`.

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

**Phase 1 (the watercolor engine) is done, version 27 included: the picture the owner saved with it shows all stroke ends round. The owner approved how the paint looks and feels. Do not change that unless they ask.**

**Phase 2 (a complete small app) is going on, with the owner's go. Do not start Phase 3.** The owner's order, with a stop to test after each step:

1. Pictures only: the missing layouts, plus 06 and 07 with the buttons moved. Done, approved (`design/phase-2/README.md`).
2. Painting, closed and open (06 and 07), saved automatically. Done, passed on the Duo in version 28. Finish is left out until step 4, because no button may do nothing. The painting is the same one as in the lab.
3. The paint box (08). Done, passed on the Duo in version 29, with the faint eye. It lies over the painting, which stays open below. Upright is a new layout without a picture.
4. Many pages, Finish with a name, and the month (15). Done, passed on the Duo in version 31 ("Everything worked from the test"), merged and published. One thing was added after that: throwing pages away, layout A (`away-a-*` in `design/phase-2/`), which the owner chose. Done, passed on the Duo in version 32 ("everything worked"), merged and published.
5. Home (01), with a small way to open the lab, which the owner needs for reports. Built in version 33, merged and published. On the Duo the tools were cut off at the bottom after unfolding while painting. Version 34 is made against that, on the branch `claude/gallant-lamport-qs000d`: **not confirmed on the Duo yet**.
6. The taped picture, and a backup file to export and import.

Then the owner uses it for a week.

Step 4, what is built:

- Storage: every painting is a page and stays (`src/ui/pages.ts`, `src/ui/keeper.ts`, "Many pages" in `docs/ENGINE.md`). By itself the app only takes away a loose sheet: one without a stroke, or a demo from the lab. The painting of version 29 became the first page (`moveIn`), checked with the real version 29 (`2c4afbf`) and wet paint.
- `src/ui/paint/FinishCard.tsx`, `src/ui/month/MonthPage.tsx`, and lab texts that no longer say that a painting is replaced.
- Version 31: upright, the month is laid out as on the closed phone, with New page beside the title (`design/phase-2/README.md`). Also moved off the fold or out of the strip: the text of an empty month, the arrows beside "September 2025", and the version on Home upright.
- `tests/month.browser.test.ts` tests all of it in a browser, with its own part in `site.yml`. Twenty copies with one mistake each were all caught. What it shares with the painting test is in `tests/browser.ts`, and with the test of Home in `tests/book.ts`.
- Decided while building, and the owner agrees: a page belongs to the day it was started; pages without a name are in the month too, so nothing gets lost; a sheet painted on by hand in the lab is a page like any other; an empty name is allowed; the arrow goes back to where the page was opened from; the month and its colors count strokes, also undone ones.

Throwing away, version 32: a bin beside New page in the month, a tick on every page that should go, and "Bring back" until the person leaves the month. The pages are only hidden until then, so they are back when the phone closes the app before that. The bin is not there while the month has no pages. "Many pages" in `docs/ENGINE.md` says what may erase a page.

Step 5, what is built: `src/ui/home/HomePage.tsx`, as in `design/phase-2/01-home-*`. It shares the list of pages, the pictures and the card of a day with the month (`usePages.ts`, `PagePicture.tsx`, `DayCard.tsx` in `src/ui/month/`). `tests/home.browser.test.ts` tests it, with its own part in `site.yml`. Decided while building, told to the owner with version 33:

- The large picture is the page that was open last. When that one was thrown away, or nobody painted on it, Home shows the newest page.
- The large picture always shows all of the painting. The approved picture fills its place, but that cut real paintings off.
- The week goes from Monday to Sunday, as in the picture. Today has the red frame.
- Home has a larger picture of each page, made when the person leaves it (`docs/ENGINE.md`, "Many pages"). Older pages look a little soft on Home until they are opened once.
- The device check moved from Home into the lab, under More.

What Phase 1 did:

- Round 1, speed and feel: `/lab` with paper, six paints, Brush, Water, drying, sliders and a speed test.
- Round 2, real watercolor: all twelve paints, three papers, Lift, Spatter, seven named demos, wet map, "Dry it", and finer grain, smoother edges and stronger pools of color to match `design/assets/`.
- Round 3, never lose anything, in the owner's order, with a stop to test after each:
  1. Saving, wet paint included. Done, passed in version 22 ("How a painting is saved and brought back" in `docs/ENGINE.md`).
  2. Undo and redo, wet paint included, at least 20 steps. Done, passed in version 23 ("Undo and redo" in `docs/ENGINE.md`).
  3. Two fingers zoom and move the page, and the paper grows. Done, passed in version 24 ("The sheet, zoom and moving" in `docs/ENGINE.md`), with the whole page wet at 60 frames a second.
  4. Export a picture, and record the strokes for the replay. Done, passed in version 25 ("Taking a picture" and "The recording" in `docs/ENGINE.md`). The replay on the Duo was exactly the same picture.
  5. Smooth edges instead of small steps, which the owner asked for after seeing a saved picture. Done, passed in version 26 ("Smooth edges" in `docs/ENGINE.md`), with the whole page wet at 60 frames a second.

- Done: project setup, publishing, `/check`, and the first run on the Duo. Results are in `docs/BRIEF.md` under "Measured on the Duo".
- Anything new that lies over a canvas goes inside `.paint` or `.lab`, or is `fixed` itself. Otherwise Safari may cut it off after unfolding (`docs/BRIEF.md`, version 33).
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
- Undo starts anew after the app was fully closed or the graphics were lost. Folding and rotating keep it. The owner is fine with that. From version 28 it also starts anew after going Home, which is fine with the owner too.
- Wet map is a simple on/off button on 07 already. The closed phone has no button for it, so the map is off there and comes back when the phone opens.
- The eye hides every tool and becomes very faint itself. A tap on it, with the Pencil or a finger, brings them back.
- The painting screen has no % button for the usual view. The owner does not miss it, and zooming out all the way ends there on the open phone held sideways.
- With nine paints, the + becomes a swap sign. The pictures have no button there, but then a paint could never be swapped again.
- Screen 06 is layout B: paints in a column on the left, tools at the bottom, as on 07.
- After the phone closed the app, it opens on the screen where the person was.
- No white paint: leave paper bare, or use Lift.
- A saved picture looks as if the page had been taped down and the tape taken off: the painting trimmed in a clean straight line, with bare paper around it. The whole sheet stays as a second choice. Tape while painting comes with screens 09 (Phase 3) and 14 (Phase 5).
- Buttons and text stay out of the clock and battery strip on the right. Paper may run underneath it.
- The month skips empty days, as in the picture of screen 15, and the column that crosses the fold moves.
- Everything that belongs to a later phase is hidden: camera, "Take the colors", "From the scene", saved palettes, Pencil setup, mixing tray, "Print the month". No buttons that do nothing.
- "Finish" asks for a name and saves the page. Tapping a page in the month opens it to keep painting. Replay comes in Phase 5.
- The app uses the lab's starting slider values as its settings.
- The version number goes up with every change to the app, and shows outside the lab too.
- Nothing is called fixed until the owner has confirmed it on the Duo.
- The owner has no other engine notes so far, so `docs/ENGINE.md` is the only source.

## Open questions

Not decided. Ask the owner; the suggestions are only proposals.

- Phase 1, round 3: the first round 2 engines lost Safari's graphics on the Duo (error 37442). **Solved in version 15**: having the chip add up which tiles are wet was the cause, and `src/engine/wetTiles.ts` replaced it. See the last points of `docs/ENGINE.md` before adding any drawing or reading back. Still open: returning from another app with a wet wash sometimes loses the graphics (once in an earlier version, once in version 16, most returns are fine). Version 18 returns gently; **not proven** to help: so far all returns with wet paint were fine, at least seventeen, after 4 to 33 seconds. From version 22 the painting comes back by itself when that happens. That worked once on the Duo, as far as the report shows with the Crash test. Undo uses up to 189 MB more graphics memory from version 23, the larger sheet about 46 MB more from version 24, and smooth edges about 11 MB more from version 26, so keep watching this.
- Phase 1: is the grid fine enough? The small steps along edges did bother the owner, and version 26 smooths them. A finer grid would be more work for the chip and changes the look, so only if that is not enough.
- Phase 6: the middle cards on screen 17 cross the fold. Suggested: shift them.
- No phase given: the mixing tray on 07 (suggested Phase 3), "Print the month" and "Make a video" (suggested Phase 6). Hidden until built.
