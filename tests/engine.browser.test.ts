// Runs the real engine in a real browser, with graphics done in software.
import { existsSync } from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer, type ViteDevServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WatercolorEngine } from '../src/engine';

declare global {
  interface Window {
    engineModule: typeof import('../src/engine');
    engine: WatercolorEngine;
    picture(): string;
    stroke(paintId: string, from: [number, number], to: [number, number]): void;
  }
}

const installed = '/opt/pw-browsers/chromium';
let server: ViteDevServer;
let browser: Browser;

beforeAll(async () => {
  server = await createServer({ server: { port: 0, host: '127.0.0.1' }, logLevel: 'error' });
  await server.listen();
  browser = await chromium.launch({
    ...(existsSync(installed) ? { executablePath: installed } : { channel: 'chrome' }),
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
}, 60_000);

afterAll(async () => {
  await browser?.close();
  await server?.close();
});

async function openEngine(drawBuffers?: number): Promise<Page> {
  const page = await browser.newPage();
  const { port } = server.httpServer!.address() as { port: number };
  await page.goto(`http://127.0.0.1:${port}/FieldBook/index.html`);
  // As text, because Vitest rewrites imports it can see.
  await page.evaluate(
    `import('/FieldBook/src/engine/index.ts').then((module) => { window.engineModule = module; })`,
  );
  await page.evaluate(async (limit) => {
    if (limit) {
      const proto = WebGL2RenderingContext.prototype;
      const original = proto.getParameter;
      proto.getParameter = function (name: number) {
        return name === this.MAX_DRAW_BUFFERS ? limit : original.call(this, name);
      };
    }
    const { createEngine } = window.engineModule;
    const canvas = document.createElement('canvas');
    const engine = createEngine({ auto: false });
    await engine.start(canvas, { width: 160, height: 128, paper: 'cold' });
    engine.resize(160, 128, 1);
    window.engine = engine;
    window.picture = () => canvas.toDataURL();
    window.stroke = (paintId, [x, y], [toX, toY]) => {
      const mix = paintId ? [{ paintId, amount: 1 }] : [];
      const at = (t: number) => ({
        x: x + (toX - x) * t, y: y + (toY - y) * t, tilt: 0.8, azimuth: 0, speed: 200, time: 0,
      });
      engine.beginStroke(
        { tool: paintId ? 'brush' : 'water', size: 50, mix, water: 0.8, load: 0.6 },
        at(0),
      );
      for (let i = 1; i <= 10; i += 1) {
        engine.addSamples([at(i / 10)]);
        engine.advance(1);
      }
      engine.endStroke();
    };
  }, drawBuffers);
  return page;
}

const paintSomething = () => {
  window.stroke('teal', [-40, -20], [40, -10]);
  window.stroke('yellow', [-10, -40], [10, 40]);
  window.engine.advance(200);
  return window.picture();
};

describe('the engine in a browser', () => {
  it('neither makes nor loses paint while it flows, and stays within limits', async () => {
    const page = await openEngine();
    await page.evaluate(paintSomething);
    const before = await page.evaluate(() => window.engine.inspect());
    await page.evaluate(() => window.engine.advance(600));
    const after = await page.evaluate(() => window.engine.inspect());
    expect(before.paint).toBeGreaterThan(1000);
    expect(Math.abs(after.paint / before.paint - 1)).toBeLessThan(0.01);
    expect(after.water).toBeLessThan(before.water);
    expect(before.mostWater).toBeLessThanOrEqual(4);
    expect(before.valid && after.valid).toBe(true);
    await page.close();
  }, 60_000);

  it('gives the same picture for the same strokes, on simpler graphics chips too', async () => {
    const pages = await Promise.all([openEngine(), openEngine(4)]);
    const [one, two] = await Promise.all(pages.map((page) => page.evaluate(paintSomething)));
    // Not toBe: a failure would print the whole picture.
    expect(two === one).toBe(true);
    await pages[0]!.evaluate(() => window.engine.clear());
    const again = await pages[0]!.evaluate(paintSomething);
    expect(again === one).toBe(true);
    await Promise.all(pages.map((page) => page.close()));
  }, 60_000);

  it('dries completely, keeps the picture and leaves nothing on the wet layer', async () => {
    const page = await openEngine();
    const result = await page.evaluate((paint) => {
      const blank = window.picture();
      window.engine.setDryingSpeed(8);
      new Function(`(${paint})()`)();
      window.engine.advance(900);
      const picture = window.picture();
      const amounts = window.engine.inspect();
      const wet = window.engine.wetness().anyWet;
      window.engine.advance(60);
      return { amounts, wet, changed: picture !== blank, still: window.picture() === picture };
    }, paintSomething.toString());
    expect(result).toMatchObject({ wet: false, changed: true, still: true });
    expect(result.amounts).toMatchObject({ water: 0, paint: 0, valid: true });
    await page.close();
  }, 60_000);

  it('dries at once when told to, and lifting takes paint off dry paper', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const { engine } = window;
      const brightness = async () => {
        const image = new Image();
        image.src = window.picture();
        await image.decode();
        const canvas = document.createElement('canvas');
        const context = canvas.getContext('2d')!;
        context.drawImage(image, 0, 0);
        const [r, g, b] = context.getImageData(80, 64, 1, 1).data;
        return r! + g! + b!;
      };
      const paper = await brightness();
      window.stroke('indigo', [-40, 0], [40, 0]);
      engine.dryNow();
      engine.advance(70);
      const wet = engine.wetness().anyWet;
      const painted = await brightness();
      const at = (y: number) => ({ x: 0, y, tilt: 1, azimuth: 0, speed: 200, time: 0 });
      engine.beginStroke({ tool: 'lift', size: 40, mix: [], water: 0, load: 0 }, at(-20));
      engine.addSamples([at(20)]);
      engine.advance(1);
      engine.endStroke();
      const lifted = await brightness();
      const { valid } = engine.inspect();
      return { paper, wet, painted, lifted, valid };
    });
    expect(result.wet).toBe(false);
    expect(result.valid).toBe(true);
    expect(result.painted).toBeLessThan(result.paper - 200);
    expect(result.lifted).toBeGreaterThan(result.painted + 80);
    expect(result.lifted).toBeLessThan(result.paper);
    await page.close();
  }, 60_000);

  it('shows the wet map without touching the painting', async () => {
    const page = await openEngine();
    const same = await page.evaluate(() => {
      window.stroke('teal', [-40, 0], [40, 0]);
      const before = window.picture();
      window.engine.showWetMap(true);
      window.engine.advance(0);
      const map = window.picture();
      window.engine.showWetMap(false);
      window.engine.advance(0);
      return { differs: map !== before, back: window.picture() === before };
    });
    expect(same).toEqual({ differs: true, back: true });
    await page.close();
  }, 60_000);

  it.each([
    ['in one go', undefined],
    ['in two halves', 4],
  ])('takes at most two steps in a frame, drawing each %s', async (_, drawBuffers) => {
    const page = await openEngine(drawBuffers);
    const steps = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype;
      // Which steps ran in each frame. A step drawn in two halves sets its number twice.
      const frames = new Map<unknown, Set<number>>();
      const original = proto.uniform1ui;
      proto.uniform1ui = function (place, step) {
        const now = document.timeline.currentTime;
        frames.set(now, (frames.get(now) ?? new Set()).add(step));
        return original.call(this, place, step);
      };
      const engine = window.engineModule.createEngine();
      await engine.start(document.createElement('canvas'), { width: 160, height: 128, paper: 'cold' });
      engine.resize(160, 128, 1);
      engine.beginStroke(
        { tool: 'brush', size: 60, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 },
        { x: 0, y: 0, tilt: 1, azimuth: 0, speed: 0, time: 0 },
      );
      engine.endStroke();
      // The engine waits while the graphics chip is behind, so go on until enough has happened.
      const done = () => [...frames.values()].reduce((sum, steps) => sum + steps.size, 0) >= 20;
      for (let i = 0; i < 1200 && !(i >= 30 && done()); i += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (i % 10 === 0) {
          const start = performance.now();
          while (performance.now() - start < 120); // the page is stuck for a while
        }
      }
      engine.stop();
      const counts = [...frames.values()].map((steps) => steps.size);
      return { most: Math.max(...counts), total: counts.reduce((a, b) => a + b, 0) };
    });
    expect(steps.total).toBeGreaterThan(5);
    expect(steps.most).toBeLessThanOrEqual(2);
    await page.close();
  }, 60_000);

  it('leaves the graphics alone in the background, and keeps the wet painting', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype;
      const order: string[] = [];
      for (const name of ['drawArraysInstanced', 'finish'] as const) {
        const original = proto[name] as (...args: unknown[]) => void;
        (proto as unknown as Record<string, unknown>)[name] = function (...args: unknown[]) {
          order.push(name);
          return original.apply(this, args);
        };
      }
      const frames = async (count: number) => {
        for (let i = 0; i < count; i += 1) await new Promise((r) => requestAnimationFrame(r));
      };
      const problems: string[] = [];
      const engine = window.engineModule.createEngine({ onProblem: (text) => problems.push(text) });
      const canvas = document.createElement('canvas');
      await engine.start(canvas, { width: 160, height: 128, paper: 'cold' });
      engine.resize(160, 128, 1);
      engine.beginStroke(
        { tool: 'brush', size: 60, mix: [{ paintId: 'teal', amount: 1 }], water: 1, load: 1 },
        { x: 0, y: 0, tilt: 1, azimuth: 0, speed: 0, time: 0 },
      );
      engine.endStroke();
      await frames(40);
      engine.rest();
      const last = order.at(-1);
      const before = order.length;
      await frames(20);
      const during = order.length - before;
      const wet = engine.wetness().anyWet;
      engine.wake();
      await frames(20);
      const after = order.length - before;
      // The graphics vanish in the background without a word.
      engine.rest();
      proto.isContextLost = () => true;
      engine.wake();
      return { last, during, wet, after, problems: problems.length };
    });
    expect(result).toMatchObject({ last: 'finish', during: 0, wet: true, problems: 1 });
    expect(result.after).toBeGreaterThan(0);
    await page.close();
  }, 60_000);

  it('asks for the graphics with the power setting it was given', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const asked: unknown[] = [];
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
        asked.push((args[1] as WebGLContextAttributes | undefined)?.powerPreference);
        return (original as (...a: unknown[]) => unknown).apply(this, args);
      } as typeof original;
      for (const power of [undefined, 'low-power', 'high-performance'] as const) {
        const engine = window.engineModule.createEngine({ power });
        await engine.start(document.createElement('canvas'), { width: 64, height: 64, paper: 'cold' });
        engine.stop();
      }
      return asked;
    });
    expect(result).toEqual(['default', 'low-power', 'high-performance']);
    await page.close();
  }, 60_000);

  it('changes the paper on a new texture, never on one in use, and keeps none behind', async () => {
    const page = await openEngine();
    const result = await page.evaluate(async () => {
      const proto = WebGL2RenderingContext.prototype;
      const copied: unknown[] = [];
      let textures = 0;
      let targets = 0;
      const { generateMipmap, createTexture, deleteTexture, createFramebuffer, deleteFramebuffer } = proto;
      proto.generateMipmap = function (kind) {
        copied.push(this.getParameter(this.TEXTURE_BINDING_2D));
        return generateMipmap.call(this, kind);
      };
      proto.createTexture = function () {
        textures += 1;
        return createTexture.call(this);
      };
      proto.deleteTexture = function (texture) {
        textures -= 1;
        return deleteTexture.call(this, texture);
      };
      proto.createFramebuffer = function () {
        targets += 1;
        return createFramebuffer.call(this);
      };
      proto.deleteFramebuffer = function (target) {
        targets -= 1;
        return deleteFramebuffer.call(this, target);
      };
      const stages: string[] = [];
      const make = async (paper: 'cold' | 'rough', onStage?: (stage: string) => void) => {
        const canvas = document.createElement('canvas');
        const engine = window.engineModule.createEngine({ auto: false, onStage });
        await engine.start(canvas, { width: 160, height: 128, paper });
        engine.resize(160, 128, 1);
        return { canvas, engine };
      };
      const changed = await make('cold', (stage) => stages.push(stage));
      const before = [textures, targets];
      for (const paper of ['rough', 'smooth', 'cold', 'rough'] as const) changed.engine.clear(paper);
      const after = [textures, targets];
      const picture = changed.canvas.toDataURL();
      const fresh = await make('rough');
      return {
        different: new Set(copied).size === copied.length,
        before,
        after,
        stages: [...new Set(stages)],
        same: picture === fresh.canvas.toDataURL(),
      };
    });
    expect(result.different).toBe(true);
    expect(result.after).toEqual(result.before);
    expect(result.stages).toEqual(['drawn ok', 'smaller copies ok', 'new sheet ok', 'shown ok']);
    expect(result.same).toBe(true);
    await page.close();
  }, 60_000);
});
