// Works out which parts of the page can still be wet, from the brush marks alone.
// Asking the graphics chip for this lost the graphics on the Duo. No graphics code here.
//
// `left` is never too short: a tile it calls dry is dry. It may be too long, which
// only costs a little work. `guess` is the likely time, for telling the person.

/** Seconds, at normal drying speed. Together about a minute for a full wash. */
export const secondsPerWater = 40;
export const secondsDamp = 14;

/** The engine never lets more water than this stand on a cell. */
const mostWater = 4;
/** Seconds for what the sums below leave out: bumps in the paper and rounding. */
const spare = 6;
/** Steps in which the last trace of a wash fades from the grid after it has dried. */
const afterwards = 180;
/** Deeper water than this can run onto dry paper, a few cells in half a minute. */
const runsOut = 1.4;
const runsOutAfter = 1800;
/** Steps between looks at where water may have gone. It moves less than a tile in this time. */
const spreadEvery = 30;
/** Steps between turns of adding dry paint to the finished picture. */
const finishEvery = 60;
// For the likely time, measured by painting lines, washes and layers.
/** Cells over which the faster drying of the rim is felt. */
const rimWidth = 6;
/** Water added to a wet page mostly runs outwards. */
const staysPut = 0.5;

export interface TilesState {
  soak: number;
  steps: number;
  finishNow: boolean;
  lists: Record<'left' | 'guess' | 'base' | 'laid' | 'guessBase' | 'age', Float64Array> &
    Record<'after' | 'deep', Uint16Array> & {
      /** Missing in paintings from version 22. */
      due?: Uint8Array;
    };
}

const waterIn = (seconds: number) =>
  Math.max(0, (seconds - spare - secondsDamp) / secondsPerWater);

export class WetTiles {
  private readonly left: Float64Array;
  private readonly guess: Float64Array;
  /** Water that may have been there when this stroke began, and the most it has laid since. */
  private readonly base: Float64Array;
  private readonly laid: Float64Array;
  private readonly guessBase: Float64Array;
  /** Steps of work still needed after drying, and steps with deep water. */
  private readonly after: Uint16Array;
  private readonly deep: Uint16Array;
  /** Seconds since paint came here that is not in the finished picture. -1 for none. */
  private readonly age: Float64Array;
  /** 1 where dry paint is on its way to the finished picture. */
  private readonly due: Uint8Array;
  private soak = 1;
  private steps = 0;
  private finishNow = false;

  constructor(
    private readonly across: number,
    private readonly down: number,
  ) {
    const count = across * down;
    this.left = new Float64Array(count);
    this.guess = new Float64Array(count);
    this.base = new Float64Array(count);
    this.laid = new Float64Array(count);
    this.guessBase = new Float64Array(count);
    this.after = new Uint16Array(count);
    this.deep = new Uint16Array(count);
    this.age = new Float64Array(count).fill(-1);
    this.due = new Uint8Array(count);
  }

  /** Everything needed to go on from here later. */
  state(): TilesState {
    const { soak, steps, finishNow, left, guess, base, laid, guessBase, age, after, deep, due } = this;
    const lists = { left, guess, base, laid, guessBase, age, after, deep, due };
    return { soak, steps, finishNow, lists: structuredClone(lists) };
  }

  /** Goes on from an earlier state. `place` tells where its tiles are on this page. */
  restore({ soak, steps, finishNow, lists }: TilesState, place = (index: number) => index) {
    Object.assign(this, { soak, steps, finishNow });
    const due = lists.due ?? new Uint8Array(lists.left.length).fill(1);
    for (const [name, list] of Object.entries({ ...lists, due })) {
      const mine = this[name as keyof typeof lists];
      list.forEach((value, i) => (mine[place(i)] = value));
    }
  }

  /** `soak` is how much of the brush's water a wet page still takes. */
  beginStroke(soak: number) {
    this.soak = soak;
    this.laid.fill(0);
    this.left.forEach((seconds, i) => {
      let most = seconds;
      this.around(i, (n) => (most = Math.max(most, this.left[n]!)));
      this.base[i] = waterIn(most);
      this.guessBase[i] = Math.max(0, (this.guess[i]! - secondsDamp) / secondsPerWater);
    });
  }

