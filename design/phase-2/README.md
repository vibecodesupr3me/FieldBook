# Phase 2 pictures

Proposals for the owner, made before anything is built. **Not approved yet.** Once the owner approves one, it wins over the picture of the same screen in `design/screens/`.

They fit the real phone: 466 x 678 closed, 951 x 669 or 951 x 587 open, 669 x 869 upright. Buttons and text stay out of the clock strip on the right (84), above the bar at the bottom (34), off the fold, and are at least 44 x 44. The clock and the battery are only drawn in to show that nothing lies under them. The paintings are samples and never ship.

| Picture | What is new against `design/screens/` |
|---|---|
| `01-home-closed`, `01-home-open` | Pencil setup, the camera, "Take the colors" and saved palettes are gone. The last page takes the place of the camera view; a tap goes on painting it. "Just paint" starts a new page. A small line at the bottom has the lab and the version. Open is a new layout. |
| `06-closed-a-*` | As it was drawn, with the buttons moved. "Open up" is gone, because the phone tells the app when it opens. Redo and Finish take its place. No Lift, for lack of room. From six paints on the tray has two rows. |
| `06-closed-b-*` | The same places as on 07: paints on the left, Brush, Water and Lift at the bottom. All nine paints fit in one column, and only Finish moves when the phone opens. **Suggested.** |
| `07-open-*` | Buttons moved to the left of the strip. The mixing tray is gone. `07-open-wet-map` shows Wet map as an on/off button. |
| `07-upright-*` | New, because the owner often holds the open phone upright. The paints lie at the bottom, off the fold. |
| `08-paints-*` | "From the scene" is gone. Closed is a new layout: the nine places on top, the box below. |
| `15-month-*` | The second column moved off the fold. The Pages/Palettes switch and "Print the month" are gone. New: a way back to Home, arrows to other months, and the name under each page. A day with more than one page opens a card with all of them (`15-month-open-day`). Closed is a new layout, with the colors used most below the last page. |
| `finish-*` | New: "Finish" asks for a name. The card is at the top, so the keyboard has room below it. |

Pictures that end in `-short` show the height of 587, which the phone sometimes gives after returning from another app.

Not drawn yet: where the taped picture and the backup file go. Show those before step 6.

## Questions for the owner

1. Should Wet map already be a simple on/off button on 07? The engine can do it. Suggested: yes. The full screen 12, with the time and "Dry it now", stays in Phase 3.
2. Screen 06: A or B? Suggested: B.
3. Are the other pictures fine as they are?

## Making them again

`mock.html` draws them and `render.mjs` saves them: `node design/phase-2/render.mjs`. It also checks the rules above and lists what breaks them. With `--guides` it draws the strip, the bar and the fold; give another folder first, so it does not replace the pictures here. `engine-wet-map.jpg` was painted by the real engine.
