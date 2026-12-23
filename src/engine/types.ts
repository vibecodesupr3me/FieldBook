// The part of the contract in docs/ENGINE.md that is built so far.

export type PaperKind = 'smooth' | 'cold' | 'rough';
export type Tool = 'brush' | 'water' | 'lift' | 'spatter';

export interface PenSample {
  /** Page units from the centre of the page, so a growing page moves nothing. */
  x: number;
  y: number;
  /** 0 upright, 1 leaning as far as it goes. */
  tilt: number;
  azimuth: number;
  /** Page units per second. */
  speed: number;
  /** Milliseconds since the stroke began. */
  time: number;
}

export interface BrushState {
  tool: Tool;
  /** Width in page units when the Pencil leans all the way over. */
  size: number;
  mix: { paintId: string; amount: number }[];
  water: number;
  load: number;
}

export interface WetSummary {
  anyWet: boolean;
  secondsUntilDry: number;
}

/** Settings the test page can change while painting. */
export interface Tuning {
  /** How dark the rim of a drying wash gets. 0 none, 1 strong. */
  edge: number;
  /** How strongly the paper shows in dry paint. 1 is normal for the paper. */
  grain: number;
  /** How strongly light and shadow show the bumps of the paper. 1 is normal, 0 is flat. */
  relief: number;
  /** How much a leaning Pencil widens the brush. 0 not at all, 1 fully. */
  tiltWidth: number;
  /** Speed, in page units per second, at which the brush starts to skip. */
  drySpeed: number;
}

/** What is on the wet layer, for tests. */
export interface Amounts {
  water: number;
  mostWater: number;
  /** Paint in the water and settled, before it joins the finished picture. */
  paint: number;
  /** False if any number is negative, endless or not a number. */
  valid: boolean;
}

/**
 * One change to the engine, for finding a crash.
 * - oldMeasuring: read the wetness back as large decimal numbers, as up to version 13
 * - noMeasuring: never ask the chip which parts are still wet
 * - noBrush: the water runs, but the brush is never drawn
 * - noWater: the brush is drawn, but the water never runs
 */
export type Trial = 'oldMeasuring' | 'noMeasuring' | 'noBrush' | 'noWater';

export interface EngineOptions {
  /** Only for the crash finder. */
  trial?: Trial;
  /**
   * Milliseconds after a new sheet in which the graphics chip is left alone.
   * Strokes made meanwhile are kept and laid down right after.
   */
  settle?: number;
  /** False when a test moves time forward itself, with `advance`. */
  auto?: boolean;
  /** Something the person must be told, in plain words. */
  onProblem?(message: string): void;
}

/**
 * One engine paints one sheet. For a new sheet, stop it and start another one on
 * a new canvas.
 */
export interface WatercolorEngine {
  start(
    canvas: HTMLCanvasElement,
    page: { width: number; height: number; paper: PaperKind },
  ): Promise<void>;
  /** The canvas changed size. Never touches the painting. */
  resize(width: number, height: number, pixelRatio: number): void;
  /** Which page point sits in the middle of the canvas, and how large. */
  setView(view: { x: number; y: number; zoom: number }): void;

  beginStroke(brush: BrushState, first: PenSample): void;
  addSamples(samples: PenSample[]): void;
  endStroke(): void;

  /** 1 dries a full wash in about a minute, 2 in half that. */
  setDryingSpeed(multiplier: number): void;
  setTuning(tuning: Partial<Tuning>): void;
  /** Everything wet dries where it is. */
  dryNow(): void;
  wetness(): WetSummary;
  /** Three bands over the picture: shiny, damp, nearly dry. */
  showWetMap(on: boolean): void;

  /**
   * Call when the app goes to the background: finishes the work in hand, then
   * leaves the graphics alone. The painting stays, and wet paint waits.
   */
  rest(): void;
  /** Call when the app is in front again. Reports a problem if the graphics were lost. */
  wake(): void;
  /** For the lab: the slowest, the latest and any unfinished work of the graphics chip. */
  workReport(): string[];
  /** Moves the paint on by this many steps at once, 60 to a second. Only for tests. */
  advance(steps: number): void;
  inspect(): Amounts;
  stop(): void;
}
