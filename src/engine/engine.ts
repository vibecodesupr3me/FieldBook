import { Copier } from './copier';
import { Recorder } from './recorder';
import { BrushStroke, type Segment } from './brush';
import { GraphicsProblem, makeProgram, makeTarget, makeTexture, type Rect } from './gl';
import { paints } from './paints';
import { absorbAndScatter, toLinear } from './pigment';
import * as shaders from './shaders';
import { square, takePicture, type Square } from './picture';
import { areaOf, piecesIn, pieceSize, placedOn, scaled, type Size } from './pieces';
import { storable } from './recording';
import { Snapshots, type Snapshot } from './snapshots';
import { stepsIn, Timeline } from './timeline';
import { secondsDamp, secondsPerWater, WetTiles } from './wetTiles';
import type {
  BrushState,
  Amounts,
  Deed,
  EngineOptions,
  EngineState,
  History,
  PaperKind,
  PenSample,
  Picture,
  Piece,
  Replay,
  SavedPainting,
  Tuning,
  WatercolorEngine,
  WetSummary,
} from './types';

const stepsPerSecond = 60;
const cell = 1; // page units per cell of the water grid
const tile = 32; // cells; wet areas are tracked in squares of this size
const block = 128; // cells; dry paint is made permanent one block at a time
const paperPeriod = 512; // units before the paper texture repeats
const paperPixels = 1024;
/** Where the middle of every page lies in the paper's pattern: as on the first sheets, 951 x 678. */
const middleOfPattern = { x: 475.5, y: 339 };
const finishedDetail = 3; // pixels per unit of the finished picture; the Duo shows about 2.8
const slots = 12;
const rimEdge = 50; // how much faster the rim dries when the edge is at its strongest

/** Steps in a frame, never more: the Duo lost its graphics over longer work. */
const mostSteps = 2;
/** Stored pieces put back in a frame. */
const piecesAtOnce = 4;
/**
 * Room for undo, in pieces of the finished picture: 189 MB. A moment of a page that is wet all
 * over takes up to 175 of them, and the finished picture under it up to 225 more.
 */
const mostPlaces = 640;
/** Pixels along a side. Safari refuses pictures that are much larger. */
const largestPicture = 4096;
/** Milliseconds to leave the graphics chip alone when the app is back in front. */
const calmAfterReturn = 500;

const paperWeights: Record<PaperKind, [number, number, number, number]> = {
  smooth: [0.3, 0.5, 0.6, 1],
  cold: [0.7, 1, 0.8, 1.5],
  rough: [1.5, 1.1, 0.7, 2],
};
const grainStrengths: Record<PaperKind, number> = { smooth: 0.3, cold: 0.8, rough: 1 };
const paperTone = [252, 251, 248];
const paperColor = paperTone.map(toLinear);
const paperOnScreen = paperTone.map((value) => value / 255);
const deskColor = [241 / 255, 243 / 255, 244 / 255] as const;

const refusedMessage = 'The phone would not lend its graphics memory just now.';
const lostMessage = 'The phone took back its graphics memory.';
const noPictureMessage = 'The picture could not be made. Your painting is safe.';

interface Set {
  textures: WebGLTexture[]; // W, P0-2, D0-2
  passes: WebGLFramebuffer[];
  settled: WebGLFramebuffer;
  water: WebGLFramebuffer;
}

type Graphics = ReturnType<typeof setUp>;

/** Where the painting is drawn before its edges are smoothed. */
interface Sketch {
  texture: WebGLTexture;
  target: WebGLFramebuffer;
}

/** Everything that lives on the graphics chip for one page. */
function setUp(gl: WebGL2RenderingContext, columns: number, rows: number) {
  const half = gl.RGBA16F;
  const vertex = shaders.rectVertex;
  // Seven textures change in each step. Few chips can fill only four at once.
  const splits: [number, number][] =
    (gl.getParameter(gl.MAX_DRAW_BUFFERS) as number) >= 7 ? [[0, 7]] : [[0, 4], [4, 7]];
  const makeSet = (): Set => {
    const textures = Array.from({ length: 7 }, () =>
      makeTexture(gl, half, columns, rows, { filter: gl.LINEAR }),
    );
    return {
      textures,
      passes: splits.map(([first, end]) => makeTarget(gl, textures.slice(first, end))),
      settled: makeTarget(gl, textures.slice(4)),
      water: makeTarget(gl, textures.slice(0, 1)),
    };
  };
  const makePicture = (format: number, width: number, height: number, filter: number) => {
    const texture = makeTexture(gl, format, width, height, { filter });
    return { texture, target: makeTarget(gl, [texture]) };
  };
  const blockPixels = Math.ceil((block + 8) * cell * finishedDetail);
  return {
    sets: [makeSet(), makeSet()] as [Set, Set],
    before: makePicture(gl.RG16F, columns, rows, gl.LINEAR),
    now: makePicture(gl.RG16F, columns, rows, gl.LINEAR),
    finished: makePicture(
      half,
      Math.round(columns * cell * finishedDetail),
      Math.round(rows * cell * finishedDetail),
      gl.LINEAR,
    ),
    scratch: makePicture(half, blockPixels, blockPixels, gl.NEAREST),
    ways: makePicture(gl.RG8, paperPeriod / cell, paperPeriod / cell, gl.NEAREST),
    programs: {
      paper: makeProgram(gl, vertex, shaders.paperFragment),
      ways: makeProgram(gl, vertex, shaders.waysFragment),
      blank: makeProgram(gl, vertex, shaders.blankFragment),
      brush: makeProgram(gl, shaders.brushVertex, shaders.brushFragment),
      steps: splits.map(([first, end]) =>
        makeProgram(gl, vertex, shaders.stepFragment(first, end)),
      ),
      finish: makeProgram(gl, vertex, shaders.finishFragment),
      liftOff: makeProgram(gl, vertex, shaders.liftOffFragment),
      fade: makeProgram(gl, vertex, shaders.fadeFragment),
      view: makeProgram(gl, vertex, shaders.viewFragment),
      smooth: makeProgram(gl, vertex, shaders.smoothFragment),
    },
  };
}

const paintValues = (() => {
  const each = Array.from({ length: slots }, (_, i) => paints[i]);
  const optics = each.map((paint) =>
    paint ? absorbAndScatter(paint) : { k: [0, 0, 0], s: [0, 0, 0] },
  );
  return {
    absorb: new Float32Array(optics.flatMap(({ k }) => k)),
    scatter: new Float32Array(optics.flatMap(({ s }) => s)),
    grains: new Float32Array(each.map((paint) => paint?.grain ?? 0)),
    stains: new Float32Array(each.map((paint) => paint?.stain ?? 0)),
  };
})();

