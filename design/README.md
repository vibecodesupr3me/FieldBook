# Screens

Nineteen screens. For each one there is a picture (`design/screens/`, twice real size) and its markup (`design/html/`). Open an HTML file in a browser to see it, and click through using its links.

The markup is a reference for layout, sizes, colors and wording. Rebuild it as proper components instead of copying it. Sample names, dates, times and paintings are placeholders.

| # | Screen | Size | Phase |
|---|---|---|---|
| 01 | [Home](screens/01-home.jpg) | Closed, 466 x 678 | 2 |
| 02 | [Take the colors](screens/02-take-the-colors.jpg) | Closed, 466 x 678 | 4 |
| 03 | [Change one color](screens/03-change-one-color.jpg) | Closed, 466 x 678 | 4 |
| 04 | [Two-minute thumbnail](screens/04-two-minute-thumbnail.jpg) | Closed, 466 x 678 | 4 |
| 05 | [Pick one](screens/05-pick-one.jpg) | Closed, 466 x 678 | 4 |
| 06 | [Just paint, closed](screens/06-just-paint-closed.jpg) | Closed, 466 x 678 | 2 |
| 07 | [Just paint, open](screens/07-just-paint-open.jpg) | Open, 890 x 626 | 2 |
| 08 | [Add a paint](screens/08-add-a-paint.jpg) | Open, 890 x 626 | 2 |
| 09 | [Set up the page](screens/09-set-up-the-page.jpg) | Open, 890 x 626 | 3 |
| 10 | [Paint](screens/10-paint.jpg) | Open, 890 x 626 | 3 |
| 11 | [On a table](screens/11-on-a-table.jpg) | Half folded, 626 x 890 | 3 |
| 12 | [Wet map](screens/12-wet-map.jpg) | Open, 890 x 626 | 3 |
| 13 | [Check](screens/13-check.jpg) | Open, 890 x 626 | 5 |
| 14 | [Peel the tape](screens/14-peel-the-tape.jpg) | Open, 890 x 626 | 5 |
| 15 | [The month](screens/15-the-month.jpg) | Open, 890 x 626 | 2 |
| 16 | [Replay](screens/16-replay.jpg) | Open, 890 x 626 | 5 |
| 17 | [Saved palettes](screens/17-saved-palettes.jpg) | Open, 890 x 626 | 6 |
| 18 | [Postcard](screens/18-postcard.jpg) | Open, 890 x 626 | 6 |
| 19 | [Pencil setup](screens/19-pencil-setup.jpg) | Open, 890 x 626 | 6 |

## Out in the field, phone closed

### 01 Home

Picture: `screens/01-home.jpg`. Markup: `html/01-home.html`.

Two ways in: take colors from the scene, or just paint. Your week sits on top.

Goes to: Pencil setup → 19; Open the month → 15; Open the camera → 02; Take the colors → 02; Just paint → 06; Use a saved palette → 17.

### 02 Take the colors

Picture: `screens/02-take-the-colors.jpg`. Markup: `html/02-take-the-colors.html`.

Five rings, five paints. Tap + for up to nine. Go for a thumbnail first, or straight to painting.

Behavior: Rings can be dragged. Each shows the color under it. The + adds a sixth ring, and so on up to nine.

Goes to: Color spot 5 → 03; Close camera → 01; Add a paint, up to nine → 08; Thumbnail first → 04; Paint now → 09.

### 03 Change one color

Picture: `screens/03-change-one-color.jpg`. Markup: `html/03-change-one-color.html`.

Tap a ring to swap its paint: the closest match, a softer one, or one to mix.

Goes to: Back to camera → 02; Use teal → 02.

### 04 Two-minute thumbnail

Picture: `screens/04-two-minute-thumbnail.jpg`. Markup: `html/04-two-minute-thumbnail.html`.

Optional. Done reads Skip until you make a mark, so you can leave it any time.

Behavior: The clock starts at 2:00 with the first mark. When it runs out, the thumbnail is kept and screen 05 opens. Done reads Skip until the first mark, and Skip goes to screen 09.

Goes to: Back → 02; Done → 05; Add a paint, up to nine → 08.

### 05 Pick one

Picture: `screens/05-pick-one.jpg`. Markup: `html/05-pick-one.html`.

Try a few layouts, pick one, then open the phone. It carries over.

Goes to: Back → 04; Open the phone and paint it → 09; Try another two minutes → 04.

## Or just paint

### 06 Just paint, closed

Picture: `screens/06-just-paint-closed.jpg`. Markup: `html/06-just-paint-closed.html`.

No camera, no timer, no setup. Starts with the last paints you used.

Behavior: "Open up" is the fallback for browsers that cannot tell the phone was opened. If the screen gets wider by itself, move to screen 07 without a tap.

Goes to: Back → 01; Open up → 07; Add a paint, up to nine → 08.

