# Field Book: product brief

## The idea

A watercolor sketchbook that lives on a folding phone. You see something, take its colors with the camera, try a quick thumbnail on the outer screen, then open the phone and paint it properly. Or you skip all of that and just paint. Finished pages collect into a month.

The paint should behave like watercolor: it flows, blooms, dries, and layers. That behavior is the reason to use the app.

## Decisions already made

- The thumbnail is optional. After taking colors, the choice is "Thumbnail first" or "Paint now".
- You can always just paint: no camera, no timer, no setup.
- A page starts with five paints. A + button adds more, up to nine. At nine, a swap sign takes the place of the +, because the paint box is also where one is swapped for another.
- Taking a paint out of the tray never changes paint already on the page.
- Web app first, iOS later.

## The device

- iPhone Duo. Inner display 7.6 inches, 1878 x 2670 pixels. Outer display 5.4 inches, 1398 x 2034 pixels.
- Usable sizes, measured in Phase 0 from the Home Screen: **466 x 678 closed** and **951 x 669 open** (landscape). Open and turned upright should be 669 x 951 (not measured). Lay out from the space available, never from the device name.
- The design pictures were drawn at 890 x 626 open and 626 x 890 half folded, so the real open screen has about 7% more room each way.
- One layout unit is close to the same physical size on both screens (about 152 to the inch), so keeping a painting's size in units keeps its physical size.
- Apple Pencil (USB-C): tilt, no pressure, no squeeze, no double-tap.
- Safari reports no fold features (Device Posture and Viewport Segments) in version 27.3. Half folding looks exactly like open: same size, no event. Opening and closing do change the size. Use the fold features if they appear, but every fold behavior needs a button that works without them.
- Installed to the Home Screen as a PWA, so it runs without browser bars.

### Measured on the Duo in Phase 0 (Safari 27.3)

- Opening and folding did not reload the page, and the scribbles stayed.
- When open, Safari still reports the closed `screen` size (466 x 678) and a pixel ratio of 3. The panel has about 2.8 pixels per unit, so a canvas at ratio 3 draws slightly more than the screen shows. Use the window size, never `screen`.
- Pencil: 317 to 378 points per second, in 89 to 98 events per second. No strokes were cut short.
- Tilt runs from 0 (upright) to 74 degrees (as flat as it goes), read off the page by the owner. The direction of lean changes correctly all the way round.
- A palm resting on the screen sends no touches while the Pencil is down.
- Safe edges are right 84, bottom 34, both closed and open. Screenshots confirm the right one: the clock, battery and signal sit in a strip on the right side, not along the top. Closed they are 87 to 147 units down, open 23 to 105 units down. Buttons and text stay out of the strip, which leaves 382 units of width closed and 867 open. Paper may run underneath it.
- The open height is not constant. It was 669 when recorded, but a later screenshot shows 587, with an empty band of 82 across the top. After closing the app fully and starting it with the phone open, the height was 669 again and the band was gone, so it seems to appear only in a page that has been through folding. The cause is **not known**. Layouts must work at both heights.
- WebGL2 works, with drawing to 16-bit and 32-bit float textures, filtering and blending. Largest texture 16384. The graphics context was not lost when folding.

### Measured on the Duo in Phase 1, round 1

- Painting: 61 frames a second, slowest frame 18 ms. Whole page wet: 60 frames a second, slowest 36 ms.
- The usable size was 469 x 669 during this test, which is neither the closed size nor the open one. How the phone was held is **not known**. The canvas covered about half of the open screen, so speed on the full open screen is still to be measured.

### Measured on the Duo in Phase 1, round 2

