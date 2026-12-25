import { describe, expect, it } from 'vitest';
import { inWords, monthOf, newId, squareFor, startOf, weekOf } from '../src/ui/pages';

const sheet = { width: 951, height: 934 };

describe('what the month shows of a page', () => {
  it('shows all of the painting in a square, a little apart from the edge', () => {
    expect(squareFor({ left: 0, top: -200, right: 100, bottom: 200 }, sheet)).toEqual({ x: 50, y: 0, width: 448, height: 448 });
  });

  it('does not blow up a small one', () => {
    expect(squareFor({ left: 10, top: 10, right: 20, bottom: 20 }, sheet)).toMatchObject({ x: 15, y: 15, width: 240 });
  });

  it('never goes beyond the paper, also when the strokes did', () => {
    const corner = squareFor({ left: 400, top: 420, right: 900, bottom: 800 }, sheet);
    expect(corner.x + corner.width / 2).toBeLessThanOrEqual(sheet.width / 2);
    expect(corner.y + corner.height / 2).toBeLessThanOrEqual(sheet.height / 2);
    expect(squareFor({ left: -2000, top: -2000, right: 2000, bottom: 2000 }, sheet)).toEqual({ x: 0, y: 0, width: 934, height: 934 });
    expect(squareFor(undefined, sheet).width).toBe(934);
  });

  it('knows from its name when it was started, and in which month', () => {
    const newYear = new Date(2026, 0, 1).getTime();
    expect(startOf(newId(newYear))).toBe(newYear);
    expect(monthOf(newYear) - monthOf(newYear - 1)).toBe(1);
    expect(monthOf(newYear)).toBe(2026 * 12);
  });

  it('has weeks from Monday to Sunday, also at the turn of a year', () => {
    const days = (...date: [number, number, number, number]) => weekOf(new Date(...date).getTime()).map((day) => day.toDateString());
    const [monday, sunday] = [days(2026, 11, 28, 0), days(2027, 0, 3, 23)];
    expect(monday).toEqual(sunday);
    expect([monday.length, monday[0], monday[3], monday[4], monday[6]]).toEqual([
      7, 'Mon Dec 28 2026', 'Thu Dec 31 2026', 'Fri Jan 01 2027', 'Sun Jan 03 2027',
    ]);
  });

  it('says what there is of a day', () => {
    const page = (name: string) => ({ id: 'a', started: 1, name, used: {} });
    expect(inWords('3 May', [page('Pear')])).toBe('3 May, Pear');
    expect(inWords('3 May', [page('')])).toBe('3 May, no name');
    expect(inWords('3 May', [page('Pear'), page('')])).toBe('3 May, 2 pages');
  });
});