### 07 Just paint, open

Picture: `screens/07-just-paint-open.jpg`. Markup: `html/07-just-paint-open.html`.

Open the phone and the page fills the whole screen. The eye button hides every tool but the paper.

Behavior: The eye button hides every tool and becomes very faint itself. A tap on it brings them back.

Goes to: Back → 01; Add a paint, up to nine → 08; Wet map → 12; Finish → 14.

### 08 Add a paint

Picture: `screens/08-add-a-paint.jpg`. Markup: `html/08-add-a-paint.html`.

Opens from any + button. 

Behavior: Tapping a paint in the box adds it to the tray; tapping it again, or tapping it in the tray, takes it out. Paints sit in the tray in the order they were added. The count reads "6 of 9". At nine, the rest of the box fades and the message reads "Nine is the limit. Tap one of yours to swap it out." The tray never goes below one paint. Done and the back button return to whichever screen opened it.

Goes to: From the scene → 02; Done → the screen it came from.

## Open up and paint

### 09 Set up the page

Picture: `screens/09-set-up-the-page.jpg`. Markup: `html/09-set-up-the-page.html`.

Thumbnail, colors and notes on the left. Skipped the thumbnail? The scene photo sits there instead.

Behavior: The faint picture on the paper is a tracing guide. It is never part of the painting.

Goes to: Back → 05; Add a paint, up to nine → 08; Start painting → 10.

### 10 Paint

Picture: `screens/10-paint.jpg`. Markup: `html/10-paint.html`.

Mix on the left page, paint on the right. The swap button flips sides for left-handers. Nothing sits on the fold.

Goes to: Back to set up → 09; Half-fold layout → 11; Add a paint, up to nine → 08; Wet map → 12; Check → 13; Finish → 14.

### 11 On a table

Picture: `screens/11-on-a-table.jpg`. Markup: `html/11-on-a-table.html`.

Half fold the phone: paper stands up, paints lie flat. Shown with all nine, so the + is gone.

Behavior: Reached with the table button on screen 10, or by half folding the phone if the browser reports it. Shown with nine paints.

Goes to: Back → 10.

### 12 Wet map

Picture: `screens/12-wet-map.jpg`. Markup: `html/12-wet-map.html`.

Shows what your physics engine knows: where paint will run, soften or stay crisp. Wait it out, or dry it.

Behavior: The bands are drawn by the engine. The time shown is for the wettest area.

Goes to: Back and Keep painting → the screen it came from.

## Check, finish and save

### 13 Check

Picture: `screens/13-check.jpg`. Markup: `html/13-check.html`.

Scene and painting side by side. Light and dark mode shows if the shadows are strong enough.

Goes to: Back to painting → 10; Keep painting → 10.

### 14 Peel the tape

Picture: `screens/14-peel-the-tape.jpg`. Markup: `html/14-peel-the-tape.html`.

The reward at the end: drag the tape off for clean white edges, then name the page.

Behavior: Drag a strip to peel it. "Peel the rest" does it in one go. Hidden if Tape edges was off.

Goes to: Back → 10; Save the page → 15.

### 15 The month

Picture: `screens/15-the-month.jpg`. Markup: `html/15-the-month.html`.

Every page, by date. Tap one to open it.

Behavior: Days with no page stay empty. If a day has more than one page, show the newest and a small count.

Goes to: Palettes → 17; New page → 01; The page for the 19th → 16.

### 16 Replay

Picture: `screens/16-replay.jpg`. Markup: `html/16-replay.html`.

Watch the page paint itself, or go back to any stage and take it somewhere else.

Behavior: Stages are saved automatically at natural pauses. "Paint on from here" makes a new page.

Goes to: Back → 15; Reuse palette → 04; Paint on from here → 10; Make a postcard → 18.

## Keep and share

### 17 Saved palettes

Picture: `screens/17-saved-palettes.jpg`. Markup: `html/17-saved-palettes.html`.

Every page leaves its palette here, five to nine paints, ready to reuse.

Goes to: Pages → 15; Take new colors → 02; Any palette → starts a page with those paints.

### 18 Postcard

Picture: `screens/18-postcard.jpg`. Markup: `html/18-postcard.html`.

Front from your painting, back written with the Pencil. Send it or print it.

Goes to: Back → 16.

### 19 Pencil setup

Picture: `screens/19-pencil-setup.jpg`. Markup: `html/19-pencil-setup.html`.

First run only. Three strokes set how tilt and speed drive the brush, since there is no pressure.

Goes to: Back → 01; Feels right → 01.

## Assets

`assets/` holds the art used in the pictures.

- `swatch-*.webp`: the twelve paints. Fine to use in the app.
- `mix-*.webp`: example puddles. The real ones come from the engine.
- `scene-photo.jpg`: a drawn stand-in for the camera view.
- Everything else is example paintings, to show the target look. Do not ship them.