- Version 5, phone open (951 x 669, 2.11 pixels per unit): painting 60 frames a second and whole page wet 60 frames a second, slowest frame 18 ms in both.
- The Dark edges demo ran without a crash at its normal pace.
- Switching apps: four switches kept the wet painting, one lost the graphics on return after 17 seconds away. Reopening the lab worked.
- Owner: "I wish the paper had slightly more texture". Version 6 raises it and adds a slider.
- Crash finder 6, automatic first strokes with version 15: new engine 40 of 40 fine; reading 64 x 64 cells back every half second 20 of 20 fine; adding up on the chip crashed on try 13, with the adding up unfinished for 27 ms.
- Version 15 in the lab, phone open (951 x 587): 12 paper changes, most painted on at once, several minutes of painting and one switch to another app for 21 seconds, all without losing the graphics. Painting ran at 60 frames a second, slowest frame 89 ms (cause **not known**).
- The owner set Paper texture to 50%, half of what version 6 brought. It is the standard from version 16.
- Version 16, phone open: painting 60 frames a second, slowest frame 19 ms. Three returns from another app, after 270, 9 and 9 seconds, all kept the graphics. On the last one the usable height went from 669 to 587 and the empty band at the top came back. Whether the phone was folded meanwhile is **not known**.
- Owner on version 16: the edges are okay, but the noisy grain on dry paint is "not great", it was "much better before". That was Rough paper with Paper texture at 15%. The speckle dates from round 2 and showed once the light and shadow were turned down. Version 17 replaces it, after a photo of a real wash the owner sent as the target (described in `docs/ENGINE.md`).

- Version 16 again, longer: the graphics were lost once, 1.0 second after returning from another app with a wet wash, phone closed (466 x 678 at 2.99). The work handed over right after the return never finished. The app had been away 17 seconds, as in the loss of an earlier version. A return after 7 minutes in the same test was fine.
- Same test, page upright (669 x 869): whole page wet 60 frames a second, but painting on Rough 45, slowest frame 34 ms. Why is **not known**; earlier tests painted at 60.
- Owner on Rough in version 16: grain "still too strong for sure". Version 17 was not merged yet, so its softer grain is still untested. How far wet colors run is "fine for now", also said about version 16.
- Version 18, page upright (669 x 869): painting and whole page wet both 60 frames a second, slowest frames 89 and 19 ms. So the uneven creeping of version 17 fits. One return with wet paint, after 13 seconds, was fine.
- Owner on version 18: Cold with touching wet colors "looks way better", with "Paper shows in the paint" at 34%. Wet paper should be "slightly more noticeable": it was lost from sight after two or three strokes of water. Version 19 shows it until it is dry.
- Version 19, page upright: painting 61 frames a second, slowest frame 18 ms. One return with wet paint, after 5 seconds, was fine.
- Owner on version 19: "don't make the water affect the tone of the paint itself, I just need a visual representation of when the paper is wet". The muddy sample was the Wet map left on; without it the dry colors were clean. Version 20 also takes a slight blue shift off very pale wet paint.
- Version 20, phone open: painting 61 frames a second, slowest frame 18 ms, also with about three quarters of the page wet (497,000 of 645,000 cells). Five returns with wet paint, after 32, 15, 27, 15 and 33 seconds, all kept the graphics. "Wet paper shows" stayed at 100%.
- In the same test the usable height went from 669 to 587 on the first return from another app and stayed there. That is the second time a return, not only a fold, came with the empty band. The owner does not think the phone was folded.
- Retest: folding the phone and opening it again, with a wet painting, kept it wet and kept the full height of 669. So folding alone does not cause the band.
- Held upright, the page is always 869 tall, also on a fresh start, while the screen is 951. The missing 82 is a strip at the top that iOS keeps for the clock. The band on the sideways phone is also 82, so it may be that same strip, left over. The owner tried turning the phone upright in another app and coming back sideways: no band. What sets it off is **not known**. Things to try when it shows up again: `apple-mobile-web-app-status-bar-style` set to `black-translucent` (may need adding to the Home Screen again, and may turn the clock white), or giving the page behind the strip the color of the paper.

### Measured on the Duo in Phase 1, round 3

