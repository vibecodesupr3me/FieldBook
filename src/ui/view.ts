// Which part of the sheet the screen shows, and how large. No browser code here.
import type { Size } from '../platform';

export interface Point {
  x: number;
  y: number;
}

/** The page point in the middle of the screen, and the size of the painting there. */
export interface View extends Point {
  zoom: number;
}

/** Real size, with the middle of the sheet in the middle of the screen. */
export const home: View = { x: 0, y: 0, zoom: 1 };
/** Closer than this, the edges of strokes fall into steps. */
const largest = 3;

const between = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));

/** The nearest view with nothing but paper on the screen. A sheet that is too small for that stays in the middle. */
export function onPaper({ x, y, zoom }: View, screen: Size, sheet: Size): View {
  const smallest = Math.min(1, Math.max(screen.width / sheet.width, screen.height / sheet.height));
  const near = between(smallest, zoom, largest);
  const room = (shown: number, whole: number) => Math.max(0, (whole - shown / near) / 2);
  const right = room(screen.width, sheet.width);
  const down = room(screen.height, sheet.height);
  return { x: between(-right, x, right), y: between(-down, y, down), zoom: near };
}

/** The page point under a point of the screen, which is counted from its middle. */
export const pagePoint = (view: View, { x, y }: Point): Point => ({
  x: view.x + x / view.zoom,
  y: view.y + y / view.zoom,
});

export type Pair = readonly [Point, Point];

/** The view after two fingers went from one place to another: the paper stays under them. */
export function pinched(view: View, from: Pair, to: Pair, screen: Size, sheet: Size): View {
  const middle = ([a, b]: Pair) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const apart = ([a, b]: Pair) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const wanted = { ...view, zoom: (view.zoom * apart(to)) / apart(from) };
  const { zoom } = onPaper(wanted, screen, sheet);
  const held = pagePoint(view, middle(from));
  const now = middle(to);
  return onPaper({ x: held.x - now.x / zoom, y: held.y - now.y / zoom, zoom }, screen, sheet);
}
