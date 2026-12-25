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
const closedShort = { width: 466, height: 596 };
const open = { width: 951, height: 669 };
const short = { width: 951, height: 587 };
const upright = { width: 669, height: 869 };

/** On the screen that is in front: below the paint box, the painting stays open. */
const button = (page: Page, name: string) =>
  page.locator('main:not([inert])').getByRole('button', { name, exact: true });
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
  await button(page, 'Just paint').click();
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
    await button(page, 'Keep painting').click();
    await until(page, 'Your painting is back.');
    await painted(page, 'coral');
    await painted(page, 'teal');
    expect(await pressed(page, 'Coral')).toBe(true);
    await page.evaluate('hurry()');

    // A tool is kept too. Then no paint is chosen.
    await button(page, 'Lift').click();
    await button(page, 'Home').click();
    await page.locator('h1').waitFor(); // once the picture for the month is made
    expect(await page.locator('body').innerText()).toMatch(/Version \d+/);
    await page.getByRole('link', { name: 'Open the paint lab' }).click();
    await until(page, 'Your painting is back.');
    await painted(page, 'coral');
    const diary = await page.evaluate(() => localStorage.getItem('field-book.lab-log'));
    expect(diary).toMatch(/painting screen left; painting \d+ frames/);
    await page.goto(address);
    expect(await page.locator('h1').innerText()).toBe('Field Book'); // Home was the last screen
    await button(page, 'Keep painting').click();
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
    /** What can be tapped or read on the screen that is in front, and which rules it breaks. */
    const wrong = async (size: typeof closed, count: number) => {
      const right = size === upright ? 0 : 84;
      await page.setViewportSize(size);
      await phone.send('Emulation.setSafeAreaInsetsOverride', { insets: { right, bottom: 34 } });
      await page.waitForTimeout(300);
      const boxes = await page.evaluate(() =>
        [...document.querySelectorAll('main:not([inert]) :is(button, p, h1, h2, b)')]
          .filter((each) => each.getClientRects().length > 0)
          .map((each) => {
            const { left, top, right, bottom } = each.getBoundingClientRect();
            const name = each.getAttribute('aria-label') ?? each.textContent!;
            return { name, button: each.tagName === 'BUTTON', left, top, right, bottom };
          }),
      );
      expect(boxes.filter(({ button }) => button).length, `${size.width} x ${size.height}`).toBe(count);
      const found: string[] = [];
      for (const [i, a] of boxes.entries()) {
        if (a.button && (a.right - a.left < 44 || a.bottom - a.top < 44)) found.push(`${a.name} is small`);
        if (a.left < 0 || a.top < 0 || a.right > size.width - right || a.bottom > size.height - 34) found.push(`${a.name} is too far out`);
        // Upright, the strip at the top is not part of the page, so the fold is counted from the bottom.
        const [from, to, fold] = size === upright ? [a.top, a.bottom, size.height - 475.5] : [a.left, a.right, 475.5];
        if (size !== closed && size !== closedShort && from < fold && to > fold) found.push(`${a.name} is on the fold`);
        for (const b of boxes.slice(i + 1)) {
          if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom) found.push(`${a.name} is over ${b.name}`);
        }
      }
      return found.map((what) => `${size.width} x ${size.height}: ${what}`);
    };
    const sizes = [closed, closedShort, open, short, upright];
    const wide = (size: typeof closed) => (size.width > 560 ? 1 : 0); // Wet map
    const found: string[] = [];
    for (const size of sizes) found.push(...(await wrong(size, 14 + wide(size))));
    await button(page, 'Add a paint').click();
    for (const size of sizes) found.push(...(await wrong(size, 5 + 12 + 2)));
    for (const name of ['Rose', 'Ochre', 'Umber', 'Grey']) await button(page, name).click();
    for (const size of sizes) found.push(...(await wrong(size, 9 + 12 + 2)));
    await button(page, 'Done').click();
    for (const size of sizes) found.push(...(await wrong(size, 18 + wide(size))));
    expect(found).toEqual([]);
    await page.close();
  });

  it('leaves only a faint eye on the paper, which brings the tools back', async () => {
    const { page } = await start(closed);
    await button(page, 'Teal').click();
    await button(page, 'Hide the tools').click();
    const eye = button(page, 'Show the tools');
    expect(await eye.evaluate((each) => Number(getComputedStyle(each).opacity))).toBeLessThan(0.4);
    const before = (await eye.boundingBox())!;
    expect(await page.getByRole('button').count()).toBe(1);
    // Paint goes where the tools were: over the paints, Undo and Brush.
    await stroke(page, 300, 40);
    await stroke(page, 30, before.x + 48 + 8 + 24);
    await stroke(page, 610, 150);
    await painted(page, 'teal');
    expect(await eye.boundingBox()).toEqual(before);
    await eye.click();
    await undoable(page);
    for (let strokes = 0; strokes < 3; strokes += 1) await button(page, 'Undo').click();
    expect(await button(page, 'Undo').isEnabled()).toBe(false); // the eye itself left no paint
    expect(await pressed(page, 'Teal')).toBe(true);
    await page.close();
  });

  it('changes the paints without losing the painting, and keeps them', async () => {
    const { page, errors, address } = await start(closed);
    const names = () =>
      page.locator('.paint-tray button').evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')).join(' '));
    expect(await names()).toBe('Violet Coral Yellow Indigo Teal Add a paint');
    await button(page, 'Coral').click();
    await stroke(page, 200);
    await undoable(page);
    const canvas = await page.evaluateHandle(() => document.querySelector('canvas'));

    await button(page, 'Add a paint').click();
    await until(page, 'Tap a paint to add it.', '.box [role=status]');
    expect(await page.locator('.box-count').innerText()).toBe('5 of 9');
    await button(page, 'Rose').click();
    await button(page, 'Take out Violet').click();
    await button(page, 'Yellow').click(); // the other way to take one out
    await page.setViewportSize(open); // opened while choosing
    expect(await page.locator('.box-count').innerText()).toBe('4 of 9');
    await button(page, 'Done').click();
    expect(await names()).toBe('Coral Indigo Teal Rose Add a paint');
    expect(await pressed(page, 'Coral')).toBe(true);
    expect(await button(page, 'Undo').isEnabled()).toBe(true);
    expect(await page.evaluate((old) => document.querySelector('canvas') === old, canvas)).toBe(true);
    await painted(page, 'coral');

    // Nine is the limit, and the box can still be opened to swap one.
    await button(page, 'Add a paint').click();
    for (const name of ['Grey', 'Umber', 'Ochre', 'Green', 'Viridian']) await button(page, name).click();
    await until(page, 'Nine is the limit.', '.box [role=status]');
    expect([await button(page, 'Violet').isEnabled(), await button(page, 'Rose').isEnabled()]).toEqual([false, true]);
    await button(page, 'Back to the painting').click();
    await button(page, 'Swap a paint').click();
    await button(page, 'Take out Coral').click(); // the chosen one, so its neighbor is chosen
    await button(page, 'Violet').click();
    await button(page, 'Done').click();
    const nine = 'Indigo Teal Rose Grey Umber Ochre Green Viridian Violet Swap a paint';
    expect(await names()).toBe(nine);
    expect(await pressed(page, 'Indigo')).toBe(true);

    await page.waitForTimeout(700);
    await page.goto('about:blank');
    await page.goto(address);
    await until(page, 'Your painting is back.');
    expect([await names(), await pressed(page, 'Indigo')]).toEqual([nine, true]);
    expect(errors).toEqual([]);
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