- Version 21, phone open. Saving test: 20 of 20 full wet pages (165 pieces each) were read back and stored, slowest 5.2 seconds, without losing the graphics. While that went on: 60 frames a second, slowest frame 41 ms.
- Same version, with copying on: painting 61 frames a second (only 68 frames measured) and whole page wet 60 frames a second, slowest frame 18 ms in both. While painting, the largest copy had 37 pieces, the longest took 0.7 seconds, and the slowest writing 22 ms.
- After closing and reopening the app, the last copy was still whole (164 pieces).
- One return after 46 seconds with a dry page kept the graphics, but the usable height went from 669 to 587 again. It was gone after a full restart. A return with wet paint was not tested in this version.
- Version 22, phone open. Closed fully with wet paint and opened again after 3 seconds: the painting came back in 0.1 seconds, still wet, nothing damaged.
- Same version, graphics lost during use, by the Crash test as far as the report shows: the painting came back by itself in 3.4 seconds (117 pieces, 347 steps painted again).
- Three returns from another app with wet paint, after 30, 25 and 4 seconds: the graphics stayed each time. The usable height went from 669 to 587 again after the first.
- Painting 61 frames a second, slowest frame 22 ms. The report's "while copying: 34 frames" was a measuring fault: it counted 25 seconds in another app. Without those it was 61.
- Saving wrote 350 MB in about a minute of painting (11 copies), slowest writing 61 ms. More than needed, so version 23 writes less.
- Version 23, phone open, 24 strokes with wet paint: undo and redo worked. How much of the page was wet is **not known** (a copy had 147 pieces, wet and dry together). Going back or forward had to be painted again 16 times, taking 0.02 to 1.8 seconds; the longest were several quick taps in a row. The graphics stayed.
- Same version: closed fully twice with wet paint, the painting came back in 0.3 and 0.4 seconds, nothing damaged, nothing to paint again.
- One return from another app with wet paint, after 17 seconds: the graphics stayed. The usable height went from 669 to 587 again.
- Painting 63 frames a second (only 20 frames measured), while copying 60, slowest frame 35 ms. The speed test was not run.
- Version 24, page upright (669 x 869), the first with the larger sheet: whole page wet 60 frames a second, slowest frame 37 ms. Painting 61, slowest 42 ms. Moving the page with two fingers 60, slowest 19 ms. While copying 59, slowest 58 ms.
- Same version: the page was moved three times, and one of those was taken back because the Pencil landed right after it. The owner said nothing about grey bands or the color of the strip behind the clock.
- Five returns from another app with wet paint, after 5 to 24 seconds: the graphics stayed each time. On the first one, sideways, the usable height went from 669 to 587 again.
- Closed fully with wet paint twice, once for two hours: the painting came back in 0.4 seconds both times, nothing damaged.
- The longest copy took 3.9 seconds. Undo used all of its 189 MB, and had 10 of 17 moments at hand. Undo itself was not tried in this version.
- Version 25, page upright: pictures of the whole sheet (2853 x 2802, 0.9 MB) took 2.3 seconds, and one of what the screen shows (927 x 1204, 0.2 MB) 0.4 seconds. Saving one to the phone worked. The owner found the edges in it a bit pixelated, which version 26 changes.
- Same version, "Check recording" with 11 strokes: 5040 steps in 42.5 seconds, and the picture was exactly the same.
- Painting 61 frames a second, slowest frame 31 ms. Moving the page 60, slowest 18 ms. While copying 59, slowest 69 ms. The speed test was not run.
- One return from another app with wet paint after 7 seconds, and one with a dry page after 15 seconds: the graphics stayed both times. Closed fully with wet paint, the painting came back in 0.4 seconds, nothing damaged.
- The owner saw no grey bands around the paper. The color of the strip behind the clock is still **not known**.
- Version 26, page upright, smooth edges: whole page wet 60 frames a second, slowest frame 18 ms. Painting 62, slowest 28 ms. Moving the page 60, slowest 39 ms (30 moves, zoomed in to 171%). While copying 60, slowest 48 ms, longest copy 1.6 seconds. A picture of the whole sheet still takes 2.3 seconds.
- Same version, started anew three times with wet paint, twice on the closed phone: the painting came back in 1.0 seconds each time (234 pieces), nothing damaged. No graphics were lost.
- The owner about the feel of the paint in version 26: "Yeah it feels great". That ends Phase 1.
- Version 27, the ends of strokes: the picture the owner saved after it shows all of them round.
- Same version, a longer report: painting 63 frames a second, slowest frame 49 ms. Moving the page 60, slowest 18 ms (20 moves). While copying 60, slowest 86 ms, longest copy 7.6 seconds, slowest writing 323 ms. Both are higher than before (3.9 seconds and 61 ms); why is **not known**. A picture of the whole sheet took 2.3 seconds.
- The painting came back four times in 0.6 to 0.7 seconds, nothing damaged, once with wet paint after 53 minutes away. Two returns from another app, after 21 seconds with wet paint and after 23 minutes with a dry page: the graphics stayed.
- The usable height went from 869 upright to 587 sideways after a return from another app, so the empty band is still there.

