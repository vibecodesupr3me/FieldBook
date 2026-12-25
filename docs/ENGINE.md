# The watercolor engine

A separate piece in `src/engine/`. It knows about paper, water, paint and brushes. It knows nothing about screens, buttons, saving or the camera.

If the owner has other engine notes, they go in this folder. Read them, point out anything that conflicts with this file, and ask before choosing.

## What it must do

These seven behaviors are the test. Each needs a named demo on the `/lab` page.

1. **Flat wash.** A wide wet stroke dries to a mostly even tone.
2. **Dark edges.** Paint gathers at the edge of a wet area as it dries, leaving a darker rim.
3. **Wet into wet.** A stroke placed in a wet area spreads and softens. On dry paper the same stroke stays crisp.
4. **Bloom.** Clean water dropped into a damp wash pushes paint outward in a rough ring.
5. **Granulation.** Paint settles into the dips of the paper, more on Rough than on Smooth, and more for some paints than others.
6. **Glazing.** A second wash over a dry one darkens and shifts it, and the first wash stays put.
7. **Dry brush.** A fast or nearly dry stroke catches only the high points of the paper.

## Suggested approach

A starting point, not an order. If something better fits the phone, explain why and use it.

- Run the simulation on the graphics chip with WebGL2, on a grid coarser than the screen. Draw the final picture at full resolution with paper texture on top.
- Keep three layers, as in the well-known 1997 paper "Computer-Generated Watercolor" by Curtis and others: water moving over the paper, paint settling on and lifting off it, and water soaking through it.
- **Mix colors like paint, not light.** Give each paint its own absorption and scattering values (Kubelka-Munk), in a data file. Yellow and Cerulean must make green. Violet and Yellow must make a muted neutral, not grey light.
- **Track wet paint per pigment.** Nine paints is the most a page can have active, which fits in three four-channel textures. When an area dries, combine it into one finished color layer. Glazes can then stack without limit.
- Three textures hold twelve channels and the paint box holds twelve paints, so each paint keeps its own channel and taking one out of the tray changes nothing. A thirteenth paint will need channels to be shared: keep a paint's channel until it dries.
- Simulate only the parts of the page that are wet. When everything is dry, stop completely to save battery.
- Use a fixed time step, so the same strokes give the same result.
- Check for the texture formats it needs, and show a plain message if the device lacks them.

## Contract

All of it is built. `src/engine/types.ts` has the details. The interface uses only this. Change it when there is a good reason, and update this file when you do.

```ts
type PaperKind = 'smooth' | 'cold' | 'rough';
type Tool = 'brush' | 'water' | 'lift' | 'spatter';

interface PenSample {
  x: number;        // page units from the center of the page, not screen pixels
  y: number;
  tilt: number;     // 0 upright, 1 lying flat
  azimuth: number;  // radians
  speed: number;    // page units per second
  time: number;     // milliseconds since the stroke began
}

interface BrushState {
  tool: Tool;
  size: number;
  mix: { paintId: string; amount: number }[]; // what the brush was loaded with
  water: number;    // 0 to 1
  load: number;     // 0 to 1, runs down during a stroke
}

interface WetSummary {
  anyWet: boolean;
  secondsUntilDry: number;
}

interface WatercolorEngine {
  start(canvas: HTMLCanvasElement, page: { width: number; height: number; paper: PaperKind }): Promise<void>;
  resize(width: number, height: number, pixelRatio: number): void; // the canvas changed size; never touches the painting
  setView(view: { x: number; y: number; zoom: number }): void; // the page point in the middle of the canvas, and how large

  beginStroke(brush: BrushState, first: PenSample): void;
  addSamples(samples: PenSample[]): void;
  endStroke(): void;

  setDryingSpeed(multiplier: number): void;
  dryNow(): void;
  wetness(): WetSummary;
  showWetMap(on: boolean): void;                     // three bands: shiny, damp, nearly dry

  undo(): void;                                      // back to just before the last stroke, wet paint included
  redo(): void;                                      // until something new is painted
  history(): History;                                // how far both can go, and whether it is painting something again

  // Saving goes through `copyTo`, see below.
  load(saved: SavedPainting, watch?: (done: number) => void): Promise<number>; // on a sheet that was just started, as large or larger; gives the steps painted again
  exportImage(options?: {
    longEdge?: number;                               // pixels; without it, as sharp as the painting is
    area?: { x: number; y: number; width: number; height: number }; // page units around the middle; without it, the whole sheet
  }): Promise<Picture>;                              // the file, its size, and the step before which it was taken

  stop(): void;
}
```

