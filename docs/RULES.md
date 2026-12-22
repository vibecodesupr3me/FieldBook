# Project rules

The working rules for this project. In the first session, propose a short `CLAUDE.md` based on this file and create it once the owner approves the plan. `CLAUDE.md` should also hold the current phase and a "Status" section, both updated at the end of every phase.

## Where things are

- `docs/BRIEF.md`: what the app does, the build phases, and the decisions already made.
- `docs/ENGINE.md`: the watercolor engine, a separate piece with its own contract.
- `design/README.md`: an index of the 19 designed screens. For any screen you build, open its picture in `design/screens/` and its markup in `design/html/` before writing code.

## About the owner

New to coding and to Claude Code. Explain decisions in plain language. When they need to do something, say exactly what to click or type. They test on a real iPhone Duo with a real Pencil, so give them a short list of things to try after each piece of work.

## Rules

- `src/engine/` never imports from `src/ui/`. The interface talks to the engine only through the contract in `docs/ENGINE.md`.
- Anything that touches the device (storage, camera, fold state, haptics, sharing) sits behind an interface in `src/platform/`, so an iOS version can replace it.
- The Pencil has no pressure. Never read `pressure`. Use tilt and speed.
- Nothing tappable or readable sits on the fold line. Touch targets are at least 44 x 44.
- Opening, closing or rotating the phone never loses a painting, a wet wash, the selected paint or the undo history.
- Bundle fonts and assets. The app works offline.
- The paint swatches in `design/assets/` may be used in the app. The paintings there are examples of the look, so never ship them as fake user paintings.
- Never commit passwords, keys or tokens. The repository may be public.
- Stop at the end of each phase and wait for the owner to test. Do not start the next phase on your own.
