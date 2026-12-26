// The painting screen as the owner uses it: paint, fold, leave, and find everything as it was.
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  brokenRules, button, closed, open, paint, painted, paperReady, screens, setScreen, short, startBrowser, stroke,
  undoable, until, upright,
} from './browser';

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

const pressed = async (page: Page, name: string) => (await button(page, name).getAttribute('aria-pressed')) === 'true';

async function start(size: typeof closed) {
  const page = await browser.open('engineModule', 'engine/index.ts');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.setViewportSize(size);
  await button(page, 'Just paint').click();
  await paperReady(page);
  return { page, errors, address: page.url() };
}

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
    await page.getByRole('link', { name: 'Paint lab' }).click();
    await until(page, 'Your painting is back.');
    await painted(page, 'coral');
    const diary = await page.evaluate(() => localStorage.getItem('field-book.lab-log'));
    expect(diary).toMatch(/painting screen left after \d+ ms; painting \d+ frames/);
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

  // On the Duo, Safari once took the page for 82 lower than the screen after unfolding, and cut off
  // the tools there (version 33). Only the owner can see whether that is over. Here both heights are
  // always the same, so the test makes them differ, and looks for what keeps Safari from cutting.
  it('keeps the page as high as the screen, with nothing to cut off the tools, also in the lab', async () => {
    const { page, errors, address } = await start(closed);
    const pageHeight = (height: number) =>
      page.waitForFunction((high) => document.documentElement.scrollHeight === high, height, { timeout: 10_000 });
    const notes = () => page.evaluate(() => localStorage.getItem('field-book.lab-log'));
    for (const [screen, url] of [['.paint', address], ['.lab', new URL('lab/index.html', address).href]] as const) {
      await page.goto(url);
      await paperReady(page);
      expect(await page.locator(screen).evaluate((each) => getComputedStyle(each).transform)).not.toBe('none');
      for (const size of [open, short, upright, closed, short]) {
        await page.setViewportSize(size);
        await pageHeight(size.height);
      }
      await page.evaluate(() => localStorage.removeItem('field-book.lab-log'));
      const higher = await page.addStyleTag({ content: 'body > div[style*=fixed] { bottom: -82px !important; }' });
      await pageHeight(open.height);
      expect(await notes()).toContain('page 587 high, screen 669');
      await higher.evaluate((style) => (style as Element).remove());
      await pageHeight(short.height);
      expect(await notes()).toContain('page and screen both 587 high again');
      await page.setViewportSize(closed);
    }
    expect(errors).toEqual([]);
    await page.close();
  });

  it('keeps every button large enough, apart, and off the fold, the clock strip and the bar', async () => {
    const { page } = await start(closed);
    const found: string[] = [];
    const look = async (count: (size: typeof closed) => number) => {
      for (const size of screens) {
        await setScreen(page, size);
        // The right buttons come by themselves. How fast depends on the computer: GitHub's was once
        // without "Wet map" after 300 ms.
        const buttons = async () => {
          const { buttons: names } = await brokenRules(page, size);
          return names.length === count(size) ? 'all' : `${names.length}: ${names.join(', ')}`;
        };
        await expect.poll(buttons, { message: `${size.width} x ${size.height}`, timeout: 10_000 }).toBe('all');
        found.push(...(await brokenRules(page, size)).found);
      }
    };
    const wide = (size: typeof closed) => (size.width > 560 ? 1 : 0); // Wet map
    await look((size) => 14 + wide(size));
    await button(page, 'Add a paint').click();
    await look(() => 5 + 12 + 2);
    for (const name of ['Rose', 'Ochre', 'Umber', 'Grey']) await button(page, name).click();
    await look(() => 9 + 12 + 2);
    await button(page, 'Done').click();
    await look((size) => 18 + wide(size));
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