`createEngine({ onProblem, copyTo })`: `onProblem` reports trouble in plain words, such as the phone taking back its graphics memory. `copyTo` hears of everything that changes the painting (`did`), and gets a copy of it in small pieces, over and over while it changes (`CopyReceiver` in `types.ts`). The engine does not know where they go; `src/ui/keeper.ts` stores them with `platform.files`. `setTuning`, `rest`, `wake`, `advance`, `workReport`, `loseGraphics` and `inspect` exist for `/lab` and the tests.

The mixing area on screens 10 and 11 is a second, small engine on its own canvas, using the same code.

## Recording

Record every stroke with its samples, brush and timing, plus a small picture at each saved stage. Replay (Phase 5) depends on it, and adding it later would leave old pages without a replay. Store the engine version with each recording. Built in version 25, see "The recording" below.

## Performance targets on the Duo

- The mark appears under the Pencil with no visible lag. Draw the wet mark first and let the simulation catch up.
- 60 frames per second during a normal stroke. Never below 30 with the whole page wet.
- If it falls behind, the water slows slightly. Never change the detail during a painting, because undo and Replay would then give a different picture. If the Duo is too slow, choose one coarser grid for everyone.
- Read all Pencil points between frames (`getCoalescedEvents`) so fast curves stay smooth.
- At least 20 undo steps, within a memory limit: one full copy of a wet page is about 50 MB (36 MB before version 24). Store what changed, and rebuild older steps from the recorded strokes.

## Tests

- Automated: water and paint amounts stay within limits, nothing becomes invalid (NaN), the same strokes give the same picture, and save then load gives back the same page.
- By eye: the seven demos, compared with the pictures in `design/assets/`. Those show the target softness, edges and grain.


## How it works now

