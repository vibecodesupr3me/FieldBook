// The way the painting came about: moments to go back to, and what was done between them.
// No graphics here, so it can be tested apart.
import type { Action, Replay } from './types';

const isSetting = ({ kind }: Replay) => kind === 'tuning' || kind === 'drying';

/**
 * What has to be done again to get where this list ends, without what was undone.
 * `whole` is false when it goes back to before the list. Then the start of the list is
 * the closest there is.
 */
export function pathOf(log: readonly Action[]): { path: Replay[]; whole: boolean } {
  let path: Replay[] = [];
  let end = log.length;
  for (;;) {
    const at = log.slice(0, end).findLastIndex(({ kind }) => kind === 'jump');
    if (at < 0) return { path: [...log.slice(0, end), ...path], whole: true };
    const jump = log[at] as Extract<Action, { kind: 'jump' }>;
    // The newest with this number: an older one may be from before a crash.
    const target = log
      .slice(0, at)
      .findLastIndex((action) => 'moment' in action && action.moment === jump.to);
    path = [
      // Not before the page has got as far as it was at that moment.
      { kind: 'skip', step: log[target]?.step ?? 0, to: jump.step },
      // Undo does not touch the settings.
      ...log.slice(Math.max(0, target), at).filter(isSetting).map((action) => ({ ...action, step: jump.step })),
      ...log.slice(at + 1, end),
      ...path,
    ];
    if (target < 0) return { path, whole: false };
    end = target;
  }
}

/** How many steps it takes to do this again, from step `from` on. */
export function stepsIn(path: readonly Replay[], from: number, until: number): number {
  let all = 0;
  let step = from;
  for (const one of path) {
    all += Math.max(0, one.step - step);
    step = one.kind === 'skip' ? one.to : Math.max(step, one.step);
  }
  return all + Math.max(0, until - step);
}

export interface Moment<Snapshot> {
  id: number;
  step: number;
  /** Steps it took to get here, without what was undone. */
  time: number;
  /** What was done since the moment before. */
  since: Replay[];
  /** Null when it was given up to make room. The way there can be painted again. */
  snapshot: Snapshot | null;
}

/** Undo reaches at least this far back, and forgets what is much further. */
const leastBack = 20;
const mostBack = 30;
/** How much more seldom somebody goes forward than back, for choosing what to keep at hand. */
const redoShare = 0.25;

export class Timeline<Snapshot> {
  /** The first one always has its snapshot. */
  private moments: Moment<Snapshot>[] = [];
  /** The page now came from this moment, by doing what is in `live`. */
  private from = -1;
  private live: Replay[] = [];
  /** Whether that has a stroke in it, so there is something to undo. */
  private painted = false;
  private time = 0;
  /** Moments that are needed right now. The first is where the page is going. */
  private pinned: Moment<Snapshot>[] = [];

  constructor(private readonly release: (snapshot: Snapshot) => void) {}

  count(): { back: number; forward: number; ready: number } {
    return {
      back: Math.max(0, this.from + (this.painted ? 1 : 0)),
      forward: this.painted ? 0 : this.moments.length - 1 - this.from,
      ready: this.moments.filter(({ snapshot }) => snapshot).length,
    };
  }

  record(done: Replay) {
    this.live.push(done);
  }

  stepped() {
    this.time += 1;
  }

  /** Something new is about to be painted, so there is nothing to redo any more. */
  cut() {
    if (this.painted || this.from < 0) return;
    const [here, ...later] = this.moments.splice(this.from);
    for (const moment of [here!, ...later]) this.drop(moment);
    this.live = [...here!.since, ...this.live];
    this.from -= 1;
    this.painted = true;
  }

  /** A stroke begins now. Call `cut` first. */
  mark(id: number, step: number, snapshot: Snapshot | null) {
    this.moments.push({ id, step, time: this.time, since: this.live, snapshot });
    this.live = [];
    this.from = this.moments.length - 1;
    this.painted = true;
    if (!this.moments[0]!.snapshot) this.forget();
    if (this.moments.length <= mostBack) return;
    const first = this.moments.findLastIndex(
      (moment, i) => moment.snapshot && this.moments.length - i >= leastBack,
    );
    if (first > 0) this.start(first);
  }

