// Tells two fingers that move the page from a hand that only rests on it. No browser code here.
import type { Pair, Point, View } from './view';

/** Units a finger has to go before the page follows. A resting hand shifts a little. */
const slack = 6;
/** When the Pencil lands this soon after, in milliseconds, it was the hand that holds it. */
const soon = 500;

export class TwoFingers {
  /** In the order in which they landed. */
  private readonly fingers = new Map<number, Point>();
  private pair: { ids: [number, number]; from: Pair; view: View; since: number | null } | null = null;

  constructor(private readonly pinch: (view: View, from: Pair, to: Pair) => View) {}

  get count(): number {
    return this.fingers.size;
  }

  /** True while the page follows the fingers. */
  get moving(): boolean {
    return this.pair?.since != null;
  }

  down(id: number, at: Point, view: View) {
    this.fingers.set(id, at);
    if (!this.pair) this.takeHold(view);
  }

  /** Where the page goes, or null when it stays. */
  move(id: number, at: Point, time: number): View | null {
    if (!this.fingers.has(id)) return null;
    this.fingers.set(id, at);
    const { pair } = this;
    if (!pair?.ids.includes(id)) return null;
    const now = this.places(pair.ids);
    if (pair.since === null) {
      const gone = now.map((to, i) => Math.hypot(to.x - pair.from[i]!.x, to.y - pair.from[i]!.y));
      if (Math.max(...gone) < slack) return null;
      // From here on, so the page does not jump.
      pair.from = now;
      pair.since = time;
    }
    return this.pinch(pair.view, pair.from, now);
  }

  up(id: number, view: View) {
    this.fingers.delete(id);
    if (!this.pair?.ids.includes(id)) return;
    this.pair = null;
    this.takeHold(view); // when more fingers are still there
  }

  /**
   * It was a hand. What lies on the paper now counts no more until it is lifted. Gives the
   * view to go back to when the page had only just begun to move.
   */
  wasHand(time: number): View | null {
    const { pair } = this;
    this.fingers.clear();
    this.pair = null;
    return pair && pair.since !== null && time - pair.since < soon ? pair.view : null;
  }

  private takeHold(view: View) {
    const [one, two] = this.fingers.keys();
    if (one === undefined || two === undefined) return;
    this.pair = { ids: [one, two], from: this.places([one, two]), view, since: null };
  }

  private places([one, two]: [number, number]): Pair {
    return [this.fingers.get(one)!, this.fingers.get(two)!];
  }
}
