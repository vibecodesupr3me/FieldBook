// Finishing a page and the month, as the owner uses them. Above all: no page is ever lost.
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  brokenRules, button, closed, open, paint, painted, paperReady, screens, setScreen, startBrowser,
  stroke, undoable, until, upright,
} from './browser';

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

declare global {
  interface Window {
    setDate(date: string): void;
  }
}

/** Lets the tests choose the day. The time goes on from there, also when the page is opened anew. */
function calendar(first: string) {
  const Real = Date;
  const key = 'test-shift';
  const shift = () => {
    try {
      return Number(localStorage.getItem(key));
    } catch {
      return 0; // about:blank has no storage
    }
  };
  window.setDate = (date) => localStorage.setItem(key, String(new Real(date).getTime() - Real.now()));
  if (location.protocol.startsWith('http') && localStorage.getItem(key) === null) window.setDate(first);
  window.Date = class extends Real {
    constructor(...given: []) {
      if (given.length > 0) super(...given);
      else super(Real.now() + shift());
    }
    static override now() {
      return Real.now() + shift();
    }
  } as DateConstructor;
}

/** An empty book, on the morning of December 19. */
async function start(size = closed) {
  const page = await browser.open('engineModule', 'engine/index.ts');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.addInitScript(calendar, '2026-12-19T10:00');
  await page.reload();
  await setScreen(page, size);
  await button(page, 'Just paint').waitFor();
  return { page, errors, address: page.url() };
}

const setDate = (page: Page, date: string) => page.evaluate((to) => window.setDate(to), date);

async function newPage(page: Page, name: 'Just paint' | 'New page') {
  await button(page, name).click();
  await paperReady(page);
}

/** One stroke, which is stored right after it. */
async function paintIn(page: Page, color: 'Teal' | 'Coral', y = 200) {
  await button(page, color).click();
  await stroke(page, y);
  await undoable(page);
}

const month = (page: Page) => page.locator('.month').waitFor();

/** Leaves the painting screen with the arrow. */
async function leave(page: Page, to: 'Home' | 'All pages') {
  await button(page, to).click();
  await page.locator('.paint').waitFor({ state: 'detached' });
}

/** Types without tapping the field, as the owner can. */
async function finish(page: Page, name: string) {
  await button(page, 'Finish').click();
  await page.keyboard.type(name);
  await button(page, 'Save the page').click();
  await month(page);
}

/** The days of the month that is shown, once they are read. */
async function listed(page: Page, count: number) {
  const days = page.locator('.month-pages button');
  await days.nth(Math.max(0, count - 1)).waitFor({ state: count > 0 ? 'attached' : 'detached' });
  return days.evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')));
}

/** Waits for the small picture, and counts the units in it that have this color. */
async function inPicture(page: Page, place: string, color: 'teal' | 'coral') {
  await page.locator(`${place} img`).first().waitFor();
  await page.waitForFunction((where) => document.querySelector<HTMLImageElement>(where)!.complete, `${place} img`);
  return (await paint(page, `${place} img`))[color];
}

const back = (page: Page) => until(page, 'Your painting is back.');

/** Every page in the phone's storage, with a number that changes when anything of it does. */
const stored = (page: Page) =>
  page.evaluate(`(async () => {
    const { platform: { files } } = await import('/FieldBook/src/platform/index.ts');
    let sum = 0;
    const add = (value) => {
      if (value instanceof ArrayBuffer) value = new Uint8Array(value);
      if (ArrayBuffer.isView(value)) {
        for (const byte of new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) sum = Math.imul(sum ^ byte, 16777619);
      } else if (value && typeof value === 'object') for (const each of Object.entries(value)) each.forEach(add);
      else for (const letter of String(value)) sum = Math.imul(sum ^ letter.charCodeAt(0), 16777619);
    };
    const pages = {};
    for (const name of await files.names('')) {
      const [kind, id] = name.split('/');
      if (kind !== 'page' && kind !== 'painting' || id === 'latest') continue;
      sum = 2166136261;
      add(await files.read(name));
      (pages[id] ??= {})[name] = sum;
    }
    return pages;
  })()`) as Promise<Record<string, Record<string, number>>>;

