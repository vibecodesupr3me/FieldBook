// Copies a painting off the graphics chip while it is wet, and compares every number.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CopyReceiver, Piece } from '../src/engine';
import { startBrowser } from './browser';

declare global {
  interface Window {
    filesModule: typeof import('../src/platform/web/files');
    /** All numbers of a texture that the engine made, by the order it made them in. */
    whole(canvas: HTMLCanvasElement, texture: number, width: number, height: number): Float32Array;
  }
}

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

async function openPage() {
  const page = await browser.open('engineModule', 'engine/index.ts');
  await page.evaluate(() => {
    const proto = WebGL2RenderingContext.prototype;
    const made: WebGLTexture[] = [];
    const { createTexture } = proto;
    proto.createTexture = function () {
      const texture = createTexture.call(this);
      made.push(texture);
      return texture;
    };
    window.whole = (canvas, texture, width, height) => {
      const gl = canvas.getContext('webgl2')!;
      const target = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made[texture]!, 0);
      const numbers = new Float32Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.FLOAT, numbers);
      gl.deleteFramebuffer(target);
      return numbers;
    };
  });
  return page;
}

describe('copying a painting', () => {
  it.each([
    ['half numbers', false],
    ['whole numbers, where half ones cannot be read', true],
  ])('gives back every number of the wet and the dry picture, as %s', async (_, noHalf) => {
    const page = await openPage();
    const result = await page.evaluate(async (noHalf) => {
      const proto = WebGL2RenderingContext.prototype;
      if (noHalf) {
        const { getParameter } = proto;
        proto.getParameter = function (name: number) {
          return name === this.IMPLEMENTATION_COLOR_READ_TYPE ? this.FLOAT : getParameter.call(this, name);
        };
      }
      // Not a whole number of pieces each way, and the first stroke wets only part of some.
      const [width, height, detail] = [170, 120, 3];
      const canvas = document.createElement('canvas');
      const picture = 16; // the texture after two sets of seven, `before` and `now`
      const wide = Math.ceil(width / 64);
      const half = (value: number) => {
        const exponent = (value >> 10) & 31;
        const rest = value & 1023;
        return (value & 32768 ? -1 : 1) * (exponent ? 2 ** (exponent - 15) * (1 + rest / 1024) : 2 ** -14 * (rest / 1024));
      };
      /** Puts a piece into a whole layer of numbers. */
      const paste = (into: Float32Array, index: number, size: number, part: Piece['parts'][number]) => {
        const x = (index % wide) * 64 * size;
        const y = Math.floor(index / wide) * 64 * size;
        const across = Math.min(64 * size, width * size - x);
        const down = Math.min(64 * size, height * size - y);
        for (let row = 0; row < down; row += 1) {
          for (let i = 0; i < across * 4; i += 1) {
            const value = part ? part[row * across * 4 + i]! : 0;
            into[((y + row) * width * size + x) * 4 + i] = part instanceof Uint16Array ? half(value) : value;
          }
        }
      };

      const read = (texture: number) => window.whole(canvas, texture, width, height);
      let blank: Float32Array;
      let truth: Float32Array[][] = [];
      let wet: Float32Array[] = [];
      let dryTruth: Float32Array = new Float32Array();
      let listed: Pick<Piece, 'layer' | 'index' | 'version'>[] = [];
      const steps: number[] = [];
      const gaps: number[] = []; // steps before each copy that has wet paint
      const wrong: string[] = [];
      let copies = 0;
      let undone = false;
      let given = 0; // dry pieces that were handed over
      const kept = new Map<string, Piece['parts'][number]>();
      const bare = new Float32Array(width * height * detail * detail * 4);
      let finished = bare;
      const receiver: CopyReceiver = {
        did({ kind }) {
          if (kind === 'jump') undone = true;
        },
        begin({ state, pieces }) {
          const wetOnes = pieces.some(({ layer }) => layer === 'wet');
          if (wetOnes && !undone) gaps.push(state.steps - (steps.at(-1) ?? -300));
          undone = false;
          steps.push(state.steps);
          listed = [...pieces];
          dryTruth = window.whole(canvas, picture, width * detail, height * detail);
          truth = [0, 7].map((first) => Array.from({ length: 7 }, (_, i) => read(first + i)));
          // Where no piece comes, the layer is blank: dry paper that knows its height.
          wet = Array.from({ length: 7 }, (_, i) => (i === 0 ? blank.slice() : new Float32Array(blank.length)));
        },
        has: (index, version) => kept.has(`${index}/${version}`),
        async keep({ layer, index, version, parts }) {
          if (layer === 'wet') return parts.forEach((part, i) => paste(wet[i]!, index, 1, part));
          given += 1;
          if (kept.has(`${index}/${version}`)) wrong.push(`${index}/${version} came twice`);
          kept.set(`${index}/${version}`, parts[0]!);
        },
        async end() {
          copies += 1;
          // Also what was kept by copies before: together it is the finished picture of that moment.
          finished = bare.slice();
          for (const { layer, index, version } of listed) {
            if (layer === 'dry') paste(finished, index, detail, kept.get(`${index}/${version}`)!);
          }
          if (dryTruth.some((value, i) => value !== finished[i])) wrong.push(`dry at ${steps.at(-1)}`);
          const same = truth.some((set) =>
            set.every((texture, i) => texture.every((value, n) => value === wet[i]![n])),
          );
          if (!same) wrong.push(`wet at ${steps.at(-1)}`);
        },
      };
      const engine = window.engineModule.createEngine({ auto: false, copyTo: receiver });
      await engine.start(canvas, { width, height, paper: 'cold' });
      engine.resize(width, height, 1);
      blank = read(0);
      const paper = window.whole(canvas, picture, width * detail, height * detail).slice(0, 4);
      for (let i = 0; i < bare.length; i += 1) bare[i] = paper[i % 4]!;

      const stroke = (paintId: string, y: number) => {
        const at = (x: number) => ({ x, y, tilt: 0.8, azimuth: 0, speed: 200, time: 0 });
        engine.beginStroke({ tool: 'brush', size: 50, mix: [{ paintId, amount: 1 }], water: 0.8, load: 0.6 }, at(-70));
        engine.addSamples([at(70)]);
        engine.advance(1);
        engine.endStroke();
      };
      const run = async (turns: number, steps: number) => {
        for (let i = 0; i < turns; i += 1) {
          engine.advance(steps); // the paint moves on while it is being read
          window.whole(canvas, 0, 1, 1); // waits until the chip is done; `finish` does not in Chrome
          await new Promise((resolve) => setTimeout(resolve, 0));
        }
      };
      stroke('teal', -40);
      await run(60, 6);
      stroke('rose', 10);
      engine.setDryingSpeed(8); // dry before the lifting starts
      await run(150, 6);
      const wetCopies = copies;
      // Starts beside the page. A copy is due by the time the Pencil reaches it, so that
      // comes right after the lifting, before anything else marks those places as changed.
      const lift = (x: number) => ({ x, y: -40, tilt: 1, azimuth: 0, speed: 0, time: 0 });
      engine.beginStroke({ tool: 'lift', size: 40, mix: [], water: 0, load: 0 }, lift(-160));
      engine.advance(310);
      engine.addSamples([lift(50)]);
      engine.advance(1);
      engine.endStroke();
      await run(60, 6);
      await run(80, 0); // all dry: the last copy is made without any more steps
      // Back while a copy is on its way: another one starts at once, with little to hand over.
      engine.setDryingSpeed(1);
      stroke('indigo', 0);
      stroke('coral', 30);
      const earlier = steps.length;
      for (let i = 0; i < 400 && steps.length === earlier; i += 1) await run(1, 1);
      const before = { copies, given, begun: steps.length };
      const wasBusy = copies < steps.length;
      engine.undo();
      await run(20, 0);
      const undo = { copies: copies - before.copies, given: given - before.given, begun: steps.length - before.begun, wasBusy };
      engine.redo();
      await run(60, 0);
      engine.dryNow();
      await run(40, 6);
      await run(80, 0);
      const now = window.whole(canvas, picture, width * detail, height * detail);
      const last = steps.at(-1);
      const all = copies;
      await run(30, 0);
      return {
        wetCopies,
        wrong,
        undo,
        dryPictureSame: now.every((value, i) => value === finished[i]),
        painted: now.some((value, i) => value !== paper[i % 4]),
        gaps,
        stopped: copies === all && steps.at(-1) === last,
      };
    }, noHalf);
    expect(result).toMatchObject({
      wrong: [], dryPictureSame: true, painted: true, stopped: true, undo: { copies: 1, given: 0, begun: 1, wasBusy: true },
    });
    expect(result.wetCopies).toBeGreaterThanOrEqual(3);
    // While anything is wet, never two copies within five seconds of paint time.
    expect(Math.min(...result.gaps)).toBeGreaterThanOrEqual(300);
    await page.close();
  });

  it('reads nothing during a stroke, never more than one small piece a frame, and stops when dry', async () => {
    const page = await openPage();
    const result = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>;
      let painting = false;
      let during = 0;
      let bytes = 0;
      const frames = new Map<unknown, number>();
      const spy = (name: string, look: (...args: never[]) => void) => {
        const original = proto[name] as (...args: unknown[]) => unknown;
        proto[name] = function (...args: unknown[]) {
          if (painting) during += 1;
          look(...(args as never[]));
          return original.apply(this, args);
        };
      };
      spy('getBufferSubData', () => {});
      spy('readPixels', (_x: number, _y: number, width: number, height: number) => {
        const now = document.timeline.currentTime;
        frames.set(now, (frames.get(now) ?? 0) + width * height * 8);
        bytes += width * height * 8;
      });
      let copies = 0;
      const engine = window.engineModule.createEngine({
        copyTo: { did() {}, begin() {}, has: () => false, keep: async () => {}, end: async () => void (copies += 1) },
      });
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      await engine.start(document.createElement('canvas'), { width: 160, height: 128, paper: 'cold' });
      engine.resize(160, 128, 1);
      engine.setDryingSpeed(12);
      const until = async (done: () => boolean) => {
        // By the clock, because a slow computer gets less paint time done in a frame.
        const start = performance.now();
        while (!done() && performance.now() - start < 100_000) await frame();
      };
      for (let i = 0; i < 4; i += 1) {
        const at = (x: number) => ({ x, y: i * 20 - 30, tilt: 0.7, azimuth: 0, speed: 200, time: 0 });
        painting = true;
        engine.beginStroke({ tool: 'brush', size: 30, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 }, at(-40));
        for (let n = 1; n <= 20; n += 1) {
          engine.addSamples([at(-40 + n * 4)]);
          await frame();
        }
        engine.endStroke();
        painting = false;
        for (let n = 0; n < 12; n += 1) await frame();
      }
      await until(() => !engine.wetness().anyWet && copies >= 2);
      let last = -1;
      let calm = 0;
      await until(() => {
        calm = frames.size === last ? calm + 1 : 0;
        last = frames.size;
        return calm > 60;
      });
      return { during, copies, bytes, most: Math.max(...frames.values()), calm };
    });
    expect(result.during).toBe(0);
    expect(result.copies).toBeGreaterThan(1);
    expect(result.bytes).toBeGreaterThan(0);
    // One piece: 192 by 192 pixels of the finished picture, or seven textures of 64 by 64.
    expect(result.most).toBeLessThanOrEqual(192 * 192 * 8);
    expect(result.calm).toBeGreaterThan(60);
    await page.close();
  });

  it('does not change the picture', async () => {
    const page = await openPage();
    const same = await page.evaluate(async () => {
      const pictures: string[] = [];
      let pieces = 0;
      const receiver: CopyReceiver = {
        did() {}, begin() {}, has: () => false, keep: async () => void (pieces += 1), end: async () => {},
      };
      for (const copyTo of [undefined, receiver]) {
        const canvas = document.createElement('canvas');
        const engine = window.engineModule.createEngine({ auto: false, copyTo });
        await engine.start(canvas, { width: 160, height: 128, paper: 'cold' });
        engine.resize(160, 128, 1);
        for (const paintId of ['teal', 'yellow']) {
          const at = (x: number) => ({ x, y: x / 2, tilt: 0.8, azimuth: 0, speed: 200, time: 0 });
          engine.beginStroke({ tool: 'brush', size: 50, mix: [{ paintId, amount: 1 }], water: 0.8, load: 0.6 }, at(-40));
          engine.addSamples([at(40)]);
          engine.advance(1);
          engine.endStroke();
          for (let i = 0; i < 20; i += 1) {
            engine.advance(5);
            canvas.toDataURL(); // waits for the chip, so pieces keep coming
            await new Promise((resolve) => setTimeout(resolve, 0));
          }
        }
        pictures.push(canvas.toDataURL());
        engine.stop();
      }
      return { pieces, same: pictures[0] === pictures[1] };
    });
    expect(same.pieces).toBeGreaterThan(5);
    expect(same.same).toBe(true);
    await page.close();
  });

  it('gives back the memory it uses', async () => {
    const page = await openPage();
    const left = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype as unknown as Record<string, unknown>;
      const count = { Texture: 0, Sync: 0 };
      const spy = (name: string, kind: keyof typeof count, change: number) => {
        const original = proto[name] as (...args: unknown[]) => unknown;
        proto[name] = function (...args: unknown[]) {
          count[kind] += change;
          return original.apply(this, args);
        };
      };
      spy('createTexture', 'Texture', 1);
      spy('deleteTexture', 'Texture', -1);
      spy('fenceSync', 'Sync', 1);
      spy('deleteSync', 'Sync', -1);
      let pieces = 0;
      const engine = window.engineModule.createEngine({
        auto: false,
        copyTo: { did() {}, begin() {}, has: () => false, keep: async () => void (pieces += 1), end: async () => {} },
      });
      const canvas = document.createElement('canvas');
      await engine.start(canvas, { width: 160, height: 128, paper: 'cold' });
      const at = { x: 0, y: 0, tilt: 1, azimuth: 0, speed: 0, time: 0 };
      engine.beginStroke({ tool: 'brush', size: 60, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 }, at);
      engine.endStroke();
      for (const start = performance.now(); pieces < 3 && performance.now() - start < 60_000; ) {
        engine.advance(1);
        canvas.toDataURL(); // waits for the chip
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      engine.stop();
      return { ...count, pieces };
    });
    expect(left).toMatchObject({ Texture: 0, Sync: 0 });
    expect(left.pieces).toBeGreaterThan(0);
    await page.close();
  });
});

