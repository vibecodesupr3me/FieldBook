// The painting screen as the owner uses it: paint, fold, leave, and find everything as it was.
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startBrowser, until } from './browser';

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

const closed = { width: 466, height: 678 };
const open = { width: 951, height: 669 };
const short = { width: 951, height: 587 };
const upright = { width: 669, height: 869 };

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const pressed = async (page: Page, name: string) => (await button(page, name).getAttribute('aria-pressed')) === 'true';
/** The buttons work before the paper does. */
const ready = (page: Page) =>
  page.waitForFunction(() => document.querySelector('canvas')?.width !== 300, undefined, { timeout: 60_000 });
const undoable = (page: Page) =>
  page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('[aria-label=Undo]')!.disabled, undefined, { timeout: 60_000 });

async function start(size: typeof closed) {
  const page = await browser.open('engineModule', 'engine/index.ts');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.setViewportSize(size);
  await button(page, 'Paint').click();
  await ready(page);
  await page.waitForTimeout(700);
  return { page, errors, address: page.url() };
}

async function stroke(page: Page, y: number, x = 130) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 170, y + 20, { steps: 6 });
  await page.mouse.up();
}

/** How many units of the canvas have paint, by its color, and where. */
const paint = (page: Page) =>
  page.evaluate(() => {
    const from = document.querySelector('canvas')!;
    const small = document.createElement('canvas');
    [small.width, small.height] = [from.clientWidth, from.clientHeight];
    const context = small.getContext('2d')!;
    context.drawImage(from, 0, 0, small.width, small.height);
    const { data } = context.getImageData(0, 0, small.width, small.height);
    const found = { teal: 0, coral: 0, map: 0, y: 0 };
    let all = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [red, green, blue] = [data[i]!, data[i + 1]!, data[i + 2]!];
      if (blue - red > 130 && green < 130) found.map += 1;
      else if (blue - red > 40) found.teal += 1;
      else if (red - blue > 40) found.coral += 1;
      else continue;
      all += 1;
      found.y += Math.floor(i / 4 / small.width);
    }
    return { ...found, y: all && found.y / all };
  });
const painted = async (page: Page, color: 'teal' | 'coral' | 'map') => {
  for (const start = Date.now(); Date.now() - start < 60_000; await page.waitForTimeout(300)) {
    const now = await paint(page);
    if (now[color] > 1000) return now;
  }
  throw new Error(`No ${color} on the paper: ${JSON.stringify(await paint(page))}`);
};