  /**
   * The moment just before the last stroke, or null. The page as it is now is kept, to come
   * back to; `take` makes its snapshot.
   */
  back(id: number, step: number, take: () => Snapshot | null): Moment<Snapshot> | null {
    const target = this.moments[this.painted ? this.from : this.from - 1];
    if (!target) return null;
    this.pin(target);
    if (this.painted || this.from === this.moments.length - 1) {
      if (!this.painted) {
        // At the end again after redo. What happened there since belongs to it.
        const end = this.moments.pop()!;
        this.drop(end);
        this.live = [...end.since, ...this.live];
      }
      const end: Moment<Snapshot> = { id, step, time: this.time, since: this.live, snapshot: null };
      this.moments.push(end);
      end.snapshot = take();
    }
    return target;
  }

  /** The moment that was left by the last undo, or null. */
  forward(): Moment<Snapshot> | null {
    const target = (!this.painted && this.moments[this.from + 1]) || null;
    if (target) this.pin(target);
    return target;
  }

  /** The nearest snapshot before this moment, and the moments that have to be painted again. */
  wayTo(target: Moment<Snapshot>): { snapshot: Snapshot; way: Moment<Snapshot>[] } {
    const end = this.moments.indexOf(target);
    const start = this.moments.findLastIndex(({ snapshot }, i) => i <= end && snapshot);
    return { snapshot: this.moments[start]!.snapshot!, way: this.moments.slice(start + 1, end + 1) };
  }

  /** The page is as it was at this moment. The steps go on counting from `step`. */
  arrive(target: Moment<Snapshot>, step: number) {
    this.from = this.moments.indexOf(target);
    this.live = [{ kind: 'skip', step: target.step, to: step }];
    this.painted = false;
    this.time = target.time;
    this.pinned = [];
  }

  /**
   * Gives up one snapshot: the one that is missed least, counting the steps to paint again
   * and how likely that is. With `all`, it gives up the oldest moments when it has to.
   */
  giveUp(all: boolean): boolean {
    const kept = this.moments.flatMap(({ snapshot }, i) => (snapshot ? [i] : []));
    const here = this.pinned[0] ? this.moments.indexOf(this.pinned[0]) : this.from;
    let best = -1;
    let least = Infinity;
    kept.forEach((i, k) => {
      if (k === 0 || this.pinned.includes(this.moments[i]!)) return;
      // Without this one, every moment up to the next one takes that many more steps to reach.
      const more = this.moments[i]!.time - this.moments[kept[k - 1]!]!.time + 1;
      let chance = 0;
      for (let m = i; m < (kept[k + 1] ?? this.moments.length); m += 1) {
        chance += (m > here ? redoShare : 1) / (1 + Math.abs(m - here));
      }
      if (more * chance >= least) return;
      least = more * chance;
      best = i;
    });
    if (best >= 0) {
      this.drop(this.moments[best]!);
      return true;
    }
    if (!all || kept.length === 0 || this.pinned.includes(this.moments[0]!)) return false;
    if (kept.length > 1) this.start(kept[1]!);
    else this.forget();
    return true;
  }

  private pin(target: Moment<Snapshot>) {
    const { snapshot } = this.wayTo(target);
    this.pinned = [target, ...this.moments.filter((moment) => moment.snapshot === snapshot)];
  }

  private drop(moment: Moment<Snapshot>) {
    if (moment.snapshot) this.release(moment.snapshot);
    moment.snapshot = null;
  }

  /** Forgets everything before this moment. */
  private start(first: number) {
    for (const moment of this.moments.splice(0, first)) this.drop(moment);
    this.from -= first;
  }

  private forget() {
    for (const moment of this.moments) this.drop(moment);
    this.moments = [];
    this.from = -1;
  }
}
