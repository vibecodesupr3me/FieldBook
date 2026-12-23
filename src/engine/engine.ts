import { Recorder } from './recorder';
import { BrushStroke, type Segment } from './brush';
import { GraphicsProblem, makeProgram, makeTarget, makeTexture, type Rect } from './gl';
import { paints } from './paints';
import { absorbAndScatter, toLinear } from './pigment';
import * as shaders from './shaders';
import type {
  BrushState,
  Amounts,
  EngineOptions,
  PaperKind,
  PenSample,
  Tuning,
  WatercolorEngine,
  WetSummary,
} from './types';

const stepsPerSecond = 60;
const cell = 1; // page units per cell of the water grid
const tile = 32; // cells; wet areas are tracked in squares of this size
const block = 128; // cells; dry paint is made permanent one block at a time
const checkEvery = 30; // steps between looks at which tiles are still wet
const paperPeriod = 512; // units before the paper texture repeats
const paperPixels = 1024;
const finishedDetail = 3; // pixels per unit of the finished picture; the Duo shows about 2.8
const slots = 12;

// Seconds, at normal drying speed. Together about a minute for a full wash.
const secondsPerWater = 40;
const secondsDamp = 14;

const paperWeights: Record<PaperKind, [number, number, number, number]> = {
  smooth: [0.3, 0.5, 0.6, 1],
  cold: [0.7, 1, 0.8, 1.5],
  rough: [1.5, 1.1, 0.7, 2],
};
const grainStrengths: Record<PaperKind, number> = { smooth: 0.15, cold: 0.45, rough: 0.9 };
const paperColor = [252, 251, 248].map(toLinear);
const deskColor = [241 / 255, 243 / 255, 244 / 255] as const;

const refusedMessage = 'The phone would not lend its graphics memory just now.';
const lostMessage =
  'The phone took back its graphics memory, so this painting is gone.';

interface Set {
  textures: WebGLTexture[]; // W, P0-2, D0-2
  passes: WebGLFramebuffer[];
  settled: WebGLFramebuffer;
  water: WebGLFramebuffer;
}

interface Summary {
  step: number;
  buffer: WebGLBuffer;
  ready: WebGLSync;
}

type Graphics = ReturnType<typeof setUp>;