describe('the painting screen', () => {
  it('keeps wet paint and the chosen paint when it is closed, left for Home, or opened in the lab', async () => {
    const { page, errors, address } = await start(closed);
    expect(await pressed(page, 'Violet')).toBe(true); // the first of a new book
    await button(page, 'Teal').click();
    await stroke(page, 200);
    const before = await painted(page, 'teal');
    await page.waitForTimeout(1000);

    // Closed fully. It opens where the person was.
    await page.goto('about:blank');
    await page.goto(address);
    await until(page, 'Your painting is back.');
    expect(Math.abs((await painted(page, 'teal')).y - before.y)).toBeLessThan(3);
    expect(await pressed(page, 'Teal')).toBe(true);

    // Home and back at once, right after a stroke, while the storage is slow.
    await page.evaluate(`import('/FieldBook/src/platform/index.ts').then(({ platform: { files } }) => {
      const { write } = files;
      files.write = (changes) => new Promise((done) => setTimeout(done, 3000)).then(() => write(changes));
      window.hurry = () => { files.write = write; };
    })`);
    await button(page, 'Coral').click();
    await stroke(page, 400);
    await undoable(page);
    await button(page, 'Home').click();
    await button(page, 'Paint').click();
    await until(page, 'Your painting is back.');
    await painted(page, 'coral');
    await painted(page, 'teal');
    expect(await pressed(page, 'Coral')).toBe(true);
    await page.evaluate('hurry()');

    // A tool is kept too. Then no paint is chosen.
    await button(page, 'Lift').click();
    await button(page, 'Home').click();
    expect(await page.locator('body').innerText()).toMatch(/Version \d+/);
    await page.getByRole('link', { name: 'Open the paint lab' }).click();
    await until(page, 'Your painting is back.');
    await painted(page, 'coral');
    const diary = await page.evaluate(() => localStorage.getItem('field-book.lab-log'));
    expect(diary).toMatch(/painting screen left; painting \d+ frames/);
    await page.goto(address);
    expect(await page.locator('h1').innerText()).toBe('Field Book'); // Home was the last screen
    await button(page, 'Paint').click();
    expect([await pressed(page, 'Lift'), await pressed(page, 'Coral')]).toEqual([true, false]);
    expect(errors).toEqual([]);
    await page.close();
  });

  it('keeps the painting, undo and the paint when the phone opens, turns and closes', async () => {
    const { page, errors } = await start(closed);
    await button(page, 'Coral').click();
    await stroke(page, 200);
    await undoable(page);
    const canvas = await page.evaluateHandle(() => document.querySelector('canvas'));
    const fromMiddle = async (height: number) => (await painted(page, 'coral')).y - height / 2;
    const before = await fromMiddle(closed.height);
    expect(await button(page, 'Wet map').count()).toBe(0);
    for (const size of [open, short, upright, closed, open]) {
      await page.setViewportSize(size);
      await page.waitForFunction(
        ({ width, height }) => {
          const { width: across, height: down } = document.querySelector('canvas')!;
          return Math.abs(across / down - width / height) < 0.01;
        },
        size,
        { timeout: 60_000 },
      );
      await page.waitForTimeout(700);
      expect(Math.abs((await fromMiddle(size.height)) - before)).toBeLessThan(3);
      expect(await pressed(page, 'Coral')).toBe(true);
      expect(await button(page, 'Undo').isEnabled()).toBe(true);
    }
    // The very same sheet, not one that was brought back.
    expect(await page.evaluate((old) => document.querySelector('canvas') === old, canvas)).toBe(true);

    // The wet map has no button on the closed phone, so it must not stay there.
    await button(page, 'Wet map').click();
    await painted(page, 'map');
    await page.setViewportSize(closed);
    await painted(page, 'coral');
    expect((await paint(page)).map).toBe(0);
    await page.setViewportSize(open);
    await painted(page, 'map');
    await button(page, 'Wet map').click();
    await painted(page, 'coral');

    await button(page, 'Undo').click();
    await page.waitForFunction(() => document.querySelector<HTMLButtonElement>('[aria-label=Undo]')!.disabled);
    await page.waitForTimeout(700);
    expect((await paint(page)).coral).toBe(0);
    await button(page, 'Redo').click();
    await painted(page, 'coral');
    expect(errors).toEqual([]);
    await page.close();
  });

  it('keeps every button large enough, apart, and off the fold, the clock strip and the bar', async () => {
    const { page } = await start(closed);
    const phone = await page.context().newCDPSession(page);
    for (const size of [closed, open, short, upright]) {
      const right = size === upright ? 0 : 84;
      await page.setViewportSize(size);
      await phone.send('Emulation.setSafeAreaInsetsOverride', { insets: { right, bottom: 34 } });
      await page.waitForTimeout(300);
      const boxes = await page.evaluate(() =>
        [...document.querySelectorAll('button')].map((button) => {
          const { left, top, right, bottom } = button.getBoundingClientRect();
          return { name: button.getAttribute('aria-label') ?? button.textContent!, left, top, right, bottom };
        }),
      );
      expect(boxes.length).toBe(size === closed ? 12 : 13);
      const wrong: string[] = [];
      for (const [i, a] of boxes.entries()) {
        if (a.right - a.left < 44 || a.bottom - a.top < 44) wrong.push(`${a.name} is small`);
        if (a.left < 0 || a.top < 0 || a.right > size.width - right || a.bottom > size.height - 34) wrong.push(`${a.name} is too far out`);
        const [from, to, fold] = size === upright ? [a.top, a.bottom, 393] : [a.left, a.right, 475.5];
        if (size !== closed && from < fold && to > fold) wrong.push(`${a.name} is on the fold`);
        for (const b of boxes.slice(i + 1)) {
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) wrong.push(`${a.name} is over ${b.name}`);
        }
      }
      expect(wrong, `${size.width} x ${size.height}`).toEqual([]);
    }
    await page.close();
  });

  it('hides the tools, brings them back with a tap of a finger, and still paints meanwhile', async () => {
    const { page } = await start(closed);
    await button(page, 'Teal').click();
    const touch = await page.context().newCDPSession(page);
    const finger = async (points: [number, number][]) => {
      const at = ([x, y]: [number, number]) => [{ id: 1, x, y }];
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(points[0]!) });
      for (const point of points.slice(1)) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(point) });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const eye = button(page, 'Hide the tools');
    await eye.click();
    await until(page, 'Tap with a finger');
    expect(await page.locator('button').count()).toBe(0);
    await finger([[250, 300]]);
    await eye.waitFor();
    await page.waitForTimeout(700);
    expect([await button(page, 'Undo').isEnabled(), (await paint(page)).teal]).toEqual([false, 0]);

    // A finger that moves paints, and the tools stay away.
    await eye.click();
    await finger([[150, 300], [200, 300], [250, 305], [300, 310]]);
    await painted(page, 'teal');
    expect(await eye.count()).toBe(0);
    // The Pencil always paints, also when it only taps. From then on a finger only taps.
    await page.evaluate(() => {
      const canvas = document.querySelector('canvas')!;
      canvas.setPointerCapture = () => {}; // refuses pointers that are not real
      for (const type of ['down', 'up']) {
        canvas.dispatchEvent(new PointerEvent(`pointer${type}`, { pointerType: 'pen', pointerId: 9, clientX: 200, clientY: 450 }));
      }
    });
    await page.waitForTimeout(500);
    expect(await eye.count()).toBe(0);
    await finger([[250, 300]]);
    await eye.waitFor();
    await undoable(page);
    for (let strokes = 0; strokes < 2; strokes += 1) await button(page, 'Undo').click();
    await page.waitForTimeout(700);
    expect(await button(page, 'Undo').isEnabled()).toBe(false);
    await page.close();
  });

  it('brings the painting back when the graphics are lost, and asks when that goes on', async () => {
    const { page, errors } = await start(closed);
    await button(page, 'Teal').click();
    await stroke(page, 300);
    await painted(page, 'teal');
    const lose = async () => {
      const before = await page.evaluateHandle(() => document.querySelector('canvas'));
      await page.evaluate(() =>
        document.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext(),
      );
      return before;
    };
    for (let i = 0; i < 2; i += 1) {
      const before = await lose();
      await page.waitForFunction((old) => document.querySelector('canvas') !== old, before);
      await until(page, 'Your painting is back.');
      await painted(page, 'teal');
    }
    await lose();
    const card = page.getByRole('alert');
    await card.waitFor();
    expect(await card.innerText()).toContain('Your painting is stored on the phone.');
    await button(page, 'Bring my painting back').click();
    await until(page, 'Your painting is back.');
    await painted(page, 'teal');
    expect([await card.count(), await pressed(page, 'Teal')]).toEqual([0, true]);
    expect(errors).toEqual([]);
    await page.close();
  });

  it('says so while the phone cannot store the painting, and stops when it can again', async () => {
    const { page } = await start(closed);
    await page.evaluate(() => {
      const { put } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.put = () => {
        throw new DOMException('full', 'QuotaExceededError');
      };
      Object.assign(window, { makeRoom: () => (IDBObjectStore.prototype.put = put) });
    });
    await stroke(page, 300);
    await until(page, 'Your last strokes are not saved.');
    await page.evaluate('makeRoom()');
    await page.waitForFunction(() => !document.querySelector('[role=status]'), undefined, { timeout: 60_000 });
    await page.close();
  });
});