const overlap = (a: Rect, width: number, height: number): Rect | null => {
  const x = Math.max(0, Math.floor(a.x));
  const y = Math.max(0, Math.floor(a.y));
  const right = Math.min(width, Math.ceil(a.x + a.width));
  const bottom = Math.min(height, Math.ceil(a.y + a.height));
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : null;
};

export function createEngine({
  auto = true,
  onProblem,
  copyTo,
  undoRoom = mostPlaces,
}: EngineOptions = {}): WatercolorEngine {
  let gl!: WebGL2RenderingContext;
  let g!: Graphics;
  let canvas!: HTMLCanvasElement;
  let page = { width: 0, height: 0, paper: 'cold' as PaperKind };
  let columns = 0;
  let rows = 0;
  let origin = { x: 0, y: 0 }; // where the paper's pattern starts, in whole cells
  let across = 0; // tiles
  let down = 0;
  let current = 0; // which of the two sets holds the latest state
  let rectBuffer: WebGLBuffer;
  let brushBuffer: WebGLBuffer;
  let paperTexture: WebGLTexture | null = null;
  let sketch!: Sketch; // as large as the canvas
  let rectShape: WebGLVertexArrayObject;
  let brushShape: WebGLVertexArrayObject;

  const tuning: Tuning = { edge: 0.5, grain: 0.34, relief: 0.5, wetShows: 1, tiltWidth: 1, drySpeed: 1100 };
  let dryingSpeed = 1;
  let view = { x: 0, y: 0, zoom: 1 };
  let pixelRatio = 1;

  let steps = 0; // only ever goes up, also after undo
  let ran = 0; // steps of work, also those painted again
  let tiles = new WetTiles(0, 0);
  let toFinish: number[] = []; // blocks with dry paint waiting
  let stroke: BrushStroke | null = null;
  let mixture = new Float32Array(slots);
  let copier: Copier | null = null;
  let snapshots!: Snapshots;
  const timeline = new Timeline<Snapshot>((snapshot) => snapshots.release(snapshot));
  let moments = 0; // the highest number given to one
  const paintUsed = [false, false, false]; // which of the three paint textures hold wet paint
  let soak = 1;
  let lifting = false;
  let clearWater = false;
  let dryAtOnce = false;
  let wetMap = false;
  let seed = 0;
  let waiting: Segment[] = [];
  let strokeArea: Rect | null = null;
  let redrawAll = true;
  let frame = 0;
  let lastFrame = 0;
  let owed = 0; // seconds of paint time not simulated yet
  let running = false;
  let resting = false; // the app is in the background, or only just back
  let returning = false; // drawing the page once before any other work
  let returnTimer: ReturnType<typeof setTimeout> | undefined;
  let held: (() => void)[] = []; // what was asked for while resting or loading
  /** Work that takes many frames, while paint and strokes wait: painting again, or a picture. */
  let loading: Generator<void, number> | null = null;
  let plain = false; // shows plain paper until the painting is back
  let watcher: ((done: number) => void) | null = null; // looks on while it is painted again
  let working = false; // painting again for undo
  let noPictures: (() => void)[] = []; // tells who asked for one that it will not come
  let whenLoaded: { resolve(steps: number): void; reject(error: unknown): void } | null = null;

  const recorder = new Recorder<WebGLSync>(
    (done) => gl.getSyncParameter(done, gl.SYNC_STATUS) === gl.SIGNALED,
    (done) => gl.deleteSync(done),
  );
  /** Hands this part over now. Short pieces, because a phone stops work that takes too long. */
  function handOver(what: string) {
    recorder.note(what);
    if (auto) gl.flush();
  }

  // --- Drawing helpers ---

  function drawRects(rects: Rect[]) {
    if (rects.length === 0) return;
    gl.bindVertexArray(rectShape);
    gl.bindBuffer(gl.ARRAY_BUFFER, rectBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array(rects.flatMap((r) => [r.x, r.y, r.width, r.height])),
      gl.STREAM_DRAW,
    );
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, rects.length);
  }

  function into(target: WebGLFramebuffer | null, width: number, height: number) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, width, height);
  }

  type Program = Graphics['programs']['view'];

  function textures(program: Program, list: Record<string, WebGLTexture>) {
    Object.entries(list).forEach(([name, texture], unit) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(program.at(name), unit);
    });
  }

  const stateTextures = ({ textures: t }: Set) => ({
    W: t[0]!, P0: t[1]!, P1: t[2]!, P2: t[3]!, D0: t[4]!, D1: t[5]!, D2: t[6]!,
  });

  function paintUniforms(program: Program) {
    gl.uniformMatrix4x3fv(program.at('absorb'), false, paintValues.absorb);
    gl.uniformMatrix4x3fv(program.at('scatter'), false, paintValues.scatter);
    gl.uniform4fv(program.at('grains'), paintValues.grains);
    gl.uniform1f(program.at('grainStrength'), grainStrengths[page.paper] * tuning.grain);
  }

  // --- Which parts of the page are wet ---

  /** Wet tiles and their neighbours, joined into as few rectangles as rows allow. */
  function wetRects(): Rect[] {
    const rects: Rect[] = [];
    for (let y = 0; y < down; y += 1) {
      let start = -1;
      for (let x = 0; x <= across; x += 1) {
        let active = false;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(down - 1, y + 1) && x < across; ny += 1) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(across - 1, x + 1); nx += 1) {
            active ||= tiles.active(ny * across + nx);
          }
        }
        if (active && start < 0) start = x;
        if (!active && start >= 0) {
          const rect = overlap(
            { x: start * tile, y: y * tile, width: (x - start) * tile, height: tile },
            columns,
            rows,
          );
          if (rect) rects.push(rect);
          start = -1;
        }
      }
    }
    return rects;
  }

  /** Dry paint joins the finished picture one block at a time. */
  function planFinishing() {
    const perBlock = block / tile;
    const wide = Math.ceil(across / perBlock);
    for (const i of tiles.toFinish()) {
      const index = Math.floor(Math.floor(i / across) / perBlock) * wide +
        Math.floor((i % across) / perBlock);
      if (!toFinish.includes(index)) toFinish.push(index);
    }
  }

  // --- One step of paint time ---

  /** Draws the waiting pieces of brush mark into the map of the current stroke. */
  function layBrush() {
    if (waiting.length === 0) return;
    const numbers = new Float32Array(waiting.length * 12);
    const middle = { x: page.width / 2, y: page.height / 2 };
    waiting.forEach(([from, to], i) => {
      const spot = (dab: typeof from) => [
        (dab.x + middle.x) / cell,
        (dab.y + middle.y) / cell,
        dab.radius / cell,
      ];
      const load = (dab: typeof from) => [dab.water, dab.paint, dab.dry];
      numbers.set([...spot(from), ...spot(to), ...load(from), ...load(to)], i * 12);
      const reach = Math.max(from.radius, to.radius) * 1.6 + 4;
      const area = overlap(
        {
          x: (Math.min(from.x, to.x) + middle.x - reach) / cell,
          y: (Math.min(from.y, to.y) + middle.y - reach) / cell,
          width: (Math.abs(from.x - to.x) + reach * 2) / cell,
          height: (Math.abs(from.y - to.y) + reach * 2) / cell,
        },
        columns,
        rows,
      );
      if (!area) return;
      for (let y = Math.floor(area.y / tile); y * tile < area.y + area.height; y += 1) {
        for (let x = Math.floor(area.x / tile); x * tile < area.x + area.width; x += 1) {
          const index = y * across + x;
          if (lifting) tiles.touchDry(index);
          else {
            const radius = Math.max(from.radius, to.radius) / cell;
            tiles.touch(index, Math.max(from.water, to.water), radius, tuning.edge * rimEdge);
          }
        }
      }
      if (!strokeArea) strokeArea = area;
      else {
        const x = Math.min(strokeArea.x, area.x);
        const y = Math.min(strokeArea.y, area.y);
        strokeArea = {
          x,
          y,
          width: Math.max(strokeArea.x + strokeArea.width, area.x + area.width) - x,
          height: Math.max(strokeArea.y + strokeArea.height, area.y + area.height) - y,
        };
      }
    });
    into(g.now.target, columns, rows);
    const program = g.programs.brush;
    program.use();
    textures(program, { W: g.sets[current]!.textures[0]! });
    gl.uniform2f(program.at('size'), columns, rows);
    gl.uniform1f(program.at('seed'), seed);
    gl.uniform1f(program.at('soft'), lifting ? 1 : 0);
    gl.uniform1f(program.at('ragged'), clearWater ? 1 : 0);
    gl.uniform2f(program.at('origin'), origin.x, origin.y);
    gl.bindVertexArray(brushShape);
    gl.bindBuffer(gl.ARRAY_BUFFER, brushBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STREAM_DRAW);
    // Going over the same spot in one stroke wets it once, not twice.
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, waiting.length);
    gl.disable(gl.BLEND);
    waiting = [];
  }

  function runWater(rects: Rect[]) {
    const from = g.sets[current]!;
    const to = g.sets[1 - current]!;
    g.programs.steps.forEach((program, i) => {
      into(to.passes[i]!, columns, rows);
      program.use();
      textures(program, { ...stateTextures(from), before: g.before.texture, now: g.now.texture, ways: g.ways.texture });
      gl.uniform2f(program.at('size'), columns, rows);
      gl.uniform4fv(program.at('mixture'), mixture);
      gl.uniform4fv(program.at('grains'), paintValues.grains);
      gl.uniform4fv(program.at('stains'), paintValues.stains);
      // Dry at once: more than any cell holds.
      const pace = dryAtOnce ? 1000 : dryingSpeed / stepsPerSecond;
      gl.uniform1f(program.at('evaporate'), pace / secondsPerWater);
      gl.uniform1f(program.at('dampening'), pace / secondsDamp);
      gl.uniform1f(program.at('edge'), tuning.edge * rimEdge);
      gl.uniform1f(program.at('soak'), soak);
      gl.uniform1ui(program.at('stepNumber'), steps);
      gl.uniform1i(program.at('lifting'), lifting ? 1 : 0);
      gl.uniform2i(program.at('origin'), origin.x, origin.y);
      drawRects(rects);
    });
  }

  const copy = (from: WebGLFramebuffer, to: WebGLFramebuffer, r: Rect, x: number, y: number) => {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
    gl.blitFramebuffer(
      r.x, r.y, r.x + r.width, r.y + r.height,
      x, y, x + r.width, y + r.height,
      gl.COLOR_BUFFER_BIT, gl.NEAREST,
    );
  };

  /** What both rectangles cover. They must touch. */
  const shared = (a: Rect, b: Rect): Rect => {
    const x = Math.max(a.x, b.x);
    const y = Math.max(a.y, b.y);
    return {
      x,
      y,
      width: Math.min(a.x + a.width, b.x + b.width) - x,
      height: Math.min(a.y + a.height, b.y + b.height) - y,
    };
  };

  /** Pieces that the paint in this block can reach, and marks that paint as joined. */
  function piecesToFinish(area: Rect): number[] {
    const found = new Set<number>();
    const loose: number[] = [];
    for (let y = area.y / tile; y * tile < area.y + area.height; y += 1) {
      for (let x = area.x / tile; x * tile < area.x + area.width; x += 1) {
        const index = y * across + x;
        if (!tiles.loose(index)) continue;
        loose.push(index);
        // A little more on each side, because smoothing reaches that far.
        const near = overlap(
          { x: x * tile - 3, y: y * tile - 3, width: tile + 6, height: tile + 6 }, columns, rows,
        )!;
        for (const piece of piecesIn(near, columns)) found.add(piece);
      }
    }
    for (const index of loose) tiles.joined(index);
    return [...found];
  }

  /** Moves the dry paint of one block into the finished picture. */
  function finishBlock(index: number) {
    const wide = Math.ceil(columns / block);
    const area = overlap(
      { x: (index % wide) * block, y: Math.floor(index / wide) * block, width: block, height: block },
      columns,
      rows,
    );
    if (!area) return;
    const pieces = piecesToFinish(area);
    if (pieces.length === 0) return;
    snapshots.change(pieces, () => makeRoom(true));
    const width = Math.round(columns * cell * finishedDetail);
    const height = Math.round(rows * cell * finishedDetail);
    const size = cell * finishedDetail;
    // A little more on each side, because smoothing reaches that far.
    const pixels = overlap(
      {
        x: (area.x - 3) * size,
        y: (area.y - 3) * size,
        width: (area.width + 6) * size,
        height: (area.height + 6) * size,
      },
      width,
      height,
    )!;
    copy(g.finished.target, g.scratch.target, pixels, 0, 0);

    const t = g.sets[current]!.textures;
    const wet = { W: t[0]!, D0: t[4]!, D1: t[5]!, D2: t[6]! };
    into(g.finished.target, width, height);
    const { finish, liftOff } = g.programs;
    finish.use();
    textures(finish, { ...wet, paper: paperTexture!, below: g.scratch.texture });
    paintUniforms(finish);
    gl.uniform2f(finish.at('size'), width, height);
    gl.uniform2f(finish.at('corner'), pixels.x, pixels.y);
    gl.uniform4f(finish.at('block'), area.x, area.y, area.x + area.width, area.y + area.height);
    gl.uniform1f(finish.at('detail'), finishedDetail);
    gl.uniform1f(finish.at('cell'), cell);
    gl.uniform1f(finish.at('period'), paperPeriod);
    gl.uniform2f(finish.at('origin'), origin.x * cell, origin.y * cell);
    drawRects(pieces.map((piece) => shared(scaled(areaOf(piece, columns, rows), size), pixels)));

    const cleared = pieces.flatMap((piece) => {
      const rect = shared(areaOf(piece, columns, rows), area);
      return rect.width > 0 && rect.height > 0 ? [rect] : [];
    });
    liftOff.use();
    textures(liftOff, { W: wet.W });
    gl.uniform2f(liftOff.at('size'), columns, rows);
    for (const set of g.sets) {
      into(set.settled, columns, rows);
      drawRects(cleared);
    }
  }

  /** Lifts dry paint out of the finished picture under the brush. */
  function fadeFinished(area: Rect) {
    const size = cell * finishedDetail;
    const width = Math.round(columns * size);
    const height = Math.round(rows * size);
    const { fade } = g.programs;
    // The copy to read from holds one block at a time.
    for (let y = area.y; y < area.y + area.height; y += block) {
      for (let x = area.x; x < area.x + area.width; x += block) {
        const pixels = overlap(
          {
            x: x * size,
            y: y * size,
            width: Math.min(block, area.x + area.width - x) * size,
            height: Math.min(block, area.y + area.height - y) * size,
          },
          width,
          height,
        );
        if (!pixels) continue;
        snapshots.change(piecesIn(scaled(pixels, 1 / size), columns), () => makeRoom(true));
        copy(g.finished.target, g.scratch.target, pixels, 0, 0);
        into(g.finished.target, width, height);
        fade.use();
        textures(fade, { before: g.before.texture, now: g.now.texture, below: g.scratch.texture });
        gl.uniform2f(fade.at('size'), width, height);
        gl.uniform2f(fade.at('corner'), pixels.x, pixels.y);
        gl.uniform3fv(fade.at('paperColor'), paperColor);
        gl.uniform1f(fade.at('detail'), finishedDetail);
        gl.uniform1f(fade.at('cell'), cell);
        drawRects([pixels]);
      }
    }
  }

  const cellsIn = (rects: Rect[]) =>
    `${Math.round(rects.reduce((sum, r) => sum + r.width * r.height, 0) / 1000)}k`;

  function takeStep() {
    if (waiting.length > 0) recorder.note(`${lifting ? 'lift' : 'brush'} ${waiting.length}`);
    layBrush();
    const rects = wetRects();
    if (rects.length > 0) {
      runWater(rects);
      current = 1 - current;
      handOver(`water ${cellsIn(rects)}`);
    }
    tiles.pass(dryingSpeed / stepsPerSecond);
    if (dryAtOnce) tiles.dryAll();
    dryAtOnce = false;
    planFinishing();
    if (strokeArea) {
      if (lifting) {
        fadeFinished(strokeArea);
        handOver('fade');
      }
      copy(g.now.target, g.before.target, strokeArea, strokeArea.x, strokeArea.y);
      strokeArea = null;
    }
    const next = toFinish.shift();
    if (next !== undefined) {
      finishBlock(next);
      handOver('finish');
    }
    steps += 1;
    ran += 1;
    if (!working) timeline.stepped();
  }

  const busy = () =>
    stroke !== null ||
    waiting.length > 0 ||
    toFinish.length > 0 ||
    tiles.anyActive();

  /** Reads a little more for the copy, between strokes only. True while there is more to do. */
  function copyOn(): boolean {
    if (!copier) return false;
    if (stroke !== null || waiting.length > 0) return true;
    return copier.work(steps, !busy(), () => putAway(true));
  }

  // --- Going back ---

  const stateNow = (): EngineState => ({
    format: 2,
    steps,
    strokes: seed,
    moments,
    dryingSpeed,
    tuning: { ...tuning },
    mixture: mixture.slice(),
    soak,
    lifting,
    clearWater,
    paintUsed: [...paintUsed],
    toFinish: [...toFinish],
    tiles: tiles.state(),
  });

  /** Gives up what is easiest to miss. With `all`, also the oldest steps of undo and a copy. */
  const makeRoom = (all: boolean) => timeline.giveUp(all) || (all && (copier?.cancel() ?? false));

  /** Puts the page away as it is now. */
  const putAway = (all: boolean) =>
    snapshots.take(
      stateNow(), current, [true, ...paintUsed, ...paintUsed], wetRects(), () => makeRoom(all),
    );

  function travel(by: -1 | 1) {
    if (waiting.length > 0) takeStep();
    if (stroke) act({ kind: 'end' });
    const moment = moments + 1;
    // Only what is easy to paint again gives way, or there could be nothing to go back to.
    const target =
      by < 0 ? timeline.back(moment, steps, () => putAway(false)) : timeline.forward();
    if (!target) return;
    moments = moment;
    copyTo?.did({ kind: 'jump', to: target.id, moment, step: steps });
    copier?.startOver();
    const step = steps;
    const settings = { dryingSpeed, tuning: { ...tuning } };
    const { snapshot, way } = timeline.wayTo(target);
    snapshots.restore(snapshot, wetRects(), () => makeRoom(true));
    takeOver(snapshot.state);
    handOver('undo');
    const arrive = () => {
      steps = step;
      dryingSpeed = settings.dryingSpeed;
      Object.assign(tuning, settings.tuning);
      moments = moment;
      timeline.arrive(target, step);
      timeline.record({ kind: 'drying', multiplier: dryingSpeed, step });
      timeline.record({ kind: 'tuning', tuning: settings.tuning, step });
      working = false;
      refresh();
    };
    if (way.length === 0) return arrive();
    working = true;
    loading = (function* () {
      const start = ran;
      for (const passed of way) {
        yield* paintAgain(passed.since, passed.step);
        stroke = null; // if nothing had ended it
        passed.snapshot ??= putAway(false); // the next undo is likely to need it
        yield;
      }
      arrive();
      return ran - start;
    })();
    if (auto) schedule();
    else while (loading) goOnLoading();
  }

  // --- Putting a painting back ---

  /** The painting may be from a smaller sheet, of the size `from`. */
  function putPiece({ layer, index, parts }: Piece, from: Size) {
    const wet = layer === 'wet';
    const { x, y } = areaOf(placedOn(from, { columns, rows }, pieceSize)(index), columns, rows);
    const by = wet ? 1 : cell * finishedDetail;
    const { width, height } = scaled(areaOf(index, from.columns, from.rows), by);
    // Both sets, as after any step.
    const targets = wet ? g.sets.map((set) => set.textures) : [[g.finished.texture]];
    for (const list of targets) {
      parts.forEach((part, i) => {
        if (!part) return; // nothing there, as on an empty page
        const type = part instanceof Uint16Array ? gl.HALF_FLOAT : gl.FLOAT;
        gl.bindTexture(gl.TEXTURE_2D, list[i]!);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x * by, y * by, width, height, gl.RGBA, type, part);
      });
    }
  }

  function takeOver(state: EngineState, from: Size = { columns, rows }) {
    if (state.format > 2) throw new Error('This painting needs a newer version of Field Book.');
    ({ steps, strokes: seed, moments = 0, dryingSpeed, soak, lifting, clearWater } = state);
    Object.assign(tuning, state.tuning);
    mixture = state.mixture.slice();
    state.paintUsed.forEach((used, i) => (paintUsed[i] = used));
    toFinish = state.toFinish.map(placedOn(from, { columns, rows }, block));
    tiles.restore(state.tiles, placedOn(from, { columns, rows }, tile));
  }

  /** Stops after each frame's worth. Gives the number of steps painted again. */
  function* putBack({ pieces, actions }: SavedPainting, from: Size): Generator<void, number> {
    for (let i = 0; i < pieces.length; i += piecesAtOnce) {
      for (const piece of pieces.slice(i, i + piecesAtOnce)) putPiece(piece, from);
      handOver('put back');
      yield;
    }
    const place = placedOn(from, { columns, rows }, pieceSize);
    for (const { layer, index, version } of pieces) {
      if (layer === 'dry') snapshots.known(place(index), version);
    }
    return yield* paintAgain(actions, actions.at(-1)?.step ?? steps);
  }

  /** Does all this once more, until this step. Stops after each frame's worth. */
  function* paintAgain(list: readonly Replay[], until: number): Generator<void, number> {
    const start = ran;
    let rested = ran;
    let next = 0;
    const all = watcher ? stepsIn(list, steps, until) : 0;
    while (next < list.length || steps < until) {
      const one = list[next];
      if (one && one.step <= steps) {
        if (one.kind === 'skip') {
          if (!working) timeline.record(one);
          steps = one.to;
          stroke = null;
        } else perform(one);
        next += 1;
      } else takeStep();
      if (ran - rested >= mostSteps) {
        rested = ran;
        watcher?.((ran - start) / all);
        yield;
      }
    }
    return ran - start;
  }

  function goOnLoading() {
    let result: IteratorResult<void, number>;
    try {
      result = loading!.next();
    } catch (error) {
      // The page stays plain and takes no paint, because half a painting must not be stored.
      loading = (function* (): Generator<void, number> {
        for (;;) yield;
      })();
      whenLoaded?.reject(error);
      whenLoaded = null;
      return;
    }
    if (!result.done) {
      if (watcher) draw(null);
      return;
    }
    loading = null;
    plain = false;
    watcher = null;
    // The Pencil was still down when the app stopped.
    if (stroke) act({ kind: 'end' });
    lastFrame = 0;
    if (!resting) letGo();
    refresh();
    whenLoaded?.resolve(result.value);
    whenLoaded = null;
  }

  // --- The screen ---

  function draw(rects: Rect[] | null) {
    const { width, height } = canvas;
    const scale = view.zoom * pixelRatio;
    if (plain) {
      into(null, width, height);
      const [red, green, blue] = paperOnScreen;
      gl.clearColor(red!, green!, blue!, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return;
    }
    const whole = { x: 0, y: 0, width, height };
    // `wetRects` leaves a tile around what changes, which is more than smoothing looks at.
    const parts = rects?.map((r) => {
      const x = (r.x * cell - page.width / 2 - view.x) * scale + width / 2;
      const y = (r.y * cell - page.height / 2 - view.y) * scale + height / 2;
      const tall = r.height * cell * scale;
      return overlap(
        { x, y: height - y - tall, width: r.width * cell * scale, height: tall },
        width,
        height,
      );
    });
    const shown = parts?.filter((part) => part !== null) ?? [whole];
    into(sketch.target, width, height);
    drawPainting(width, height, view, scale, true, shown);
    into(null, width, height);
    smoothEdges(sketch, whole, scale, { x: 0, y: 0 }, whole, shown);
  }

  function makeSketch(width: number, height: number): Sketch {
    const texture = makeTexture(gl, gl.RGBA8, width, height, { filter: gl.LINEAR });
    return { texture, target: makeTarget(gl, [texture]) };
  }

  function drop({ texture, target }: Sketch) {
    gl.deleteFramebuffer(target);
    gl.deleteTexture(texture);
  }

  /**
   * Draws these parts of the sketch into the target that is in place, which begins at `start`
   * in the sketch. `filled` is how much of the sketch is in use.
   */
  function smoothEdges(
    from: Sketch, size: { width: number; height: number }, scale: number, start: { x: number; y: number },
    filled: { width: number; height: number }, parts: Rect[],
  ) {
    const program = g.programs.smooth;
    program.use();
    textures(program, { sketch: from.texture });
    gl.uniform2f(program.at('size'), size.width, size.height);
    gl.uniform2f(program.at('start'), start.x, start.y);
    gl.uniform2f(program.at('filled'), filled.width, filled.height);
    gl.uniform1f(program.at('cellPixels'), cell * scale);
    drawRects(parts);
  }

  /**
   * Draws these parts of the painting into the target that is in place, `scale` pixels to a
   * page unit. `aids` are for the person who paints: the wet map and the tone of wet paper.
   */
  function drawPainting(
    width: number, height: number, middle: { x: number; y: number }, scale: number, aids: boolean, parts: Rect[],
  ) {
    const program = g.programs.view;
    program.use();
    textures(program, {
      ...stateTextures(g.sets[current]!),
      paper: paperTexture!,
      finished: g.finished.texture,
    });
    paintUniforms(program);
    gl.uniform2f(program.at('size'), width, height);
    gl.uniform2f(program.at('canvas'), width, height);
    gl.uniform2f(program.at('middle'), middle.x, middle.y);
    gl.uniform2f(program.at('pageSize'), page.width, page.height);
    gl.uniform1f(program.at('scale'), scale);
    gl.uniform1f(program.at('period'), paperPeriod);
    gl.uniform2f(program.at('origin'), origin.x * cell, origin.y * cell);
    gl.uniform3fv(program.at('desk'), deskColor);
    gl.uniform1f(program.at('relief'), 0.135 * tuning.relief);
    gl.uniform1f(program.at('wetShows'), aids ? tuning.wetShows : 0);
    gl.uniform1i(program.at('wetMap'), aids && wetMap ? 1 : 0);
    gl.uniform1f(program.at('cell'), cell);
    drawRects(parts);
  }

  /** `area` is in page units around its middle. Gives the picture when all of it was read. */
  function exportImage({
    longEdge,
    area = { x: 0, y: 0, width: page.width, height: page.height },
  }: Parameters<WatercolorEngine['exportImage']>[0] = {}): Promise<Picture> {
    const long = Math.max(area.width, area.height);
    const scale = Math.min(longEdge ?? long * finishedDetail, largestPicture) / long;
    const size = { width: Math.round(area.width * scale), height: Math.round(area.height * scale) };
    const reach = Math.ceil(shaders.smoothReach * cell * scale) + 1;
    const drawSquare = (own: Sketch, target: WebGLFramebuffer, { x, y, width, height }: Square) => {
      // A little more on each side, because smoothing the edges looks that far.
      const more = overlap(
        { x: x - reach, y: y - reach, width: width + 2 * reach, height: height + 2 * reach }, size.width, size.height,
      )!;
      const middle = {
        x: area.x + (more.x + more.width / 2 - size.width / 2) / scale,
        y: area.y + (more.y + more.height / 2 - size.height / 2) / scale,
      };
      into(own.target, more.width, more.height);
      drawPainting(more.width, more.height, middle, scale, false, [{ x: 0, y: 0, width: more.width, height: more.height }]);
      into(target, width, height);
      // Rows of the picture count from the top, and those of the chip from the bottom.
      const start = { x: x - more.x, y: more.y + more.height - y - height };
      smoothEdges(own, { width, height }, scale, start, more, [{ x: 0, y: 0, width, height }]);
      handOver('picture');
    };
    return new Promise((resolve, reject) => {
      const fail = () => {
        noPictures = noPictures.filter((tell) => tell !== fail);
        reject(new Error(noPictureMessage));
      };
      if (!running) return fail();
      noPictures.push(fail);
      whenAwake(() => {
        const sheet = document.createElement('canvas');
        Object.assign(sheet, size);
        // Kept off the graphics chip, which has enough to do.
        const paper = sheet.getContext('2d', { alpha: false, willReadFrequently: true });
        if (!paper) return fail();
        const step = steps;
        loading = (function* () {
          let own: Sketch | null = null;
          try {
            const put = (pixels: Uint8ClampedArray<ArrayBuffer>, { x, y, width, height }: Square) =>
              paper.putImageData(new ImageData(pixels, width, height), x, y);
            const sketched = (own = makeSketch(square + 2 * reach, square + 2 * reach));
            yield* takePicture(gl, size, (target, where) => drawSquare(sketched, target, where), put, handOver);
          } catch {
            fail();
            return 0;
          } finally {
            if (own) drop(own);
          }
          noPictures = noPictures.filter((tell) => tell !== fail);
          sheet.toBlob(
            (file) => {
              sheet.width = 0; // gives its memory back at once
              if (file) resolve({ file, ...size, step });
              else fail();
            },
            'image/jpeg',
            0.95,
          );
          return 0;
        })();
        schedule();
      });
      schedule();
    });
  }

  function onFrame(time: number) {
    frame = 0;
    if (!running || resting || gl.isContextLost()) return;
    // Never pile up work. A phone that falls behind gets slower water instead.
    const behind = recorder.behind(time);
    if (behind >= 2) {
      schedule();
      return;
    }
    if (returning && !redrawAll) {
      // The page was drawn. Go on only when the chip has finished that.
      if (behind > 0) {
        schedule();
        return;
      }
      returning = false;
    }
    if (loading && !returning) {
      goOnLoading();
      closeFrame(time);
      schedule();
      return;
    }
    if (!redrawAll && !busy()) {
      lastFrame = 0;
      const more = copyOn();
      closeFrame(time);
      // Without more to do, this is only to see how long the last frame takes.
      if (more || behind > 0) schedule();
      return;
    }
    // After a pause, such as the app being closed, paint time goes on from where it was.
    const passed = lastFrame ? Math.min((time - lastFrame) / 1000, 0.1) : 0;
    lastFrame = time;
    owed += passed;
    // A phone that falls behind gets slower water, never a different picture.
    const most = passed > 0.022 ? 1 : mostSteps;
    let count = Math.min(most, Math.floor(owed * stepsPerSecond + 0.05));
    if (waiting.length > 0) count = Math.max(1, count); // the mark never waits
    if (returning) count = 0;
    for (let i = 0; i < count; i += 1) takeStep();
    owed = Math.min(Math.max(0, owed - count / stepsPerSecond), 1 / stepsPerSecond);
    if (redrawAll || count > 0) {
      const rects = redrawAll ? null : wetRects();
      draw(rects);
      recorder.note(rects ? `view ${cellsIn(rects)}` : 'view all');
    }
    if (!returning) copyOn();
    closeFrame(time);
    redrawAll = false;
    schedule();
  }

  /** Marks where the work of this frame ends, to see when the chip has finished it. */
  function closeFrame(time: number) {
    if (!recorder.open) return;
    recorder.close(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, time);
    gl.flush();
  }

  function schedule() {
    if (auto && running && !resting && !frame) frame = requestAnimationFrame(onFrame);
  }

  function refresh() {
    redrawAll = true;
    schedule();
  }

  function makePaper() {
    paperTexture = makeTexture(gl, gl.RGBA16F, paperPixels, paperPixels, {
      filter: gl.LINEAR,
      wrap: gl.REPEAT,
      levels: 4,
    });
    const target = makeTarget(gl, [paperTexture]);
    const program = g.programs.paper;
    into(target, paperPixels, paperPixels);
    program.use();
    gl.uniform2f(program.at('size'), 1, 1);
    gl.uniform1f(program.at('period'), paperPeriod);
    gl.uniform1f(program.at('pixels'), paperPixels);
    gl.uniform4fv(program.at('weights'), paperWeights[page.paper]);
    drawRects([{ x: 0, y: 0, width: 1, height: 1 }]);
    gl.bindTexture(gl.TEXTURE_2D, paperTexture);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(target);

    const { ways } = g.programs;
    into(g.ways.target, paperPeriod / cell, paperPeriod / cell);
    ways.use();
    gl.uniform2f(ways.at('size'), 1, 1);
    gl.uniform1f(ways.at('period'), paperPeriod);
    gl.uniform1f(ways.at('pixels'), paperPeriod / cell);
    drawRects([{ x: 0, y: 0, width: 1, height: 1 }]);
  }

  function clearRects(rects: Rect[]) {
    gl.enable(gl.SCISSOR_TEST);
    for (const { x, y, width, height } of rects) {
      gl.scissor(x, y, width, height);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.disable(gl.SCISSOR_TEST);
  }

  /** Nothing wet here, in cells. */
  function bareWet(rects: Rect[]) {
    if (rects.length === 0) return;
    for (const set of g.sets) {
      gl.clearColor(0, 0, 0, 0);
      for (const pass of set.passes) {
        into(pass, columns, rows);
        clearRects(rects);
      }
      into(set.water, columns, rows);
      const { blank } = g.programs;
      blank.use();
      textures(blank, { paper: paperTexture! });
      gl.uniform2f(blank.at('size'), columns, rows);
      gl.uniform1f(blank.at('period'), paperPeriod);
      gl.uniform1f(blank.at('cell'), cell);
      gl.uniform2f(blank.at('origin'), origin.x * cell, origin.y * cell);
      drawRects(rects);
    }
  }

  /** No paint in the finished picture here, in its pixels. */
  function bareFinished(rects: Rect[]) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.finished.target);
    gl.clearColor(paperColor[0]!, paperColor[1]!, paperColor[2]!, 1);
    clearRects(rects);
  }

  function wipe() {
    const wide = { x: 0, y: 0, width: columns, height: rows };
    bareWet([wide]);
    bareFinished([scaled(wide, cell * finishedDetail)]);
    clearStroke();
    stroke = null;
    waiting = [];
    toFinish = [];
    strokeArea = null;
    steps = 0;
    seed = 0;
    current = 0;
    tiles = new WetTiles(across, down);
  }

  function clearStroke() {
    gl.clearColor(0, 0, 0, 0);
    for (const { target } of [g.before, g.now]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  function lost() {
    running = false;
    noPictures.forEach((tell) => tell());
    onProblem?.(lostMessage);
  }

  const onLost = (event: Event) => {
    event.preventDefault();
    if (running) lost();
  };

  /** Does it now, or as soon as the engine may use the graphics again. */
  function whenAwake(work: () => void) {
    if (resting || loading) held.push(work);
    else work();
  }

  function letGo() {
    // One of them can be an undo that takes a while. Then the others wait for that.
    while (!loading && held.length > 0) held.shift()!();
  }

  function perform(deed: Deed) {
    if (deed.kind === 'begin') {
      // Anything still waiting belongs to the stroke before.
      if (waiting.length > 0) takeStep();
      if (!working) {
        moments = Math.max(moments, deed.moment ?? moments + 1);
        timeline.cut();
        timeline.mark(deed.moment ?? moments, steps, putAway(true));
      }
    }
    if (!working) timeline.record({ ...deed, step: steps });
    copier?.touch();
    switch (deed.kind) {
      case 'begin':
        return begin(deed.brush, deed.first);
      case 'add':
        return add(deed.samples);
      case 'end':
        stroke = null;
        return;
      case 'dry':
        dryAtOnce = true;
        return takeStep();
      case 'drying':
        dryingSpeed = deed.multiplier;
        return;
      case 'tuning':
        Object.assign(tuning, deed.tuning);
        return;
      case 'jump': // never comes here: `pathOf` takes these out
    }
  }

  /**
   * Everything that changes the painting goes through here, so it can be done again. Points
   * of the Pencil must be `storable` by now.
   */
  function act(deed: Deed) {
    copyTo?.did({ ...deed, step: steps });
    perform(deed);
  }

  /** Back in front and calm. One drawing of the page comes first, alone. */
  function carryOn() {
    if (!running) return;
    if (gl.isContextLost()) return lost();
    resting = false;
    returning = true;
    lastFrame = 0;
    letGo();
    redrawAll = true;
    schedule();
  }

  function begin(brush: BrushState, first: PenSample) {
    stroke = null;
    if (!busy()) paintUsed.fill(false);
    clearStroke();
    seed += 1;
    mixture = new Float32Array(slots);
    const total = brush.mix.reduce((sum, { amount }) => sum + amount, 0);
    for (const { paintId, amount } of brush.mix) {
      const slot = paints.findIndex(({ id }) => id === paintId);
      if (slot < 0 || total <= 0) continue;
      mixture[slot]! += amount / total;
      paintUsed[Math.floor(slot / 4)] = true;
    }
    lifting = brush.tool === 'lift';
    clearWater = brush.tool === 'water';
    soak = clearWater ? 1 : 0.35;
    tiles.beginStroke(soak);
    stroke = new BrushStroke(brush, { ...tuning }, seed);
    add([first]);
  }

  function add(samples: PenSample[]) {
    for (const sample of samples) {
      if (stroke) waiting.push(...stroke.add(sample));
    }
    schedule();
  }

  return {
    async start(target, { width, height, paper }) {
      canvas = target;
      let refusal = '';
      const onRefused = (event: Event) => {
        refusal = (event as WebGLContextEvent).statusMessage;
      };
      canvas.addEventListener('webglcontextcreationerror', onRefused);
      const context = canvas.getContext('webgl2', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: true, // so only the wet parts need drawing again
        powerPreference: 'default',
      });
      canvas.removeEventListener('webglcontextcreationerror', onRefused);
      // Usually passing: the browser is short of graphics memory or is recovering.
      if (!context) throw new GraphicsProblem(refusedMessage, `no context. ${refusal}`);
      if (context.isContextLost()) {
        throw new GraphicsProblem(refusedMessage, `context lost at once, error ${context.getError()}`);
      }
      if (!context.getExtension('EXT_color_buffer_float')) {
        throw new GraphicsProblem(
          'This browser cannot run the watercolor. It needs a recent phone or computer.',
          'no EXT_color_buffer_float',
        );
      }
      gl = context;
      canvas.addEventListener('webglcontextlost', onLost);
      page = { width, height, paper };
      columns = Math.ceil(width / cell);
      rows = Math.ceil(height / cell);
      origin = {
        x: Math.round((width / 2 - middleOfPattern.x) / cell),
        y: Math.round((height / 2 - middleOfPattern.y) / cell),
      };
      across = Math.ceil(columns / tile);
      down = Math.ceil(rows / tile);
      g = setUp(gl, columns, rows);

      const attribute = (place: number, size: number, stride: number, offset: number) => {
        gl.enableVertexAttribArray(place);
        gl.vertexAttribPointer(place, size, gl.FLOAT, false, stride * 4, offset * 4);
        gl.vertexAttribDivisor(place, 1);
      };
      rectBuffer = gl.createBuffer();
      rectShape = gl.createVertexArray();
      gl.bindVertexArray(rectShape);
      gl.bindBuffer(gl.ARRAY_BUFFER, rectBuffer);
      attribute(0, 4, 4, 0);
      brushBuffer = gl.createBuffer();
      brushShape = gl.createVertexArray();
      gl.bindVertexArray(brushShape);
      gl.bindBuffer(gl.ARRAY_BUFFER, brushBuffer);
      for (let i = 0; i < 4; i += 1) attribute(i, 3, 12, i * 3);

      sketch = makeSketch(canvas.width, canvas.height);
      paperTexture = null;
      makePaper();
      wipe();
      const detail = cell * finishedDetail;
      snapshots = new Snapshots(
        gl, columns, rows, detail, g.sets.map((set) => set.textures), g.finished,
        { wet: bareWet, finished: bareFinished }, handOver, undoRoom,
      );
      if (copyTo) {
        copier = new Copier(gl, columns, rows, detail, g.finished.target, snapshots, copyTo, handOver);
      }
      running = true;
      refresh();
    },

    load(saved, watch) {
      const from = { columns: Math.ceil(saved.size.width / cell), rows: Math.ceil(saved.size.height / cell) };
      if (saved.state) takeOver(saved.state, from);
      loading = putBack(saved, from);
      plain = !watch;
      watcher = watch ?? null;
      const over = new Promise<number>((resolve, reject) => (whenLoaded = { resolve, reject }));
      if (!resting) draw(null);
      if (auto) schedule();
      else while (whenLoaded) goOnLoading();
      return over;
    },

    resize(width, height, ratio) {
      if (running && resting) {
        held.push(() => this.resize(width, height, ratio));
        return;
      }
      pixelRatio = ratio;
      const wide = Math.max(1, Math.round(width * ratio));
      const tall = Math.max(1, Math.round(height * ratio));
      const same = canvas.width === wide && canvas.height === tall;
      if (!same) Object.assign(canvas, { width: wide, height: tall });
      if (!running) return;
      if (!same) {
        drop(sketch);
        sketch = makeSketch(wide, tall);
      }
      // Draw at once: changing the size empties the canvas.
      draw(null);
    },

    setView(next) {
      view = { ...next };
      refresh();
    },

    beginStroke(brush, first) {
      if (!running) return;
      whenAwake(() => {
        if (waiting.length > 0) takeStep(); // of the stroke before
        act({ kind: 'begin', brush, first: storable(first), moment: moments + 1, at: Date.now() });
      });
    },
    addSamples(samples) {
      whenAwake(() => stroke && act({ kind: 'add', samples: samples.map(storable) }));
    },
    endStroke() {
      whenAwake(() => stroke && act({ kind: 'end' }));
    },

    setDryingSpeed(multiplier) {
      whenAwake(() => act({ kind: 'drying', multiplier }));
    },
    setTuning(next) {
      whenAwake(() => act({ kind: 'tuning', tuning: { ...next } }));
      refresh();
    },

    wetness(): WetSummary {
      const seconds = tiles.seconds();
      return { anyWet: seconds > 0, secondsUntilDry: seconds / dryingSpeed };
    },

    dryNow() {
      if (!running) return;
      whenAwake(() => {
        act({ kind: 'dry' });
        refresh();
      });
    },

    undo() {
      if (running) whenAwake(() => travel(-1));
    },
    redo() {
      if (running) whenAwake(() => travel(1));
    },
    history(): History {
      const megabytes = running ? snapshots.size().made : 0;
      return { ...timeline.count(), working, megabytes };
    },

    showWetMap(on) {
      wetMap = on;
      refresh();
    },
    exportImage,

    loseGraphics() {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },

    workReport: () => recorder.report(performance.now()),

    advance(count) {
      if (!running) return;
      if (loading) return goOnLoading(); // as in a frame
      for (let i = 0; i < count; i += 1) takeStep();
      draw(null);
      if (copyOn()) gl.flush();
    },

    inspect(): Amounts {
      const amounts = { water: 0, mostWater: 0, paint: 0, stray: 0, valid: true };
      const watched = new globalThis.Set<number>();
      for (const { x, y, width, height } of wetRects()) {
        for (let row = y; row < y + height; row += 1) {
          for (let i = x; i < x + width; i += 1) watched.add(row * columns + i);
        }
      }
      const values = new Float32Array(columns * rows * 4);
      g.sets[current]!.textures.forEach((texture, index) => {
        const target = makeTarget(gl, [texture]);
        gl.readPixels(0, 0, columns, rows, gl.RGBA, gl.FLOAT, values);
        gl.deleteFramebuffer(target);
        values.forEach((value, i) => {
          if (!(value >= 0 && value <= 100)) amounts.valid = false;
          if (index === 0 && i % 4 === 1 && value > 0 && !watched.has((i - 1) / 4)) amounts.stray += 1;
          if (index > 0) amounts.paint += value;
          else if (i % 4 === 0) {
            amounts.water += value;
            amounts.mostWater = Math.max(amounts.mostWater, value);
          }
        });
      });
      return amounts;
    },

    rest() {
      clearTimeout(returnTimer);
      if (!running || resting) return;
      resting = true;
      cancelAnimationFrame(frame);
      frame = 0;
      // Wait for work already handed over, so none of it runs in the background.
      if (gl.isContextLost()) return;
      gl.finish();
      recorder.settled();
    },

    wake() {
      if (!running || !resting) return;
      // Safari does not always say that it took the graphics away.
      if (gl.isContextLost()) return lost();
      clearTimeout(returnTimer);
      returnTimer = setTimeout(carryOn, calmAfterReturn);
    },

    stop() {
      clearTimeout(returnTimer);
      held = [];
      const wasRunning = running;
      running = false;
      noPictures.forEach((tell) => tell());
      whenLoaded?.reject(new Error('Stopped before the painting was back.'));
      whenLoaded = null;
      cancelAnimationFrame(frame);
      canvas?.removeEventListener('webglcontextlost', onLost);
      if (wasRunning && !gl.isContextLost()) {
        // Give the memory back at once, so the next sheet does not need it twice.
        gl.finish();
        recorder.settled();
        copier?.stop();
        snapshots.stop();
        const { sets, before, now, finished, scratch, ways } = g;
        for (const texture of [
          ...sets.flatMap((set) => set.textures),
          ...[before, now, finished, scratch, ways].map((picture) => picture.texture),
          paperTexture,
          sketch.texture,
        ]) {
          gl.deleteTexture(texture);
        }
      }
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
