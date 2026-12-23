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

/** Worked out from the brush marks, so the time is about right, not exact. */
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
  /** How clearly wet bare paper shows. 1 is normal, 0 hides it. */
  wetShows: number;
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
  /** Wet cells where the engine no longer looks. Must always be 0. */
  stray: number;
  /** False if any number is negative, endless or not a number. */
  valid: boolean;
}

/** One small square of the painting, as the graphics chip holds it. */
export interface Piece {
  /** `wet` is water, paint that can still move and what lies under it. `dry` is the finished picture. */
  layer: 'wet' | 'dry';
  /** Counted from the corner of the page, row by row. */
  index: number;
  /** The step at which it looked like this. */
  step: number;
  /** One for each texture: seven when wet, one when dry. Null where it holds nothing. */
  parts: (Uint16Array | Float32Array | null)[];
}

/**
 * Gets a copy of the painting, a piece at a time, again and again while it changes.
 * Each copy has the whole wet layer, and only what changed in the finished picture.
 */
export interface CopyReceiver {
  /** A copy starts, of the page as it is at this step. These pieces will follow. */
  begin(step: number, pieces: readonly Pick<Piece, 'layer' | 'index'>[]): void;
  /** Resolves when the piece is stored. The engine reads no further ahead than a few pieces. */
  keep(piece: Piece): Promise<void>;
  /** All pieces were handed over. */
  end(): void;
}

export interface EngineOptions {
  /** Where copies of the painting go. Without it nothing is read back. */
  copyTo?: CopyReceiver;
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
  /**
   * Call when the app is in front again. Reports a problem if the graphics were lost.
   * Goes on after half a second; strokes made in the meantime are painted then.
   */
  wake(): void;
  /** For the lab: the slowest, the latest and any unfinished work of the graphics chip. */
  workReport(): string[];
  /** Moves the paint on by this many steps at once, 60 to a second. Only for tests. */
  advance(steps: number): void;
  inspect(): Amounts;
  stop(): void;
}