- One grid cell is one page unit. Water, twelve floating paints and twelve settled paints sit in seven 16-bit textures. One pass moves them all by a sixtieth of a second.
- 16-bit numbers are too coarse for slow drying, so values are rounded up or down by chance. The chances come from the cell and the step number, so the same strokes still give the same picture.
- Paint leaving a cell is exactly what arrives next door, so none is made or lost.
- The rim of a wash dries faster than the middle. Water flows there to replace it and leaves its paint, which makes the dark edge.
- The engine works out from the brush marks which tiles can still be wet (`wetTiles.ts`), and only works on those. That time is never too short, so no wet paint is forgotten; the time it tells the person is a likely one. Dry paint joins the finished picture one block at a time, about once a second.
- Drying is about 60 seconds for a full wash (owner's choice). Paint time stops while the app is closed.
- The tests run the engine in Chrome with software graphics (`tests/engine.browser.test.ts`).
- The wet map's bands follow what paint does there: color runs above a quarter of a normal coat of water, edges go soft down to half damp, and below that new strokes stay crisp.
- Wet bare paper is drawn darker and cooler, by the water on it and by its dampness, so it stays in sight as long as new paint would still run there. Never on paint, also not on a pale wash; it fades out in the faint fringe, because a sharp end leaves a pale ring around strokes. The owner wants to see that the paper is wet, without water changing the color. A test checks this. The wet map is the exception: it greys the whole painting on purpose.
- Lift takes most of the floating paint, some of the settled paint (less of a staining one), and thins dry paint without changing its hue.
- The owner's target for paint is a photo of a real wash: nearly smooth bare paper, fine uneven flecks in the paint, thin ragged dark rims, and wet colors that creep into each other like clouds. The photo is not in the repository, because its rights are not known.
- The paint's grain is its own fine pattern in the paper texture, apart from the real bumps that the dry brush uses. On Rough the real bumps made dry washes fall into two flat tones, which the owner saw as noise. Light and shadow show more in paint than on bare paper.
- `ways` holds how easily water and paint pass between each pair of cells. Both cells read the same number, so no paint is made or lost. It never lets water run faster than before, which `wetTiles.ts` counts on. It adds three look-ups per wet cell. Versions 18 to 20 painted at 60 frames a second with it.
- Spatter gets its drops from the stroke's number, so a recorded stroke lands the same way again.
- Never do more than two steps in a frame. The first round 2 demos ran 16, and the Duo cut off the page's graphics (error 37442, context lost). After that the phone can refuse new graphics to the app. Demos now dry at the normal pace.
- The app draws no more pixels than the Duo has proven (2.8 million, 60 frames a second in round 1), so the full open screen gets about 2.1 per unit instead of 3. Raise it only after a clean run on the Duo.
- Call `rest()` when the app goes to the background and `wake()` when it returns. iOS refuses graphics work from the background, and Safari may then refuse new graphics until it is quit. Never ask for a new context while hidden.
- After `wake()` the engine waits half a second, draws the page once, and goes on only when the chip has finished that. Strokes made meanwhile are painted then. Version 16 went on at once, and one return on the Duo left the chip stuck for a second and lost the graphics. That this prevents it is **not proven**.
- Never use `flat` values between the shaders. Safari turns WebGL into Metal, and `flat` sends every such draw through extra code that is known to lose the graphics (WebKit bugs 286297 and 289601; MapLibre removed them too). A test checks this.
- Asking again with another `power` setting does not help after a refusal: on the Duo all three were refused. Only closing Field Book did.
- One engine paints one sheet. For a new sheet or another paper, stop the engine and start another on a new canvas.
- One drawing command that runs too long makes the phone stop it, and Safari's graphics then stay dead (WebKit pull request 77629). Hand work over in short pieces with `flush`, and never start a frame while two are unfinished.
- Never have the graphics chip add up which tiles are wet, and never ask it for anything back while painting. Every half second the engine used to do both, and the Duo lost its graphics in 9 of 19 first strokes. Without it, none of 20, then none of 40. A test checks this.
- Tested apart on the Duo, the adding up alone lost the graphics on stroke 13, though nobody read the result. Why is **not known**. Until it is, be wary of any drawing that visits a whole tile of cells for each pixel.
- Reading back 64 x 64 cells every half second while painting was fine in 20 of 20 strokes. That does not prove a whole page (about 36 MB) is safe. Saving reads small pieces, between strokes. The Duo passed that in version 21: 20 of 20 full wet pages.

## How a painting is saved and brought back

A stored painting is a copy of the page plus everything done since. Copying passed on the Duo in version 21, and bringing the painting back in version 22, also after the graphics were taken away on purpose. Version 23 changed how copies are made and stored, because of undo, and passed too.

Making the copy:

- `copier.ts` reads one piece of 64 x 64 cells in a frame, only between strokes, and never waits for the chip. A piece is at most 295 KB. A completely wet page has 225 pieces (165 before version 24).
- The page only makes sense as it was at one moment, because water runs from cell to cell. So a copy is read from a snapshot, the same kind that undo uses (see below). Only the wet parts are read, and only the textures whose paints are in use.
- Every look of a piece of the finished picture has a number, its version. A version that was stored before is not read again.
- A new copy starts at the earliest 300 steps (5 seconds) after the one before, and once more when everything is dry. That is the most that would have to be painted again, plus the time one copy takes. While paint only dries, it waits 900 steps, to write less: a crash then only leaves the paint a little wetter.
- `keeper.ts` never writes over a piece, and writes the note that lists the copies last. A crash halfway leaves the copy before.
- An older copy stays, from before the last stroke. Without it, closing the app right after undo would bring the stroke back.
- Every piece carries a sum of its numbers. Damaged ones are left out on opening, and the lab says how many.
- What is read while the graphics vanish is all zeros, which would look like bare paper, so it is thrown away.

Everything done since:

- All that changes the painting is an `Action`: strokes, drying at once, and the drying and look settings. It carries the step before which it was done. The same actions at the same steps paint the same picture, so **anything new that changes the painting must go through `act` in `engine.ts`**, and anything new the engine remembers between steps must go into `EngineState`.
- `keeper.ts` stores actions within half a second, and at once when the person leaves. That half second is the most a crash can take.
- `pathOf` in `timeline.ts` turns the stored list into what has to be done again, without what was undone.

Bringing it back (`load`):

- Four pieces in a frame, then at most two steps in a frame, like all other work. The page shows plain paper meanwhile, and strokes wait. After a crash that is a few seconds at most.
- A stroke that was cut off is ended where it stopped.
- When the phone cannot read its storage, nothing is written over it. Only the owner can choose new paper then.
- Lost graphics bring the painting back without asking, at most twice in a minute.
- A sheet waits until the one before is stored, also when that one was on another screen (`allStored` in `keeper.ts`). With slow storage, going Home and straight back would otherwise open the painting without its last stroke.
- `tests/restore.browser.test.ts` stops a painting again and again, also halfway through a copy and right after undo, and wants exactly the same picture as without any stop.
- Undo starts anew then. It reaches back over the strokes that were painted again since the copy, and no further.
- Paintings from version 22 still open (`upToDate` in `keeper.ts`).
- Every copy knows how large its sheet was. A painting from a smaller sheet is put in the middle of the larger one (`placedOn` in `pieces.ts`), and the next copy stores all of it anew. This works only when the difference is a whole number of 128 cells on each side.
- **Not handled:** the app open in two Safari tabs at once. Both would write to the same painting.
- In Chrome, `finish()` does not wait for the graphics chip. A test that has to wait reads one pixel.

## Many pages

Built in version 30, passed on the Duo. `tests/month.browser.test.ts` checks in a real browser that no new sheet, demo or test, also in the lab, changes a single number of another page, and that throwing away takes the chosen pages and nothing else.

- `painting/latest` only says which page lies on the desk: `{ id }`. The id is the time the page was started. Until version 29 it held the whole note of the only painting.
- Every page has `page/<id>/note` (what `load` needs), `page/<id>/about` (name, strokes with each paint, where the paint is) `page/<id>/picture` (for the month) and `page/<id>/large` (for Home). Pieces, actions and the recording stay under `painting/<id>/`. The name is not in the note, so naming a page never gets in the way of a copy that is being stored.
- A sheet is marked with `loose/<id>` until its first stroke. A demo from the lab keeps that mark until the person paints on it. `tidy` takes away loose sheets, except the one on the desk, and nothing else.
- `throwAway` (version 32, passed on the Duo) takes away the pages that the person ticked in the month: everything stored of them, all of them or none, and the desk is cleared when one of them lay there. The month only hides them first and stores nothing of that. It calls `throwAway` when the person leaves the month, and waits for it. So the pages are back when the phone closes the app before that, or when the phone fails. **Nothing but `tidy` and `throwAway` may erase a page.**
- `allStored` comes before a page is opened, listed or started. It waits for the page before, and turns the note of version 29 (or 22) into the new files, all at once or not at all. A new sheet must never start without it, or it would write over that note.
- The picture for the month is made after a pause of 6 seconds and when the person leaves the page. It shows the square around the paint (`squareFor` in `pages.ts`).
- The large one for Home (1024 pixels, version 33, not confirmed on the Duo yet) is only made when the person leaves the page, right after the small one. Strokes wait while a picture is made, and four squares take longer than one. Storing a new small one takes the large one away, so Home never shows an older painting than the month. Without a large one, Home shows the small one. That is so for pages from before version 33, until they are opened once more.

## Undo and redo

Passed on the Duo in version 23.

- Undo goes to the moment just before the last stroke, with the wet paint of that moment. From there the paint goes on drying. Redo goes forward to the moments that were left, until something new is painted. The settings stay as they are, and "Dry it" is not a step of its own.
- Each stroke begins with a snapshot (`snapshots.ts`): all that is wet, plus the version of every piece of the finished picture. A piece of the finished picture is put away only when it is about to change and a snapshot still needs it. So **anything that draws into the finished picture must call `snapshots.change` first**.
- Snapshots live on the graphics chip, in sheets of 19 MB that are made when needed, 189 MB at most. Nothing is read back for undo.
- When that is full, the snapshot that is missed least is given up (`giveUp` in `timeline.ts`). Going back there means painting again from the one before it, two steps in a frame. The page keeps showing what it did, and new strokes wait. On a page that is wet all over with paints from all three textures, only about five moments are at hand. With half the page wet and two of those textures in use it is about twelve.
- It reaches 20 to 30 strokes back. Only when the memory would be too small for even one more moment does it forget the oldest ones earlier.
- The step number never goes back, because chance depends on it. After a jump the page is as it was, and the steps count on. A stored list shows that as a `skip`.
- `tests/undo.browser.test.ts` compares every number of the page, with plenty of room and with little.

## The sheet, zoom and moving

Passed on the Duo in version 24.

- Every sheet is 951 x 934 from the start (`drawingSize.ts`), so it fills the phone closed, open and upright. The phone then only shows more or less of the same sheet, and nothing has to grow while there is wet paint on it. It takes 38% more cells than before, and about 46 MB more graphics memory.
- Paper bumps, grain, `ways` and all chances are placed from the middle of the page (`origin` in the shaders), so a sheet of another size has the same paper under the painting. A test paints on two sizes and compares. **Anything new that depends on the place on the page must subtract `origin`.**
- `src/ui/view.ts` works out what the screen shows. It never goes beyond the paper, so there are no bands. Closed, zooming out stops at 73%. Zooming in stops at 300%, because edges of strokes fell into steps beyond that. Version 26 smooths those, so it could go further if the owner wants to.
- `src/ui/twoFingers.ts` waits until a finger has moved 6 units, because a resting hand shifts a little. When the Pencil lands within half a second after the page began to move, it was the hand: the page goes back, and those touches count no more until they are lifted.
- A finger that may paint waits a tenth of a second for a second finger. The Pencil never waits.
- Brush size and speed count in page units, so zoomed in the brush looks larger, as a real one would.
- A moved or zoomed page is drawn whole. Otherwise only the wet parts are drawn anew.

## Smooth edges

Passed on the Duo in version 26, with the whole page wet at 60 frames a second. The owner found the edges in a saved picture "a bit pixelated". One grid cell is about two pixels on the screen and three in a picture, so outlines went in small steps.

- `viewFragment` now draws the painting into a sketch as large as the canvas (about 11 MB). `smoothFragment` draws that on the screen. It looks at 16 places up to 2.4 cells around a pixel to find which way an edge runs, and blends the colors along the edge, never across it. So edges stay as sharp and as dark as they were.
- It leaves alone what only varies: where the colors around differ a lot, but not from one side to the other, it is the speckle of a dry brush. Smoothed too, that turned into worms. Bare paper and the inside of a wash change by a few of 255 at the very most. A test measures all this, also on a light tint.
- Pictures go through the same two steps, with a margin around each square, or the squares would show.
- It works on what is shown, not on the paint. So older paintings get smooth edges too, and `engineVersion` did not have to go up.
- The smallest drops of Spatter, a few cells large, stay a little angular.
- It is up to 23 look-ups for each pixel, in one more draw in a frame. **Ask for a speed test on the Duo after changing it.**

## The ends of strokes

Passed on the Duo in version 27: the picture the owner saved with it shows all stroke ends round. Before that, in a picture from the Duo, one stroke ended in a straight side with a square corner, as if it had been cut off. No paint was lost: the wobble that makes edges look made by hand did it.

- That wobble is noise on a square grid, with lumps as large as 19 cells. At a round end, two of those can turn out as two straight sides. About 6 in 100 ends had some square corner, and 1 in 200 one as clear as in that picture.
- Turning the grid only turns the corners with it (measured: 6 in 100 as before). So the lumps now grow calmer past the end of the line, up to 80% for the broad ones and 30% for the small ones. In 700 ends drawn with that formula, none had a square corner.
- The sides of strokes stay as the owner approved them. They move by 0.03 of a cell on average.
- Marks with a radius under 6 cells, such as thin lines and drops of Spatter, are as before.
- `engineVersion` is 2 from here on. "Check recording" says so when an older version painted a part.

## Taking a picture

Passed on the Duo in version 25: a whole sheet took 2.3 seconds (0.9 MB), and what the screen shows 0.4 seconds.

- `exportImage` draws the painting anew, sharper or smaller than the screen. A whole sheet at full detail is 2853 x 2802 pixels, three for a page unit. More would only be larger, not sharper.
- That is far more than the Duo has drawn or read at once. So `picture.ts` draws squares of 512 x 512 pixels and reads them in parts of 262 KB, no larger than the pieces saving reads, one in a frame. A whole sheet takes about two and a half seconds at 60 frames a second.
- Paint and strokes wait meanwhile, or wet paint would not fit together where two squares meet. Strokes made in that time are painted afterwards.
- It leaves out the wet map and the cool tone of wet bare paper. Both only help while painting.
- The file is a JPEG at 95% quality, made on a canvas that is kept off the graphics chip. When the graphics are lost or the sheet is closed, whoever asked for the picture is told so.
- iOS shares a file only right after a tap, and making the picture takes longer than that. So the picture is shown first, with its own button to share it (`platform.share`).

## The recording

Passed on the Duo in version 25: painted again from the recording, the picture was exactly the same.

- Every action since the first stroke stays with the painting, also what was undone. `keeper.ts` used to throw away what no copy needed any more; now it packs that and puts it under `replay/strokes/`. `openRecording` gives all of it, in order.
- `recording.ts` packs a point of the Pencil in 24 bytes. That is about 8 KB for a second of painting, so about 5 MB for ten minutes without lifting the Pencil.
- Points are rounded to how they are stored *before* they are painted (`storable`). Otherwise the replay would paint a slightly different picture.
- Each stroke has the time of day it began, for the times on screen 16. Steps count only while something is wet or being painted.
- **Raise `engineVersion` in `recording.ts` whenever the same strokes would paint another picture than before.** Each stretch of a recording says which version painted it and on which sheet. After such a change, a replay of an older painting no longer matches it exactly.
- When nothing was painted for six seconds, `src/ui/useSheet.ts` stores a picture of 512 pixels under `replay/pictures/`, with its step. These are the stages of screen 16, and what is left to show if a later engine paints differently.
- To play it: `pathOf` takes out what was undone, and `load` on an empty sheet paints it, with `watch` to look on.
- Painting again runs at most two steps in a frame, so twice as fast as it was painted. **For Phase 5:** going straight to a late stage of a long painting would take minutes. It will need whole copies of the page at some stages, or patience.
- Paintings from before version 25 have no recording, because their first strokes are gone.
- "Check recording" in the lab paints the recording on an empty sheet and compares it with the painting. Both are exactly the same, in Chrome and on the Duo (11 strokes, 5040 steps, 42.5 seconds).
