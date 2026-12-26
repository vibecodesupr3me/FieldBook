// Home, as the owner uses it: this week, the last painting, a new page.
import type { Page } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  back, fill, fillPhone, finish, inPicture, leave, listed, makeRoom, newPage, onDesk, openBook, paintIn, setDate,
} from './book';
import { brokenRules, button, closed, open, paint, painted, screens, setScreen, startBrowser, until } from './browser';

let browser: Awaited<ReturnType<typeof startBrowser>>;

beforeAll(async () => {
  browser = await startBrowser();
});

afterAll(() => browser?.close());

/**
 * Leaving a page waits two seconds for its pictures. That is plenty for the phone, but not for
 * GitHub's computers. Here it waits as long as the test says.
 */
const waitFor = (time: number) => {
  const real = window.setTimeout;
  window.setTimeout = ((what: () => void, after?: number) => real(what, after === 2000 ? time : after)) as typeof setTimeout;
};
const start = async (size = closed) => {
  const book = await openBook(browser, size);
  await book.page.addInitScript(waitFor, 60_000);
  await book.page.evaluate(waitFor, 60_000);
  return book;
};
const home = async (page: Page) => {
  await button(page, 'Home').click();
  await page.locator('.home-last > *').first().waitFor();
};
/** What is written over the days, with a star for today. */
const week = (page: Page) =>
  page.locator('.home-day').evaluateAll((all) => all.map((day) => `${day.textContent}${day.hasAttribute('aria-current') ? '*' : ''}`));
/** The days that can be tapped. */
const days = (page: Page) =>
  page.locator('button.home-day').evaluateAll((all) => all.map((day) => day.getAttribute('aria-label')));
/** The large picture: how much paint, and how sharp it is. */
const large = async (page: Page) => {
  await inPicture(page, '.home-last', 'teal');
  const { teal, coral } = await paint(page, '.home-last img');
  return { teal: teal > 300, coral: coral > 300, width: await page.locator('.home-last img').evaluate((img: HTMLImageElement) => img.naturalWidth) };
};