const onDesk = (page: Page) =>
  page.evaluate(`import('/FieldBook/src/platform/index.ts').then(({ platform: { files } }) => files.read('painting/latest')).then(({ id }) => id)`) as Promise<string>;

/** Pages with a name and a picture, but without a painting. Enough to look at the month. */
const fill = (page: Page, dates: string[], paints: Record<string, number> = { teal: 9, coral: 5, indigo: 4, umber: 2, rose: 1 }) =>
  page.evaluate(
    `(async () => {
      const { platform: { files } } = await import('/FieldBook/src/platform/index.ts');
      const canvas = new OffscreenCanvas(8, 8);
      const context = canvas.getContext('2d');
      context.fillStyle = '#279da9';
      context.fillRect(2, 2, 4, 4);
      const bytes = await (await canvas.convertToBlob()).arrayBuffer();
      const changes = new Map();
      ${JSON.stringify(dates)}.forEach((date, i) => {
        const id = (new Date(date).getTime() + i).toString(36);
        changes.set('page/' + id + '/about', { name: i % 4 === 3 ? '' : 'A walk along the river', used: ${JSON.stringify(paints)} });
        changes.set('page/' + id + '/picture', { type: 'image/png', bytes, width: 8, height: 8 });
        changes.set('painting/latest', { id });
      });
      await files.write(changes);
    })()`,
  );

/** The phone says it is full, until `makeRoom`. */
const fillPhone = (page: Page) =>
  page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    Object.assign(window, { makeRoom: () => (IDBObjectStore.prototype.put = put) });
  });
const makeRoom = (page: Page) => page.evaluate('makeRoom()');

