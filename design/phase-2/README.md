# Phase 2 pictures

**Approved by the owner**, before anything was built. They win over the pictures of the same screens in `design/screens/`.

They fit the real phone: 466 x 678 closed, 951 x 669 or 951 x 587 open, 669 x 869 upright. Buttons and text stay out of the clock strip on the right (84), above the bar at the bottom (34), off the fold, and are at least 44 x 44. The clock and the battery are only drawn in to show that nothing lies under them. The paintings are samples and never ship.

| Picture | What is new against `design/screens/` |
|---|---|
| `01-home-closed`, `01-home-open` | Pencil setup, the camera, "Take the colors" and saved palettes are gone. The last page takes the place of the camera view; a tap goes on painting it. "Just paint" starts a new page. A small line at the bottom has the lab and the version. Open is a new layout. |
| `06-closed-a-*` | As it was drawn, with the buttons moved. "Open up" is gone, because the phone tells the app when it opens. Redo and Finish take its place. No Lift, for lack of room. From six paints on the tray has two rows. **Not chosen.** |
| `06-closed-b-*` | The same places as on 07: paints on the left, Brush, Water and Lift at the bottom. All nine paints fit in one column, and only Finish moves when the phone opens. **Chosen.** |
| `07-open-*` | Buttons moved to the left of the strip. The mixing tray is gone. `07-open-wet-map` shows Wet map as an on/off button. |
| `07-upright-*` | New, because the owner often holds the open phone upright. The paints lie at the bottom, off the fold. |
| `08-paints-*` | "From the scene" is gone. Closed is a new layout: the nine places on top, the box below. |
| `15-month-*` | The second column moved off the fold. The Pages/Palettes switch and "Print the month" are gone. New: a way back to Home, arrows to other months, and the name under each page. A day with more than one page opens a card with all of them (`15-month-open-day`). Closed is a new layout, with the colors used most below the last page. |
| `15-month-upright` | Drawn after it was built in version 31, which the owner approved on the Duo. |
| `finish-*` | New: "Finish" asks for a name. The card is at the top, so the keyboard has room below it. |

Pictures that end in `-short` show the height of 587, which the phone sometimes gives after returning from another app.

## Throwing a page away

The owner asked for it after version 31 and chose A ("I like A"). Built in version 32.

- **A, in the month**, `away-a-*`: a bin beside New page. A tap on it, and then on every page that should go; the button at the end says how many. While choosing, several pages of one day each have a place of their own, so none goes unseen. Afterwards "Bring back" stays until the person leaves the month. Only then are the pages gone for good. The bin is hidden while the month has no pages.
- B, not chosen, `away-b-*`: a bin on the card of Finish, then a question. One page at a time, and nothing can be brought back.

On the open phone, "2 pages thrown away" takes two lines beside "Bring back", above New page in the left column. Held upright, the bar lies below the fold, in the middle. There is no picture of these two.

Not drawn yet: where the taped picture and the backup file go. Show those before step 6.

## What the owner decided

1. Wet map is a simple on/off button on 07 already ("I like the wet map it's cool"). The full screen 12, with the time and "Dry it now", stays in Phase 3.
2. Screen 06 is B.
3. All other pictures are fine as they are.

## Built differently from the pictures

- With nine paints, a swap sign takes the place of the +. Without it, the box could not be opened any more to swap one.
- 01 on the open phone held upright has no picture: the title, the week with "All pages" at its end, "Just paint" and the small line above the fold, the last painting below it.
- 01 shows all of the last painting, in the middle of its paper. The pictures fill the whole place with it, but on the open phone that cut real paintings off on both sides.
- 01 marks today, also when nothing was painted yet. A day with several pages opens the card from 15. Days without a page cannot be tapped.
- 08 on the open phone held upright has no picture: your paints above the fold, the box below it.
- 15 on the open phone held upright (`15-month-upright`): the first try (version 30) had the title, the colors and New page above the fold, and the owner found that too much. From version 31 it is laid out as on the closed phone: the title, the pages right below it, and the colors after the last page. New page is beside the title. The space between two rows always lies on the fold: the first row is placed for that, and scrolling comes to rest only in steps of one row.
- Finish on the open phone held upright has no picture: the same card, 420 wide, in the middle at the top, above the fold. The card with the pages of one day lies below the fold there.
- A month of another year shows its year, small, behind the name.

## Making them again

`mock.html` draws them and `render.mjs` saves them: `node design/phase-2/render.mjs`. It also checks the rules above and lists what breaks them. With `--guides` it draws the strip, the bar and the fold; give another folder first, so it does not replace the pictures here. `engine-wet-map.jpg` was painted by the real engine.