describe('Home', () => {
  it('shows this week and the last painting as they are now, and opens what is tapped', async () => {
    const { page, errors, address } = await start(); // on Saturday, December 19
    await page.getByText('Your last painting will be here.').waitFor();
    expect(await week(page)).toEqual(['M 14', 'T 15', 'W 16', 'T 17', 'F 18', 'S 19*', 'S 20']);
    expect([await days(page), await button(page, 'Keep painting').count()]).toEqual([[], 0]);
    await newPage(page, 'Just paint');
    await leave(page, 'Home'); // nobody painted on that one
    expect([await days(page), await button(page, 'Keep painting').count()]).toEqual([[], 0]);

    await newPage(page, 'Just paint');
    await paintIn(page, 'Teal');
    await leave(page, 'Home');
    const saturday = await onDesk(page);
    expect(await days(page)).toEqual(['19 December, no name']);
    expect(await large(page)).toEqual({ teal: true, coral: false, width: 1024 });
    expect(await inPicture(page, 'button.home-day', 'teal')).toBeGreaterThan(50);
    await button(page, 'Keep painting').click();
    await back(page);
    await paintIn(page, 'Coral', 400);
    await leave(page, 'Home');
    expect(await large(page)).toEqual({ teal: true, coral: true, width: 1024 });

    // The next day comes while the app is open but not in front.
    await setDate(page, '2026-12-20T09:00');
    await page.evaluate(() => ['blur', 'focus'].forEach((what) => window.dispatchEvent(new Event(what))));
    await page.locator('.home-day[aria-current]', { hasText: 'S 20' }).waitFor();
    await newPage(page, 'Just paint');
    await paintIn(page, 'Coral');
    await leave(page, 'Home');
    expect(await days(page)).toEqual(['19 December, no name', '20 December, no name']);
    expect(await large(page)).toEqual({ teal: false, coral: true, width: 1024 });

    // A day opens its page, and that one is the last then. A sheet without a stroke is not.
    await button(page, '19 December, no name').click();
    await back(page);
    await painted(page, 'teal');
    expect(await onDesk(page)).toBe(saturday);
    await leave(page, 'Home');
    expect(await large(page)).toMatchObject({ teal: true, coral: true });
    await newPage(page, 'Just paint');
    await leave(page, 'Home');
    expect(await large(page)).toEqual({ teal: false, coral: true, width: 1024 }); // the newest page
    await button(page, 'Keep painting').click();
    await back(page);
    expect((await painted(page, 'coral')).teal).toBe(0);
    await leave(page, 'Home');

    // On Monday another week begins. The app opens on Home, because the person was there.
    await setDate(page, '2026-12-21T00:10');
    await page.goto('about:blank');
    await page.goto(address);
    await button(page, 'Keep painting').waitFor();
    expect(await week(page)).toEqual(['M 21*', 'T 22', 'W 23', 'T 24', 'F 25', 'S 26', 'S 27']);
    expect(await days(page)).toEqual([]);
    expect(await large(page)).toMatchObject({ teal: false, coral: true });
    await button(page, 'All pages').click();
    expect(await listed(page, 2)).toEqual(['19 December, no name', '20 December, no name']);
    expect(errors).toEqual([]);
    await page.close();
  });

  it('shows the small picture when there is no time for the large one, never an older painting', async () => {
    const { page, errors } = await start();
    await newPage(page, 'Just paint');
    await paintIn(page, 'Teal');
    await leave(page, 'Home');
    expect(await large(page)).toEqual({ teal: true, coral: false, width: 1024 });
    await button(page, 'Keep painting').click();
    await back(page);
    await paintIn(page, 'Coral', 400);
    // The phone is so slow that the time is over once the small one is stored.
    await page.evaluate(`import('/FieldBook/src/platform/index.ts').then(({ platform: { files } }) => {
      const { write } = files;
      const { setTimeout: real } = window;
      let over;
      window.setTimeout = (what, after) => (after === 60000 || after === 2000 ? void (over = what) : real(what, after));
      files.write = async (changes) => {
        await write(changes);
        if ([...changes.keys()].some((name) => name.endsWith('/picture'))) over?.();
      };
    })`);
    await leave(page, 'Home');
    expect(await large(page)).toEqual({ teal: true, coral: true, width: 384 });
    expect(errors).toEqual([]);
    await page.close();
  });

  it('shows all pages of one day on a card', async () => {
    const { page, errors } = await start(open);
    await newPage(page, 'Just paint');
    await paintIn(page, 'Teal');
    await finish(page, 'Sea');
    await setDate(page, '2026-12-19T16:00');
    await newPage(page, 'New page');
    await paintIn(page, 'Coral');
    await finish(page, 'Sunset');
    await home(page);
    expect(await inPicture(page, 'button.home-day', 'coral')).toBeGreaterThan(300); // the newest of the day
    const day = button(page, '19 December, 2 pages');
    const card = page.locator('.day');
    await day.click();
    expect(await card.locator('h1').innerText()).toBe('19 December');
    await button(page, 'Back to Home').click();
    await day.click();
    await page.mouse.click(100, 570); // beside the card, on Just paint: it only closes the card
    expect([await card.count(), await page.locator('.home').count()]).toEqual([0, 1]);
    await day.click();
    await button(page, 'Sea').click();
    await back(page);
    expect((await painted(page, 'teal')).coral).toBe(0);
    await leave(page, 'Home');
    expect(await large(page)).toMatchObject({ teal: true, coral: false });
    expect(errors).toEqual([]);
    await page.close();
  });

  it('goes on painting when the phone is full, and says so when a page cannot be opened or read', async () => {
    const { page, errors } = await start();
    await newPage(page, 'Just paint');
    await paintIn(page, 'Teal');
    await finish(page, 'Sea');
    await setDate(page, '2026-12-20T10:00');
    await newPage(page, 'New page');
    await paintIn(page, 'Coral');
    await finish(page, 'Sunset');
    await home(page);
    await fillPhone(page);
    await button(page, '19 December, Sea').click();
    await until(page, 'The phone could not open this page.', '.home [role=alert]');
    for (const size of screens) {
      await setScreen(page, size);
      expect((await brokenRules(page, size)).found).toEqual([]);
    }
    await button(page, 'Keep painting').click(); // this one lies on the desk already
    await back(page);
    expect((await painted(page, 'coral')).teal).toBe(0);
    await makeRoom(page);
    await leave(page, 'Home');
    await button(page, 'All pages').click();
    await listed(page, 2);
    await page.evaluate(() => {
      IDBObjectStore.prototype.getAllKeys = () => {
        throw new DOMException('no', 'UnknownError');
      };
    });
    await button(page, 'Home').click();
    await until(page, 'Nothing was deleted.', '.home [role=alert]');
    expect(await button(page, 'Just paint').isEnabled()).toBe(true);
    expect(errors).toEqual([]);
    await page.close();
  });

  it('keeps every button large enough, apart, and off the fold, the clock strip and the bar', async () => {
    const { page, errors } = await start();
    const found: string[] = [];
    const look = async (count: number) => {
      for (const size of screens) {
        await setScreen(page, size);
        const { buttons, found: more } = await brokenRules(page, size);
        expect(buttons, `${size.width} x ${size.height}`).toHaveLength(count);
        found.push(...more);
        // The pictures and what is written over the days.
        const out = await page.evaluate(({ width, height }) => {
          const right = width === 669 ? width : width - 84;
          const fold = width === 466 ? null : width === 669 ? height - 475.5 : 475.5;
          return [...document.querySelectorAll('.home-day, .home-day > *, .home-all, .home-last, .home-last > button > *')]
            .filter((each) => {
              const box = each.getBoundingClientRect();
              const [from, to] = width === 669 ? [box.top, box.bottom] : [box.left, box.right];
              const small = each.scrollWidth > each.clientWidth + 1 && each.clientWidth > 0;
              return small || box.left < 0 || box.top < 0 || box.right > right || box.bottom > height - 34 || (fold !== null && from < fold && to > fold);
            })
            .map((each) => `${width} x ${height}: ${each.className || each.textContent} is where it must not be`);
        }, size);
        found.push(...out);
      }
    };
    await page.getByText('Your last painting will be here.').waitFor();
    await look(3); // All pages, Just paint, the lab
    const every = [14, 15, 16, 17, 18, 19, 20].map((day) => `2026-12-${day}T10:00`);
    await fill(page, [...every, '2026-12-18T11:00', '2026-12-18T12:00', '2026-12-18T13:00']);
    await page.reload();
    await button(page, 'Keep painting').waitFor();
    await look(4 + 7);
    // It is never cut off, whatever the shape of its place. That is most of what the rest leaves.
    expect(await page.locator('.home-last img').evaluate((img) => getComputedStyle(img).objectFit)).toBe('contain');
    await setScreen(page, closed);
    expect((await page.locator('.home-last').boundingBox())!.height).toBeGreaterThan(330);
    await button(page, '18 December, 4 pages').click();
    await look(1 + 4);
    expect(found).toEqual([]);
    // The small line leads to the lab, and the lab back here.
    await button(page, 'Back to Home').click();
    await newPage(page, 'Just paint'); // a real one, for the lab
    await leave(page, 'Home');
    await page.getByRole('link', { name: 'Paint lab' }).click();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    expect(await page.getByRole('link', { name: 'Device check' }).count()).toBe(1);
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    await page.locator('.home').waitFor();
    expect(errors).toEqual([]);
    await page.close();
  });
});
