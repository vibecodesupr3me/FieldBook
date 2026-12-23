import { describe, expect, it } from 'vitest';
import { TwoFingers } from '../src/ui/twoFingers';
import { home, onPaper, pagePoint, pinched, type Pair, type View } from '../src/ui/view';
import { page as sheet } from '../src/ui/lab/drawingSize';

const closed = { width: 466, height: 678 };
const open = { width: 951, height: 669 };
const upright = { width: 669, height: 869 };

/** How far the paper reaches beyond the screen, on the side where that is least. */
const spare = ({ x, y, zoom }: View, screen: typeof closed) =>
  Math.min(
    sheet.width / 2 - Math.abs(x) - screen.width / zoom / 2,
    sheet.height / 2 - Math.abs(y) - screen.height / zoom / 2,
  );

describe('what the screen shows', () => {
  it('fills every position of the phone with paper, at real size, without moving the painting', () => {
    for (const screen of [closed, open, upright, { width: 951, height: 587 }]) {
      expect(onPaper(home, screen, sheet)).toEqual(home);
      expect(spare(home, screen)).toBeGreaterThanOrEqual(0);
    }
  });

  it('never shows anything but paper, however far someone zooms or moves', () => {
    for (const screen of [closed, open, upright]) {
      for (const zoom of [0.01, 0.8, 1, 2.5, 99]) {
        for (const [x, y] of [[0, 0], [9999, -9999], [-300, 200]] as const) {
          const view = onPaper({ x, y, zoom }, screen, sheet);
          expect(spare(view, screen)).toBeGreaterThan(-1e-9);
          expect(view.zoom).toBeLessThanOrEqual(3);
        }
      }
    }
  });

  it('comes back to the middle when the phone opens, and keeps the zoom', () => {
    const side = onPaper({ x: 400, y: 0, zoom: 1 }, closed, sheet);
    expect(side.x).toBe(242.5);
    expect(onPaper(side, open, sheet).x).toBeCloseTo(0);
    expect(onPaper({ x: 100, y: 50, zoom: 2 }, open, sheet)).toEqual({ x: 100, y: 50, zoom: 2 });
  });

  it('leaves a sheet in the middle of a screen that is larger than it', () => {
    expect(onPaper({ x: 50, y: 50, zoom: 0.5 }, { width: 2000, height: 1200 }, sheet)).toEqual(home);
  });

  it('keeps the paper under two fingers, also at the largest zoom', () => {
    const start: View = { x: 30, y: -20, zoom: 1.2 };
    const from: Pair = [{ x: -50, y: 10 }, { x: 60, y: 40 }];
    const to: Pair = [{ x: -90, y: -20 }, { x: 110, y: 30 }];
    const view = pinched(start, from, to, closed, sheet);
    const middle = ([a, b]: Pair) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    const [before, after] = [pagePoint(start, middle(from)), pagePoint(view, middle(to))];
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
    expect(view.zoom / start.zoom).toBeCloseTo(Math.hypot(200, 50) / Math.hypot(110, 30));
    const far = pinched(start, from, [{ x: -9000, y: 0 }, { x: 9000, y: 0 }], closed, sheet);
    expect(far.zoom).toBe(3);
    expect(pagePoint(far, { x: 0, y: 0 }).x).toBeCloseTo(before.x);
  });
});

describe('two fingers', () => {
  const make = () => new TwoFingers((view, from, to) => ({ ...view, x: view.x + from[0].x - to[0].x }));
  const at = (x: number) => ({ x, y: 0 });

  it('move the page once they have really moved, without a jump', () => {
    const fingers = make();
    fingers.down(1, at(0), home);
    expect(fingers.move(1, at(50), 10)).toBeNull(); // one finger alone
    fingers.down(2, at(100), home);
    expect(fingers.move(1, at(54), 20)).toBeNull();
    expect(fingers.moving).toBe(false);
    expect(fingers.move(1, at(60), 30)).toEqual(home);
    expect(fingers.moving).toBe(true);
    expect(fingers.move(1, at(70), 40)).toEqual({ ...home, x: -10 });
    fingers.up(2, home);
    expect(fingers.moving).toBe(false);
    expect(fingers.move(1, at(200), 50)).toBeNull();
  });

  it('go on with the two that are left when a third is lifted', () => {
    const fingers = make();
    [1, 2, 3].forEach((id) => fingers.down(id, at(id * 100), home));
    fingers.move(1, at(120), 10);
    fingers.up(1, { ...home, x: 7 });
    expect(fingers.move(2, at(210), 20)).toEqual({ ...home, x: 7 });
    expect(fingers.move(2, at(211), 30)).toEqual({ ...home, x: 6 });
  });

  it('turn out to be a hand when the Pencil lands: the page goes back, and they count no more', () => {
    const fingers = make();
    fingers.down(1, at(0), home);
    fingers.down(2, at(100), home);
    fingers.move(1, at(20), 1000);
    fingers.move(1, at(40), 1100);
    expect(fingers.wasHand(1200)).toEqual(home);
    expect(fingers.move(1, at(90), 1300)).toBeNull();
    fingers.up(1, home);
    // After moving the page for a while, it stays where it was moved to.
    fingers.down(3, at(0), home);
    fingers.down(4, at(100), home);
    fingers.move(3, at(20), 2000);
    expect(fingers.wasHand(4000)).toBeNull();
    // A hand that lies still never moved anything.
    fingers.down(5, at(0), home);
    fingers.down(6, at(100), home);
    expect(fingers.wasHand(5000)).toBeNull();
  });
});