describe('finishing a page, and the month', () => {
  it('finds a finished page in the month, with its name, and goes on painting it', async () => {
    const { page, errors, address } = await start();
    await button(page, 'All pages').click();
    expect(await page.locator('.month-pages').innerText()).toBe('No pages in December yet.');
    await newPage(page, 'New page');
    expect(await button(page, 'Finish').isEnabled()).toBe(false); // there is nothing to keep yet
    await paintIn(page, 'Teal');
    await button(page, 'Finish').click();
    await button(page, 'Back to the painting').click(); // not yet
    await painted(page, 'teal');
    await finish(page, '  Two lemons ');
    expect(await listed(page, 1)).toEqual(['19 December, Two lemons']);
    expect(await inPicture(page, '.month-pages', 'teal')).toBeGreaterThan(300);
    expect(await inPicture(page, '.month-pages', 'coral')).toBe(0);
    expect(await page.locator('.month-colors').innerText()).toBe('Colors you used most\nTeal');

    // The app opens where the person was. A tap on the page goes on with it.
    await page.goto('about:blank');
    await page.goto(address);
    expect(await listed(page, 1)).toEqual(['19 December, Two lemons']);
    await setDate(page, '2026-12-21T10:00'); // it stays with the day it was started
    await button(page, '19 December, Two lemons').click();
    await back(page);
    await painted(page, 'teal');
    await paintIn(page, 'Coral', 400);
    await leave(page, 'All pages'); // where it was opened from
    expect(await listed(page, 1)).toEqual(['19 December, Two lemons']);
    await page.waitForTimeout(300);
    expect(await inPicture(page, '.month-pages', 'coral')).toBeGreaterThan(300);
    expect(await inPicture(page, '.month-pages', 'teal')).toBeGreaterThan(300);
    expect(await page.locator('.month-colors').innerText()).toBe('Colors you used most\nCoral\nTeal'); // one stroke each

    // Another name, and none at all.
    await button(page, '19 December, Two lemons').click();
    await back(page);
    await button(page, 'Finish').click();
    expect(await page.locator('.finish input').inputValue()).toBe('Two lemons');
    await page.locator('.finish input').fill('');
    await page.keyboard.press('Enter'); // the key that says Done
    await month(page);
    expect(await listed(page, 1)).toEqual(['19 December, no name']);
    await button(page, 'Home').click();
    await button(page, 'Keep painting').click();
    await back(page);
    await painted(page, 'coral');
    await leave(page, 'Home');
    expect(errors).toEqual([]);
    await page.close();
  });

  it('never erases a page by itself, whatever is started, also in the lab', async () => {
    const { page, errors, address } = await start();
    await newPage(page, 'Just paint');
    await paintIn(page, 'Teal');
    await finish(page, 'First');
    const first = await onDesk(page);
    const kept: Record<string, Record<string, number>> = { [first]: (await stored(page))[first]! };
    expect(Object.keys(kept[first]!).length).toBeGreaterThan(3);
    /** Every page that was finished is still what it was, to the last number. */
    const nothingLost = async () => {
      const now = await stored(page);
      for (const [id, files] of Object.entries(kept)) expect(now[id]).toEqual(files);
      return Object.keys(now);
    };
    /** From now on the page on the desk must not change either, because another one takes its place. */
    const keepThis = async () => {
      const id = await onDesk(page);
      kept[id] = (await stored(page))[id]!;
      return id;
    };

    // A sheet without a stroke, left with the arrow, or because the phone closed the app.
    await newPage(page, 'New page');
    const blank = await onDesk(page);
    expect(await nothingLost()).toContain(blank);
    await leave(page, 'All pages');
    expect(await listed(page, 1)).toEqual(['19 December, First']);
    await newPage(page, 'New page');
    await page.goto('about:blank');
    await page.goto(address);
    await paperReady(page);
    expect(await nothingLost()).not.toContain(blank); // nobody painted on that one
    await leave(page, 'Home');

    // One without a name is a page too, also when the app was closed right after its only stroke.
    await newPage(page, 'Just paint');
    await paintIn(page, 'Coral');
    await page.waitForTimeout(1000);
    await page.goto('about:blank');
    await page.goto(address);
    await back(page);
    await painted(page, 'coral');
    await leave(page, 'Home');
    await keepThis();
    await button(page, 'All pages').click();
    expect(await listed(page, 1)).toEqual(['19 December, 2 pages']);
    await button(page, 'Home').click();

    // The lab: a new sheet, a test, a demo, and a demo that was painted on.
    const inLab = page.locator('main:not([inert])');
    const ready = () => until(page, 'Saved', '.lab-status');
    const tap = (name: string) => inLab.getByRole('button', { name, exact: true }).click();
    await page.goto(new URL('lab/index.html', address).href);
    await back(page);
    await ready();
    await tap('Dry it');
    await until(page, 'Dry. Saved', '.lab-status');
    await tap('More');
    await tap('Rough');
    await page.waitForTimeout(1500);
    await ready();
    const [second] = Object.keys(kept).filter((id) => id !== first);
    kept[second!] = (await stored(page))[second!]!; // it dried in the lab, and stays like that from now on
    await tap('Less');
    await tap('Teal');
    await stroke(page, 100);
    await until(page, 'Wet', '.lab-status');
    await ready();
    const third = await onDesk(page);
    expect(await nothingLost()).toContain(third);
    await tap('Dry it');
    await until(page, 'Dry. Saved', '.lab-status');
    const demo = async () => {
      await tap('More');
      await tap('Dry brush');
      await until(page, 'Wet', '.lab-status');
      await page.locator('.lab-panel:not([inert])').waitFor();
      await ready();
    };
    await demo();
    kept[third] = (await stored(page))[third]!;
    const gone = await onDesk(page);
    await demo();
    expect(await nothingLost()).not.toContain(gone);
    await stroke(page, 60);
    await page.waitForTimeout(1500);
    await ready();
    const mine = await onDesk(page);
    await tap('More');
    await tap('Smooth');
    await page.waitForTimeout(1500);
    await ready();
    kept[mine] = (await stored(page))[mine]!;
    expect(await nothingLost()).toContain(mine);
    await page.goto(address);
    await button(page, 'All pages').click();
    expect(await listed(page, 1)).toEqual(['19 December, 4 pages']);
    await nothingLost();

    // And each of them opens.
    await button(page, '19 December, 4 pages').click();
    await button(page, 'First').click();
    await back(page);
    await painted(page, 'teal');
    expect(await onDesk(page)).toBe(first);
    expect(errors).toEqual([]);
    await page.close();
  });

  it('throws away the pages that were ticked, not one more, and only when the person leaves', async () => {
    const { page, errors, address } = await start();
    await newPage(page, 'Just paint');
    await paintIn(page, 'Teal');
    await finish(page, 'Sea');
    await fill(page, ['2026-12-03T10:00', '2026-12-05T10:00', '2026-12-07T10:00', '2026-12-08T10:00']);
    await setDate(page, '2026-12-19T16:00');
    await newPage(page, 'New page');
    await paintIn(page, 'Coral');
    await finish(page, 'Sunset');
    const river = (day: number) => `${day} December, A walk along the river`;
    const all = [river(3), river(5), river(7), '8 December, no name', '19 December, 2 pages'];
    expect(await listed(page, 5)).toEqual(all);
    const before = await stored(page);
    const sunset = await onDesk(page);
    const tile = (name: string) => button(page, name);
    const ticks = () => page.locator('.month-page[aria-pressed=true]').count();
    const choose = async (...names: string[]) => {
      await button(page, 'Throw pages away').click();
      for (const name of names) await tile(name).click();
    };
    const told = page.locator('.month-away p');

    // Each page has a place of its own. The arrow leaves everything as it was.
    await choose();
    expect(await listed(page, 6)).toEqual([...all.slice(0, 4), '19 December, Sunset', '19 December, Sea']);
    expect(await button(page, 'Throw away').isEnabled()).toBe(false);
    await tile('19 December, Sea').click();
    await tile(river(3)).click();
    await button(page, 'Throw away 2 pages').waitFor();
    await tile('19 December, Sea').click();
    await button(page, 'Throw away 1 page').waitFor();
    await button(page, 'Back to the month').click();
    expect(await listed(page, 5)).toEqual(all);
    await choose();
    expect(await ticks()).toBe(0);

    // Hidden at first, in two goes, and brought back.
    await tile('19 December, Sunset').click();
    await tile(river(3)).click();
    await button(page, 'Throw away 2 pages').click();
    expect(await listed(page, 4)).toEqual([...all.slice(1, 4), '19 December, Sea']);
    expect(await told.innerText()).toBe('2 pages thrown away');
    await choose(river(5));
    await button(page, 'Throw away 1 page').click();
    expect(await told.innerText()).toBe('3 pages thrown away');
    expect(await listed(page, 3)).toEqual([...all.slice(2, 4), '19 December, Sea']);
    expect(await stored(page)).toEqual(before);
    await button(page, 'Bring back').click();
    expect(await listed(page, 5)).toEqual(all);
    expect(await told.count()).toBe(0);

    // They come back too when the phone closes the app before the person left the month.
    await choose('19 December, Sunset', river(3));
    await button(page, 'Throw away 2 pages').click();
    await page.goto('about:blank');
    await page.goto(address);
    expect(await listed(page, 5)).toEqual(all);
    expect(await stored(page)).toEqual(before);

    // When the phone fails halfway, all of them stay.
    await choose('19 December, Sunset', river(3));
    await button(page, 'Throw away 2 pages').click();
    await page.evaluate(() => {
      const real = IDBObjectStore.prototype.delete;
      let calls = 0;
      IDBObjectStore.prototype.delete = function (...given) {
        calls += 1;
        if (calls > 3) throw new DOMException('no', 'UnknownError');
        return real.apply(this, given);
      };
      Object.assign(window, { heal: () => (IDBObjectStore.prototype.delete = real), calls: () => calls });
    });
    await button(page, 'Home').click();
    await button(page, 'Keep painting').waitFor();
    expect(await page.evaluate('calls()')).toBe(5); // three were gone already, and it tried once more
    await page.evaluate('heal()');
    expect(await stored(page)).toEqual(before);
    await button(page, 'All pages').click();
    expect(await listed(page, 5)).toEqual(all);

    // Now for good. Sunset lay on the desk, so there is nothing to go on with.
    await choose('19 December, Sunset', river(3));
    await button(page, 'Throw away 2 pages').click();
    await button(page, 'Home').click();
    await button(page, 'All pages').waitFor();
    await page.waitForTimeout(300);
    expect(await button(page, 'Keep painting').count()).toBe(0);
    const third = Object.keys(before).find((id) => new Date(parseInt(id, 36)).getDate() === 3)!;
    const { [sunset]: _, [third]: __, ...rest } = before;
    expect(Object.keys(rest)).toHaveLength(4);
    expect(await stored(page)).toEqual(rest);
    const left = (await page.evaluate(
      `import('/FieldBook/src/platform/index.ts').then(({ platform: { files } }) => files.names(''))`,
    )) as string[];
    expect(left.filter((name) => name.includes(sunset) || name.includes(third) || name === 'painting/latest')).toEqual([]);

    // Leaving through another page, and through a new one.
    await button(page, 'All pages').click();
    await listed(page, 4);
    await choose(river(5));
    await button(page, 'Throw away 1 page').click();
    // From the tap on, "Bring back" would come too late.
    const locked = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('[aria-label="19 December, Sea"]')!.click();
      await new Promise((done) => setTimeout(done));
      return document.querySelector<HTMLElement>('.month-away')!.inert;
    });
    expect(locked).toBe(true);
    await back(page);
    expect((await painted(page, 'teal')).coral).toBe(0);
    await leave(page, 'All pages');
    expect(await listed(page, 3)).toEqual([...all.slice(2, 4), '19 December, Sea']);
    await choose(river(7), '8 December, no name', '19 December, Sea');
    await button(page, 'Throw away 3 pages').click();
    expect(await listed(page, 0)).toEqual([]);
    expect(await page.locator('.month-pages').innerText()).toBe('No pages in December yet.');
    expect(await button(page, 'Throw pages away').count()).toBe(0);
    await newPage(page, 'New page');
    expect(Object.keys(await stored(page))).toEqual([await onDesk(page)]);
    await paintIn(page, 'Teal');
    await finish(page, 'Again');
    expect(await listed(page, 1)).toEqual(['19 December, Again']);
    expect(errors).toEqual([]);
    await page.close();
  });

  it('shows all pages of one day on a card, the newest first, and opens the right one', async () => {
    const { page, errors } = await start(open);
    await newPage(page, 'Just paint');
    await paintIn(page, 'Teal');
    await finish(page, 'Sea');
    await setDate(page, '2026-12-19T16:00');
    await newPage(page, 'New page');
    await paintIn(page, 'Coral');
    await finish(page, 'Sunset');
    await setDate(page, '2026-12-20T09:00');
    await newPage(page, 'New page');
    await paintIn(page, 'Teal');
    await finish(page, 'Morning');
    expect(await listed(page, 2)).toEqual(['19 December, 2 pages', '20 December, Morning']);
    expect(await inPicture(page, '.month-pages', 'coral')).toBeGreaterThan(300); // the newest of the day
    expect(await page.locator('.month-count').allInnerTexts()).toEqual(['2']);
    const card = page.locator('.day');
    const day = button(page, '19 December, 2 pages');
    await day.click();
    expect(await card.locator('h1').innerText()).toBe('19 December');
    expect(await card.locator('.month-page').evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')))).toEqual(['Sunset', 'Sea']);
    await button(page, 'Back to the month').click();
    expect(await card.count()).toBe(0);
    await day.click();
    await page.mouse.click(100, 640); // beside the card, on New page: it only closes the card
    expect([await card.count(), await page.locator('.month').count()]).toEqual([0, 1]);
    await day.click();
    await button(page, 'Sea').click();
    await back(page);
    expect((await painted(page, 'teal')).coral).toBe(0);
    await leave(page, 'All pages');
    await day.click();
    await button(page, 'Sunset').click();
    await back(page);
    expect((await painted(page, 'coral')).teal).toBe(0);
    expect(errors).toEqual([]);
    await page.close();
  });

  it('goes to the other months that have pages, and to that of the page after Finish', async () => {
    const { page, errors } = await start();
    await fill(page, ['2025-09-02T10:00', '2025-09-30T23:30'], { green: 3 });
    await fill(page, ['2026-11-04T10:00'], { teal: 2, coral: 6, rose: 1, grey: 1, umber: 1 });
    await button(page, 'All pages').click();
    const title = () => page.locator('h1').innerText();
    const [before, after] = [button(page, 'The month before'), button(page, 'The month after')];
    await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('[aria-label="The month before"]')!.disabled);
    expect([await title(), await listed(page, 0), await after.isEnabled()]).toEqual(['December', [], false]);
    await before.click();
    expect([await title(), await listed(page, 1)]).toEqual(['November', ['4 November, A walk along the river']]);
    // Four at most, the one with the most strokes first.
    expect((await page.locator('.month-colors').innerText()).split('\n').slice(1, 3)).toEqual(['Coral', 'Teal']);
    expect(await page.locator('.month-color').count()).toBe(4);
    await before.click();
    expect(await title()).toBe('September 2025');
    expect(await listed(page, 2)).toEqual(['2 September, A walk along the river', '30 September, A walk along the river']);
    expect([await before.isEnabled(), await after.isEnabled()]).toEqual([false, true]);
    await after.click();
    await after.click();
    expect(await title()).toBe('December');

    // Begun in the last minutes of November.
    await setDate(page, '2026-11-30T23:50');
    await newPage(page, 'New page');
    await paintIn(page, 'Teal');
    await setDate(page, '2026-12-01T00:10');
    await finish(page, 'Midnight');
    expect(await title()).toBe('November');
    expect(await listed(page, 2)).toEqual(['4 November, A walk along the river', '30 November, Midnight']);
    expect(await after.isEnabled()).toBe(true); // this month is there too, though it is empty
    expect(errors).toEqual([]);
    await page.close();
  });

  it('says so when the phone is full, and loses neither the name nor the page', async () => {
    const { page, errors } = await start();
    await newPage(page, 'Just paint');
    await paintIn(page, 'Teal');
    await page.waitForTimeout(1500);
    await fillPhone(page);
    await button(page, 'Finish').click();
    await page.keyboard.type('Pear');
    await button(page, 'Save the page').click();
    await until(page, 'Not saved. The phone may be full.', '[role=alert]');
    expect(await page.locator('.finish input').inputValue()).toBe('Pear');
    expect(await page.locator('.month').count()).toBe(0);
    await makeRoom(page);
    await button(page, 'Save the page').click();
    await month(page);
    expect(await listed(page, 1)).toEqual(['19 December, Pear']);

    // Full again, when a page is opened. It stays in the month until there is room.
    await fillPhone(page);
    await button(page, '19 December, Pear').click();
    await until(page, 'The phone could not open this page.', '[role=alert]');
    expect(await listed(page, 1)).toEqual(['19 December, Pear']);
    await makeRoom(page);
    await button(page, '19 December, Pear').click();
    await back(page);
    await painted(page, 'teal');
    await leave(page, 'All pages');

    // And when the pages cannot be read at all.
    await button(page, 'Home').click();
    await page.evaluate(() => {
      IDBObjectStore.prototype.getAllKeys = () => {
        throw new DOMException('no', 'UnknownError');
      };
    });
    await button(page, 'All pages').click();
    await until(page, 'Nothing was deleted.', '[role=alert]');
    expect(errors).toEqual([]);
    await page.close();
  });

  it('keeps every button large enough, apart, and off the fold, the clock strip and the bar', async () => {
    const { page, errors } = await start();
    const found: string[] = [];
    const lists = '.month-pages, .month-colors, .day-pages';
    const look = async (count: number, list = lists) => {
      for (const size of screens) {
        await setScreen(page, size);
        const { buttons, found: more } = await brokenRules(page, size, list);
        expect(buttons, `${size.width} x ${size.height}`).toBe(count);
        found.push(...more);
      }
    };
    /** The first and the last page of a list can be brought to where they can be tapped, and all else be seen. */
    const reach = async (list: string, last: string) => {
      for (const size of screens) {
        await setScreen(page, size);
        for (const where of [`${list} button:first-of-type`, `${list} button:last-of-type`, last]) {
          const hidden = await page.evaluate(async (which) => {
            const each = [...document.querySelectorAll(which)].at(-1)!;
            each.scrollIntoView({ block: 'nearest' });
            if (!(each instanceof HTMLButtonElement)) document.querySelector('.month')!.scrollBy(0, 9999);
            await new Promise((done) => setTimeout(done, 300));
            const { left, right, top, bottom } = each.getBoundingClientRect();
            const middle = (left + right) / 2;
            const seen = [top + 2, (top + bottom) / 2, bottom - 2].every((y) => each.contains(document.elementFromPoint(middle, y)));
            return seen && bottom <= innerHeight - 34 ? null : `${Math.round(top)} to ${Math.round(bottom)}`;
          }, where);
          if (hidden) found.push(`${size.width} x ${size.height}: ${where} is hidden, ${hidden}`);
          found.push(...(await brokenRules(page, size, lists)).found);
        }
      }
    };

    await look(4); // Home, two of them are links
    await button(page, 'All pages').click();
    await look(4);
    await fill(page, ['2026-12-02T10:00']);
    await page.reload();
    await listed(page, 1);
    await look(6, 'no list'); // so few that nothing has to scroll
    const twoDigits = (day: number) => String(day).padStart(2, '0');
    await fill(page, [
      ...Array.from({ length: 31 }, (_, day) => `2026-12-${twoDigits(day + 1)}T11:00`),
      '2026-12-02T12:00', '2026-12-02T13:00',
    ]);
    await page.reload();
    expect(await listed(page, 31)).toHaveLength(31);
    await look(5 + 31);
    await reach('.month-pages', '.month-colors');
    await button(page, 'Throw pages away').click();
    await look(2 + 34);
    for (const place of [2, 3]) await page.locator('.month-page').nth(place).click();
    await look(2 + 34);
    await reach('.month-pages', '.month-pages button:last-of-type');
    await button(page, 'Throw away 2 pages').click();
    await look(6 + 31);
    await reach('.month-pages', '.month-colors');
    await button(page, 'Bring back').click();
    await button(page, '2 December, 4 pages').click();
    await look(1 + 4);
    await reach('.day-pages', '.day-pages');
    await button(page, 'Back to the month').click();
    // The longest month, with its year.
    await fill(page, ['2025-09-02T10:00']);
    await page.reload();
    await listed(page, 31);
    await button(page, 'The month before').click();
    expect(await page.locator('h1').innerText()).toBe('September 2025');
    await look(6, 'no list');
    await button(page, 'Throw pages away').click();
    await page.locator('.month-page').click();
    await look(2 + 1, 'no list');
    await button(page, 'Throw away 1 page').click();
    await look(5, 'no list'); // an empty month, and the way back
    await button(page, 'Bring back').click();
    await newPage(page, 'New page');
    await paintIn(page, 'Teal');
    await button(page, 'Finish').click();
    await look(3); // back, the name, Save
    await button(page, 'Save the page').click();
    await month(page);
    await button(page, 'Home').click();
    await button(page, 'Keep painting').waitFor();
    await look(5);
    expect(found).toEqual([]);
    expect(errors).toEqual([]);
    await page.close();
  });

  it('gives the pages most of the upright screen, and never comes to rest with one on the fold', async () => {
    const { page } = await start(upright);
    const firstRow = () => page.evaluate(() => document.querySelector('.month-page')!.getBoundingClientRect().top);
    await fill(page, ['2026-12-19T10:00']);
    await button(page, 'All pages').click();
    await listed(page, 1);
    expect(await firstRow()).toBeLessThan(100);
    await fill(page, Array.from({ length: 31 }, (_, day) => `2026-12-${String(day + 1).padStart(2, '0')}T11:00`));
    // The last height is with the empty band that the phone sometimes keeps at the top.
    for (const height of [upright.height, upright.height - 82]) {
      await page.setViewportSize({ ...upright, height });
      await page.reload();
      await listed(page, 31);
      await page.waitForTimeout(500);
      await page.evaluate(() => document.querySelector('.month')!.scrollTo(0, 0));
      expect(await firstRow()).toBeLessThan(height === upright.height ? 100 : 240);
      await page.mouse.move(300, 500);
      const places = new Set<number>();
      for (const turn of [90, 50, 230, 400, 70, 2000, -90, -330, -60, -2000]) {
        await page.mouse.wheel(0, turn);
        const across = await page.evaluate(async () => {
          const list = document.querySelector('.month')!;
          for (let last = -1, calm = 0; calm < 5; last = list.scrollTop) {
            await new Promise((done) => setTimeout(done, 100));
            calm = list.scrollTop === last ? calm + 1 : 0;
          }
          const fold = innerHeight - 475.5;
          const on = [...document.querySelectorAll('.month-page, .month-colors')]
            .filter((each) => {
              const { top, bottom } = each.getBoundingClientRect();
              return top < fold + 6 && bottom > fold - 6;
            })
            .map((each) => each.getAttribute('aria-label') ?? 'the colors');
          return { on, place: list.scrollTop };
        });
        expect(across.on, `after ${turn}`).toEqual([]);
        places.add(Math.round(across.place));
      }
      expect(places.size).toBeGreaterThan(3); // it did scroll
    }
    await page.close();
  });
});