/** Everything that lives on the graphics chip for one page. */
function setUp(gl: WebGL2RenderingContext, columns: number, rows: number, bytes: boolean) {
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
    summary: makePicture(
      bytes ? gl.RGBA8 : gl.RGBA32F,
      Math.ceil(columns / tile),
      Math.ceil(rows / tile),
      gl.NEAREST,
    ),
    programs: {
      paper: makeProgram(gl, vertex, shaders.paperFragment),
      blank: makeProgram(gl, vertex, shaders.blankFragment),
      brush: makeProgram(gl, shaders.brushVertex, shaders.brushFragment),
      steps: splits.map(([first, end]) =>
        makeProgram(gl, vertex, shaders.stepFragment(first, end)),
      ),
      summary: makeProgram(gl, vertex, shaders.summaryFragment(bytes)),
      finish: makeProgram(gl, vertex, shaders.finishFragment),
      liftOff: makeProgram(gl, vertex, shaders.liftOffFragment),
      fade: makeProgram(gl, vertex, shaders.fadeFragment),
      view: makeProgram(gl, vertex, shaders.viewFragment),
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

/**
 * Rest for the phone after a new sheet. It made the crash on the Duo rarer (1 in 107
 * first strokes instead of 8 in 18) but did not stop it.
 */
export const settleTime = 1200;
/** How many kept moves are laid down in a frame. The Pencil makes one a frame. */
const catchUp = 3;

export function createEngine({
  auto = true,
  onProblem,
  settle = auto ? settleTime : 0,
  trial,
}: EngineOptions = {}): WatercolorEngine {
  const bytes = trial !== 'oldMeasuring';
  const empty = () => new (bytes ? Uint8Array : Float32Array)(across * down * 4);
  let gl!: WebGL2RenderingContext;
  let g!: Graphics;
  let canvas!: HTMLCanvasElement;
  let page = { width: 0, height: 0, paper: 'cold' as PaperKind };
  let columns = 0;
  let rows = 0;
  let across = 0; // tiles
  let down = 0;
  let current = 0; // which of the two sets holds the latest state
  let rectBuffer: WebGLBuffer;
  let brushBuffer: WebGLBuffer;
  let paperTexture: WebGLTexture | null = null;
  let rectShape: WebGLVertexArrayObject;
  let brushShape: WebGLVertexArrayObject;

  const tuning: Tuning = { edge: 0.5, grain: 1, relief: 1, tiltWidth: 1, drySpeed: 1100 };
  let dryingSpeed = 1;
  let view = { x: 0, y: 0, zoom: 1 };
  let pixelRatio = 1;

  let steps = 0;
  let touched = new Int32Array(0); // the last step at which the brush reached each tile
  let known: Uint8Array | Float32Array = new Uint8Array(0); // the latest summary, four numbers a tile
  let summary: Summary | null = null;
  let toFinish: number[] = []; // blocks with dry paint waiting
  let stroke: BrushStroke | null = null;
  let mixture = new Float32Array(slots);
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
  let resting = false; // the app is in the background
  let restedAt = 0;
  let settledAt = 0; // when a new sheet may be painted on
  let kept: (() => void)[] = []; // what the person did before that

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

  const isWet = (index: number) => known[index * 4]! > 0 || known[index * 4 + 1]! > 0;

  /** Wet tiles and their neighbours, joined into as few rectangles as rows allow. */
  function wetRects(): Rect[] {
    const since = lastSummaryStep;
    const rects: Rect[] = [];
    for (let y = 0; y < down; y += 1) {
      let start = -1;
      for (let x = 0; x <= across; x += 1) {
        let active = false;
        for (let ny = Math.max(0, y - 1); ny <= Math.min(down - 1, y + 1) && x < across; ny += 1) {
          for (let nx = Math.max(0, x - 1); nx <= Math.min(across - 1, x + 1); nx += 1) {
            const index = ny * across + nx;
            active ||= touched[index]! >= since || isWet(index);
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

  let lastSummaryStep = 0;

  function askSummary() {
    const { target } = g.summary;
    const program = g.programs.summary;
    into(target, across, down);
    program.use();
    const t = g.sets[current]!.textures;
    textures(program, { W: t[0]!, D0: t[4]!, D1: t[5]!, D2: t[6]! });
    gl.uniform1i(program.at('tile'), tile);
    gl.uniform2f(program.at('size'), across, down);
    gl.uniform2f(program.at('pace'), secondsPerWater, secondsDamp);
    drawRects([{ x: 0, y: 0, width: across, height: down }]);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, known.byteLength, gl.STREAM_READ);
    gl.readPixels(0, 0, across, down, gl.RGBA, bytes ? gl.UNSIGNED_BYTE : gl.FLOAT, 0);
    recorder.note('measure');
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    summary = { step: steps, buffer, ready: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)! };
    gl.flush();
  }

  /** Always at the same step after asking, so the same strokes give the same picture. */
  function readSummary() {
    if (!summary) return;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, summary.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, known);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(summary.buffer);
    gl.deleteSync(summary.ready);
    lastSummaryStep = summary.step;
    summary = null;
    const perBlock = block / tile;
    const wide = Math.ceil(across / perBlock);
    for (let i = 0; i < across * down; i += 1) {
      if (known[i * 4 + 2]! <= 0) continue;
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
          touched[y * across + x] = steps;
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
    gl.bindVertexArray(brushShape);
    gl.bindBuffer(gl.ARRAY_BUFFER, brushBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, numbers, gl.STREAM_DRAW);
    // Going over the same spot in one stroke wets it once, not twice.
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    if (trial !== 'noBrush') gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, waiting.length);
    gl.disable(gl.BLEND);
    waiting = [];
  }

  function runWater(rects: Rect[]) {
    const from = g.sets[current]!;
    const to = g.sets[1 - current]!;
    g.programs.steps.forEach((program, i) => {
      into(to.passes[i]!, columns, rows);
      program.use();
      textures(program, { ...stateTextures(from), before: g.before.texture, now: g.now.texture });
      gl.uniform2f(program.at('size'), columns, rows);
      gl.uniform4fv(program.at('mixture'), mixture);
      gl.uniform4fv(program.at('grains'), paintValues.grains);
      gl.uniform4fv(program.at('stains'), paintValues.stains);
      // Dry at once: more than any cell holds.
      const pace = dryAtOnce ? 1000 : dryingSpeed / stepsPerSecond;
      gl.uniform1f(program.at('evaporate'), pace / secondsPerWater);
      gl.uniform1f(program.at('dampening'), pace / secondsDamp);
      gl.uniform1f(program.at('edge'), tuning.edge * 50);
      gl.uniform1f(program.at('soak'), soak);
      gl.uniform1ui(program.at('stepNumber'), steps);
      gl.uniform1i(program.at('lifting'), lifting ? 1 : 0);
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

  /** Moves the dry paint of one block into the finished picture. */
  function finishBlock(index: number) {
    const wide = Math.ceil(columns / block);
    const area = overlap(
      { x: (index % wide) * block, y: Math.floor(index / wide) * block, width: block, height: block },
      columns,
      rows,
    );
    if (!area) return;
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
    drawRects([pixels]);

    liftOff.use();
    textures(liftOff, { W: wet.W });
    gl.uniform2f(liftOff.at('size'), columns, rows);
    for (const set of g.sets) {
      into(set.settled, columns, rows);
      drawRects([area]);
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
    if (steps % checkEvery === 0 && trial !== 'noMeasuring') {
      readSummary();
      askSummary();
    }
    if (waiting.length > 0) recorder.note(`${lifting ? 'lift' : 'brush'} ${waiting.length}`);
    layBrush();
    const rects = wetRects();
    if (rects.length > 0) {
      if (trial !== 'noWater') {
        runWater(rects);
        current = 1 - current;
      }
      handOver(`water ${cellsIn(rects)}`);
    }
    dryAtOnce = false;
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
  }

  const busy = () =>
    stroke !== null ||
    waiting.length > 0 ||
    toFinish.length > 0 ||
    known.some((value) => value > 0) ||
    touched.some((step) => step >= lastSummaryStep);

  // --- The screen ---

  function draw(rects: Rect[] | null) {
    const { width, height } = canvas;
    const scale = view.zoom * pixelRatio;
    const program = g.programs.view;
    into(null, width, height);
    program.use();
    textures(program, {
      ...stateTextures(g.sets[current]!),
      paper: paperTexture!,
      finished: g.finished.texture,
    });
    paintUniforms(program);
    gl.uniform2f(program.at('size'), width, height);
    gl.uniform2f(program.at('canvas'), width, height);
    gl.uniform2f(program.at('middle'), view.x, view.y);
    gl.uniform2f(program.at('pageSize'), page.width, page.height);
    gl.uniform1f(program.at('scale'), scale);
    gl.uniform1f(program.at('period'), paperPeriod);
    gl.uniform3fv(program.at('desk'), deskColor);
    gl.uniform1f(program.at('relief'), 0.135 * tuning.relief);
    gl.uniform1i(program.at('wetMap'), wetMap ? 1 : 0);
    gl.uniform1f(program.at('cell'), cell);
    const whole = { x: 0, y: 0, width, height };
    if (!rects) return drawRects([whole]);
    const parts = rects.map((r) => {
      const x = (r.x * cell - page.width / 2 - view.x) * scale + width / 2;
      const y = (r.y * cell - page.height / 2 - view.y) * scale + height / 2;
      const tall = r.height * cell * scale;
      return overlap(
        { x, y: height - y - tall, width: r.width * cell * scale, height: tall },
        width,
        height,
      );
    });
    drawRects(parts.filter((part) => part !== null));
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
    if (kept.length > 0 && time >= settledAt) {
      for (const action of kept.splice(0, catchUp)) action();
    }
    if (!redrawAll && !busy()) {
      lastFrame = 0;
      if (behind > 0 || kept.length > 0) schedule(); // only to see how long the last frame takes
      return;
    }
    // After a pause, such as the app being closed, paint time goes on from where it was.
    const passed = lastFrame ? Math.min((time - lastFrame) / 1000, 0.1) : 0;
    lastFrame = time;
    owed += passed;
    // A phone that falls behind gets slower water, never a different picture.
    const most = passed > 0.022 ? 1 : 2;
    let count = Math.min(most, Math.floor(owed * stepsPerSecond + 0.05));
    if (waiting.length > 0) count = Math.max(1, count); // the mark never waits
    for (let i = 0; i < count; i += 1) takeStep();
    owed = Math.min(Math.max(0, owed - count / stepsPerSecond), 1 / stepsPerSecond);
    if (redrawAll || count > 0) {
      const rects = redrawAll ? null : wetRects();
      draw(rects);
      recorder.note(rects ? `view ${cellsIn(rects)}` : 'view all');
      recorder.close(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!, time);
      gl.flush();
    }
    redrawAll = false;
    schedule();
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
  }

  function wipe() {
    const wide = { x: 0, y: 0, width: columns, height: rows };
    for (const set of g.sets) {
      for (const pass of set.passes) {
        into(pass, columns, rows);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
      }
      into(set.water, columns, rows);
      const { blank } = g.programs;
      blank.use();
      textures(blank, { paper: paperTexture! });
      gl.uniform2f(blank.at('size'), columns, rows);
      gl.uniform1f(blank.at('period'), paperPeriod);
      gl.uniform1f(blank.at('cell'), cell);
      drawRects([wide]);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.finished.target);
    gl.clearColor(paperColor[0]!, paperColor[1]!, paperColor[2]!, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    clearStroke();
    if (summary) {
      gl.deleteBuffer(summary.buffer);
      gl.deleteSync(summary.ready);
    }
    summary = null;
    stroke = null;
    waiting = [];
    toFinish = [];
    strokeArea = null;
    steps = 0;
    lastSummaryStep = 0;
    seed = 0;
    current = 0;
    touched = new Int32Array(across * down).fill(-1);
    known = empty();
  }

  function clearStroke() {
    gl.clearColor(0, 0, 0, 0);
    for (const { target } of [g.before, g.now]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  const onLost = (event: Event) => {
    event.preventDefault();
    if (!running) return;
    running = false;
    onProblem?.(lostMessage);
  };

  /** Does it now, or keeps it until the sheet has settled and everything before it is done. */
  function whenSettled(action: () => void) {
    if (!running) return;
    if (kept.length === 0 && performance.now() >= settledAt) action();
    else {
      kept.push(action);
      schedule();
    }
  }

  function begin(brush: BrushState, first: PenSample) {
    // Anything still waiting belongs to the stroke before.
    if (waiting.length > 0) takeStep();
    clearStroke();
    seed += 1;
    mixture = new Float32Array(slots);
    const total = brush.mix.reduce((sum, { amount }) => sum + amount, 0);
    for (const { paintId, amount } of brush.mix) {
      const slot = paints.findIndex(({ id }) => id === paintId);
      if (slot >= 0 && total > 0) mixture[slot]! += amount / total;
    }
    lifting = brush.tool === 'lift';
    clearWater = brush.tool === 'water';
    soak = clearWater ? 1 : 0.35;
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
      across = Math.ceil(columns / tile);
      down = Math.ceil(rows / tile);
      g = setUp(gl, columns, rows, bytes);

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

      paperTexture = null;
      makePaper();
      wipe();
      running = true;
      settledAt = performance.now() + settle;
      refresh();
    },

    resize(width, height, ratio) {
      pixelRatio = ratio;
      const wide = Math.max(1, Math.round(width * ratio));
      const tall = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== wide) canvas.width = wide;
      if (canvas.height !== tall) canvas.height = tall;
      if (!running) return;
      // Draw at once: changing the size empties the canvas.
      draw(null);
    },

    setView(next) {
      view = { ...next };
      refresh();
    },

    beginStroke: (brush, first) => whenSettled(() => begin(brush, first)),
    addSamples: (samples) => whenSettled(() => add(samples)),
    endStroke: () => whenSettled(() => (stroke = null)),

    setDryingSpeed(multiplier) {
      dryingSpeed = multiplier;
    },
    setTuning(next) {
      Object.assign(tuning, next);
      refresh();
    },

    wetness(): WetSummary {
      let longest = 0;
      for (let i = 3; i < known.length; i += 4) longest = Math.max(longest, known[i]!);
      const anyWet = longest > 0 || touched.some((step) => step >= lastSummaryStep);
      return { anyWet, secondsUntilDry: longest / dryingSpeed };
    },

    dryNow: () =>
      whenSettled(() => {
        dryAtOnce = true;
        takeStep();
        refresh();
      }),
    showWetMap(on) {
      wetMap = on;
      refresh();
    },

    workReport: () => recorder.report(performance.now()),

    advance(count) {
      if (!running) return;
      for (let i = 0; i < count; i += 1) takeStep();
      draw(null);
    },

    inspect(): Amounts {
      const amounts = { water: 0, mostWater: 0, paint: 0, valid: true };
      const values = new Float32Array(columns * rows * 4);
      g.sets[current]!.textures.forEach((texture, index) => {
        const target = makeTarget(gl, [texture]);
        gl.readPixels(0, 0, columns, rows, gl.RGBA, gl.FLOAT, values);
        gl.deleteFramebuffer(target);
        values.forEach((value, i) => {
          if (!(value >= 0 && value <= 100)) amounts.valid = false;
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
      if (!running || resting) return;
      resting = true;
      restedAt = performance.now();
      cancelAnimationFrame(frame);
      frame = 0;
      // Wait for work already handed over, so none of it runs in the background.
      if (gl.isContextLost()) return;
      gl.finish();
      recorder.settled();
    },

    wake() {
      if (!running || !resting) return;
      resting = false;
      lastFrame = 0;
      // Left before the sheet had settled: start that over.
      if (restedAt < settledAt) settledAt = performance.now() + settle;
      // Safari does not always say that it took the graphics away.
      if (gl.isContextLost()) {
        running = false;
        onProblem?.(lostMessage);
        return;
      }
      redrawAll = true;
      schedule();
    },

    stop() {
      const wasRunning = running;
      running = false;
      cancelAnimationFrame(frame);
      canvas?.removeEventListener('webglcontextlost', onLost);
      if (wasRunning && !gl.isContextLost()) {
        // Give the memory back at once, so the next sheet does not need it twice.
        gl.finish();
        recorder.settled();
        const { sets, before, now, finished, scratch, summary: small } = g;
        for (const texture of [
          ...sets.flatMap((set) => set.textures),
          ...[before, now, finished, scratch, small].map((picture) => picture.texture),
          paperTexture,
        ]) {
          gl.deleteTexture(texture);
        }
      }
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