describe('the storage in a browser', () => {
  it('keeps pieces after the page is closed, all or nothing, and forgets what it is told to', async () => {
    const page = await browser.open('filesModule', 'platform/web/files.ts');
    await page.evaluate(async () => {
      const { files } = window.filesModule;
      await files.write(new Map<string, unknown>([
        ['copy/a/1', { parts: [new Uint16Array([1, 2, 65535]), null] }],
        ['copy/a/2', 'two'],
        ['other', 'three'],
      ]));
      // A function cannot be stored, so nothing of this may arrive.
      const mixed = new Map<string, unknown>([['copy/a/3', 'half'], ['copy/a/4', () => {}]]);
      await files.write(mixed).catch(() => {});
    });
    await page.reload();
    await page.evaluate(
      `import('/FieldBook/src/platform/web/files.ts').then((module) => { window.filesModule = module; })`,
    );
    const result = await page.evaluate(async () => {
      const { files } = window.filesModule;
      const names = await files.names('copy/');
      const piece = (await files.read('copy/a/1')) as { parts: (Uint16Array | null)[] };
      await files.write(new Map([['copy/a/1', null]]));
      return {
        names,
        numbers: [...piece.parts[0]!],
        half: piece.parts[0] instanceof Uint16Array,
        after: await files.names(''),
        missing: (await files.read('copy/a/1')) === undefined,
      };
    });
    expect(result).toEqual({
      names: ['copy/a/1', 'copy/a/2'],
      numbers: [1, 2, 65535],
      half: true,
      after: ['copy/a/2', 'other'],
      missing: true,
    });
    await page.close();
  });

  it('connects again when iOS has cut the connection', async () => {
    const page = await browser.open('filesModule', 'platform/web/files.ts');
    const back = await page.evaluate(async () => {
      const { files } = window.filesModule;
      const connections: IDBDatabase[] = [];
      const { transaction } = IDBDatabase.prototype;
      IDBDatabase.prototype.transaction = function (...args) {
        connections.push(this);
        return transaction.apply(this, args);
      };
      await files.write(new Map([['a', 'before']]));
      connections[0]!.close();
      await files.write(new Map([['b', 'after']]));
      return files.read('b');
    });
    expect(back).toBe('after');
    await page.close();
  });
});
