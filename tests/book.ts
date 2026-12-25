// What the tests of Home and the month do alike: a new book on a chosen day, pages, and a look
// into the storage.
import type { Page } from 'playwright-core';
import { button, closed, paint, paperReady, setScreen, startBrowser, stroke, undoable, until } from './browser';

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
export async function openBook(browser: Awaited<ReturnType<typeof startBrowser>>, size = closed) {
  const page = await browser.open('engineModule', 'engine/index.ts');
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  await page.addInitScript(calendar, '2026-12-19T10:00');
  await page.reload();
  await setScreen(page, size);
  await button(page, 'Just paint').waitFor();
  return { page, errors, address: page.url() };
}

export const setDate = (page: Page, date: string) => page.evaluate((to) => window.setDate(to), date);

export async function newPage(page: Page, name: 'Just paint' | 'New page') {
  await button(page, name).click();
  await paperReady(page);
}

/** One stroke, which is stored right after it. */
export async function paintIn(page: Page, color: 'Teal' | 'Coral', y = 200) {
  await button(page, color).click();
  await stroke(page, y);
  await undoable(page);
}

export const month = (page: Page) => page.locator('.month').waitFor();

/** Leaves the painting screen with the arrow. */
export async function leave(page: Page, to: 'Home' | 'All pages') {
  await button(page, to).click();
  await page.locator('.paint').waitFor({ state: 'detached' });
  await page.locator('.home-last > *, .month-pages > *').first().waitFor(); // all of it is stored then
}

/** Types without tapping the field, as the owner can. */
export async function finish(page: Page, name: string) {
  await button(page, 'Finish').click();
  await page.keyboard.type(name);
  await button(page, 'Save the page').click();
  await month(page);
  await page.locator('.month-page').first().waitFor(); // all of it is stored then
}

/** The days of the month that is shown, once they are read. */
export async function listed(page: Page, count: number) {
  const days = page.locator('.month-pages button');
  await days.nth(Math.max(0, count - 1)).waitFor({ state: count > 0 ? 'attached' : 'detached' });
  return days.evaluateAll((all) => all.map((each) => each.getAttribute('aria-label')));
}

/** Waits for the small picture, and counts the units in it that have this color. */
export async function inPicture(page: Page, place: string, color: 'teal' | 'coral') {
  await page.locator(`${place} img`).first().waitFor();
  await page.waitForFunction((where) => document.querySelector<HTMLImageElement>(where)!.complete, `${place} img`);
  return (await paint(page, `${place} img`))[color];
}

export const back = (page: Page) => until(page, 'Your painting is back.');

/** Every page in the phone's storage, with a number that changes when anything of it does. */
export const stored = (page: Page) =>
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

export const onDesk = (page: Page) =>
  page.evaluate(`import('/FieldBook/src/platform/index.ts').then(({ platform: { files } }) => files.read('painting/latest')).then(({ id }) => id)`) as Promise<string>;

/** Pages with a name and a picture, but without a painting. Enough to look at the month. */
export const fill = (page: Page, dates: string[], paints: Record<string, number> = { teal: 9, coral: 5, indigo: 4, umber: 2, rose: 1 }) =>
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
export const fillPhone = (page: Page) =>
  page.evaluate(() => {
    const { put } = IDBObjectStore.prototype;
    IDBObjectStore.prototype.put = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    Object.assign(window, { makeRoom: () => (IDBObjectStore.prototype.put = put) });
  });
export const makeRoom = (page: Page) => page.evaluate('makeRoom()');