### Measured on the Duo in Phase 2

- Version 28, the painting screen, closed, open and upright: painting 60 frames a second, slowest frame 42 ms (240 frames). Moving the page 60, slowest 18 ms. While copying 59, slowest 42 ms, longest copy 5.5 seconds, slowest writing 86 ms. The whole page wet was not measured in this version.
- Folding and turning with wet paint kept everything. The painting came back each time it was opened again (0.3 to 2.1 seconds, nothing damaged), also after a full close with wet paint. Six returns from another app with wet paint, after 2 to 41 seconds: the graphics stayed each time.
- A new clue about the empty band: turning from upright to sideways, the page was first 951 x 587 and one second later 951 x 669. So the phone passes through the short height on a turn, and after some returns from another app it stays there (it did in the same test). The closed page was once 596 tall instead of 678, also 82 less, just as the app went to the background.
- The owner on version 28: everything in the list of things to try worked. The eye should become very see-through instead of disappearing, so it can be tapped again with the Pencil or a finger. Version 29 does that.

- Version 29, the paint box: passed, with the faint eye.
- Version 29 to 30, tried here with the published version 29 and wet paint: after the update nothing stored was lost, and the painting was in the month. The owner's own painting came along too: their picture of the month shows it.
- Version 30, many pages, Finish and the month: "everything worked great". Held upright, the buttons and colors at the top of the month took too much room: 394 of the 869 units, so only two rows of pages fitted. Version 31 makes that 85.
- Version 31, the new month upright, Finish, several pages on one day, and new sheets in the lab: "Everything worked from the test".
- That picture of version 30 was taken upright: 669 x 951 with the strip for the clock, so the page itself was 869 tall again.
- Version 32, throwing pages away: "everything worked".
- Version 33, unfolding while painting: the tools were cut off in a straight line at 587, while the paper went on to 669. "Wet map" was there, but cut off too. Everything was laid out for 669. In the source of WebKit (`updateCompositedBounds` in `RenderLayerBacking.cpp`) the reason seems to be this: Safari clips each layer that lies over a canvas to the height of the *page*. The height of the *screen*, where everything `fixed` goes, comes from iOS and can be ahead of it. Most likely the page stayed at 587. Version 28 already showed that the phone passes through 587 before 669 on a turn.
- Version 34 against that, **not confirmed on the Duo yet**: `transform: translate(0)` on `.paint` and `.lab`, because Safari does not clip inside anything transformed, and `src/platform/web/tallPage.ts`, which keeps the page as high as the screen, so that touches down there should arrive too. The report of the lab says "page 587 high, screen 669" whenever the two differed. It could not be reproduced here: in Chrome both are always the same, and WebKit on Linux (2.52) drew the tools whole as soon as the page grew, also without these changes. It does show version 34 correctly at all sizes. The empty band of 82 at the top is another matter, and still open.

### What happens when the phone opens or closes

- Closed to open: the page grows. The painting stays the same physical size and stays centered, and blank paper is added around it.
- Open to closed: nothing is cropped. The outer screen shows part of the same page, and two fingers pan and zoom.
- Wet paint keeps moving and drying through the change.

## Input

- Pencil paints. Tilt sets stroke width: upright is a fine line, leaning over is a wide wash. Speed sets dryness: a fast stroke skips over the paper texture.
- The brush carries a load of paint and water. Both run down as you paint.
- Once the app has sensed a Pencil, one finger does nothing on the page unless "Finger paints with water" is on. Two fingers pan and zoom.
- Safari may not deliver Pencil and touch at the same time, so do not design anything that needs both at once.
- Until the app first senses a Pencil, a finger paints at a medium tilt. A mouse always does. This is also how it is tested on a computer.