  /** The brush reached this tile. `edge` is how much faster the rim dries. */
  touch(index: number, water: number, radius: number, edge: number) {
    this.reach(index);
    // Going over the same spot in one stroke wets it once, not twice.
    this.laid[index] = Math.max(this.laid[index]!, water);
    const laid = this.laid[index]!;
    const share = (base: number) => 1 + (this.soak - 1) * Math.min(base, 1);
    const base = this.base[index]!;
    const most = Math.min(mostWater, base + laid * share(base));
    this.left[index] = Math.max(this.left[index]!, most * secondsPerWater + secondsDamp + spare);
    const rim = Math.exp(-radius / rimWidth);
    const wet = this.guessBase[index]!;
    const likely = Math.max(laid, Math.min(mostWater, wet + laid * share(wet) * (wet > 0 ? staysPut : 1)));
    const seconds = (likely * secondsPerWater) / (1 + edge * rim * rim) + secondsDamp;
    this.guess[index] = Math.max(this.guess[index]!, seconds);
  }

  /** Lifting changes paint here, but brings no water. */
  touchDry(index: number) {
    this.reach(index);
  }

  /** One step has passed, in which the paint dried for this many seconds. */
  pass(seconds: number) {
    this.steps += 1;
    for (let i = 0; i < this.left.length; i += 1) {
      if (this.left[i]! > 0) {
        this.left[i] = Math.max(0, this.left[i]! - seconds);
        if (this.left[i] === 0) this.after[i] = afterwards;
      } else if (this.after[i]! > 0) this.after[i]! -= 1;
      this.guess[i] = Math.max(0, this.guess[i]! - seconds);
      if (this.age[i]! >= 0) this.age[i]! += seconds;
      this.deep[i] = waterIn(this.left[i]!) >= runsOut ? this.deep[i]! + 1 : 0;
    }
    if (this.steps % spreadEvery === 0) this.spread();
  }

  /** Everything was dried in the last step. */
  dryAll() {
    for (let i = 0; i < this.left.length; i += 1) {
      if (this.left[i]! > 0) this.after[i] = afterwards;
    }
    this.left.fill(0);
    this.guess.fill(0);
    this.deep.fill(0);
    this.finishNow = true;
  }

  /** Whether the water has to be worked out here. Its neighbors need it too. */
  active(index: number): boolean {
    return this.left[index]! > 0 || this.after[index]! > 0;
  }

  anyActive(): boolean {
    return this.left.some((seconds) => seconds > 0) || this.after.some((steps) => steps > 0);
  }

  /** About how long until everything is dry, at normal drying speed. */
  seconds(): number {
    return this.guess.reduce((most, seconds) => Math.max(most, seconds), 0);
  }

  /**
   * Tiles where paint may have dried since the last time. Nothing dries before it
   * has been damp for a while, so newer paint is left out.
   */
  toFinish(): number[] {
    if (!this.finishNow && this.steps % finishEvery !== 0) return [];
    this.finishNow = false;
    const tiles = new Set<number>();
    for (let i = 0; i < this.age.length; i += 1) {
      const dry = this.left[i] === 0;
      if (this.age[i]! < 0 || (!dry && this.age[i]! < secondsDamp)) continue;
      tiles.add(i);
      this.around(i, (n) => tiles.add(n)); // a little may have run over
      if (dry) this.age[i] = -1;
    }
    for (const i of tiles) this.due[i] = 1;
    return [...tiles];
  }

  /** Whether there can be paint here that is not in the finished picture. */
  loose(index: number): boolean {
    let is = this.due[index] === 1 || this.age[index]! >= 0;
    this.around(index, (n) => (is ||= this.age[n]! >= 0));
    return is;
  }

  /** What was dry here is in the finished picture now. */
  joined(index: number) {
    this.due[index] = 0;
  }

  private reach(index: number) {
    this.after[index] = afterwards;
    if (this.age[index]! < 0) this.age[index] = 0;
  }

  /** Water runs freely over damp paper, but onto dry paper only when it is deep. */
  private spread() {
    const before = this.left.slice();
    before.forEach((seconds, i) => {
      if (seconds === 0) return;
      const over = this.deep[i]! >= runsOutAfter;
      if (over) this.deep[i] = 0;
      this.around(i, (n) => {
        if (before[n]! >= seconds || (before[n] === 0 && !over)) return;
        this.left[n] = Math.max(this.left[n]!, seconds);
        this.reach(n);
      });
    });
  }

  private around(index: number, visit: (neighbor: number) => void) {
    const x = index % this.across;
    const y = Math.floor(index / this.across);
    for (let ny = Math.max(0, y - 1); ny <= Math.min(this.down - 1, y + 1); ny += 1) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(this.across - 1, x + 1); nx += 1) {
        if (nx !== x || ny !== y) visit(ny * this.across + nx);
      }
    }
  }
}