## Look

| Use | Value |
|---|---|
| Text and dark buttons | `#2A2230` |
| Main action | `#B8391A` with white text |
| App background | `#F1F3F4` |
| Paper | `#FCFBF8` |
| Cards and light buttons on the background | `#FFFFFF` |
| Light buttons on paper | `#E6EAEC` |
| Water button | `#CFE6EE` |
| Tape | `#9CC2D8` |

- Interface font: Figtree, 500 and 700. Handwritten font: Caveat, 600, for page names, notes and the month.
- Buttons are pills. One main action per screen.
- Keep the interface quiet. The painting is the only loud thing on screen.

## The twelve paints

Violet, Coral, Yellow, Indigo, Teal, Cerulean, Green, Viridian, Rose, Ochre, Umber, Grey. A new page starts with the last paints used. The very first page starts with Violet, Coral, Yellow, Indigo and Teal. More paints can come later, so keep them in one data file.

## Build phases

Each phase ends with something the owner can open on the phone. Stop and wait for feedback after each one.

### Phase 0: project and device check

- Set up the project: TypeScript (strict), Vite, React for the interface, Vitest for tests, PWA support.
- Put it online for free with GitHub Pages, and update it automatically when work is merged.
- Build one page, `/check`, that reports: the usable screen size and pixel ratio, open and closed; whether resizing keeps the page alive; Pencil events per second; the live tilt angle and direction; whether touches from a resting palm arrive; WebGL2 and float texture support; fold features present. Add a scribble area and a "Copy results" button.

*Done when:* the owner has opened it on the Duo, closed, open and half folded, and pasted the results back. Update the sizes in this brief from those results.

### Phase 1: the watercolor engine

- Build the engine from `docs/ENGINE.md`, with a plain test page at `/lab`: a sheet of paper, the paints, and sliders for the main settings.
- No app screens yet.

*Done when:* the seven behaviors in `docs/ENGINE.md` can each be seen on the Duo, and painting feels immediate. **Decide here whether it feels like watercolor before building anything else.**

### Phase 2: a complete small app

- Screens 01, 06, 07, 08 and 15.
- Paint closed or open, add paints up to nine, undo and redo, save a page, find it in the month, open it again and keep painting.
- On Home, leave out the camera preview and "Take the colors" until Phase 4. Do not show buttons that do nothing.
- "Finish" saves the page with a name. The tape screen comes in Phase 5.
- A picture to keep or send looks as if the page had been taped down and the tape taken off: the painting fills it, cut off in a clean straight line, with bare paper around it (owner's choice). The whole sheet stays as a second choice.
- Save automatically. Offer a backup file to export and import, because a browser can clear its storage.

*Done when:* the owner can use it for a week without losing a painting.

### Phase 3: the full painting desk

- Screens 09, 10, 11 and 12: page setup, mixing on the left page, the half-folded layout, and the wet map.
- The paint side swaps for left-handers.

### Phase 4: painting from a scene

- Screens 02, 03, 04 and 05: camera, color rings, changing a color, the two-minute thumbnail, picking one.
- Also let the owner choose an existing photo.
- Match colors by how close they look to the eye (a perceptual color space such as OKLab), not by RGB distance.
- "Done" on the thumbnail screen reads "Skip" until the first mark.
- If the thumbnail was skipped, the scene photo takes its place on screen 09.
- Photos stay on the phone.

### Phase 5: check, tape and replay

- Screens 13, 14 and 16. Replay plays back recorded strokes. "Paint on from here" makes a new page from that stage and leaves the original alone.

### Phase 6: keep and share

- Screens 17, 18 and 19: saved palettes, the postcard, and Pencil setup.
- "Send" opens the phone's share sheet. "Save to print" makes a print-quality file.

### Phase 7: iOS

- Decide between wrapping the web app and rebuilding natively, based on how the engine performs by then. A native version can read the hinge angle directly.

## Not in this project

Accounts, a server, analytics, ads, social features, AI-generated paintings, layers panels, or tools that are not watercolor.
