import { describe, expect, it } from 'vitest';
import { WetTiles } from '../src/engine/wetTiles';

const second = 1 / 60;
const pass = (tiles: WetTiles, seconds: number, speed = 1) => {
  for (let i = 0; i < Math.round(seconds * 60); i += 1) tiles.pass(second * speed);
};
const middle = 5 * 10 + 5;

describe('the wet tiles', () => {
  it('keeps a wash wet for about a minute, then lets go of it', () => {
    const tiles = new WetTiles(10, 10);
    tiles.beginStroke(0.35);
    tiles.touch(middle, 1.05, 30, 25);
    expect(tiles.seconds()).toBeGreaterThan(50);
    expect(tiles.seconds()).toBeLessThan(62);
    pass(tiles, 55);
    expect(tiles.active(middle)).toBe(true);
    pass(tiles, 15);
    expect(tiles.seconds()).toBe(0);
    expect(tiles.anyActive()).toBe(false);
  });

  it('expects a fine line to dry much sooner than a wash', () => {
    const tiles = new WetTiles(10, 10);
    tiles.beginStroke(0.35);
    tiles.touch(middle, 1.05, 1.5, 25);
    expect(tiles.seconds()).toBeLessThan(25);
  });

  it('wets a spot once in a stroke, and more in the next one', () => {
    const tiles = new WetTiles(10, 10);
    tiles.beginStroke(0.35);
    tiles.touch(middle, 1, 30, 25);
    const once = tiles.seconds();
    tiles.touch(middle, 1, 30, 25);
    expect(tiles.seconds()).toBe(once);
    tiles.beginStroke(0.35);
    tiles.touch(middle, 1, 30, 25);
    expect(tiles.seconds()).toBeGreaterThan(once + 3);
  });

  it('follows deep water onto dry paper, but not a normal wash', () => {
    const reach = (water: number) => {
      const tiles = new WetTiles(10, 10);
      tiles.beginStroke(1);
      tiles.touch(middle, water, 30, 25);
      pass(tiles, 40);
      return tiles.active(middle + 1);
    };
    expect(reach(1)).toBe(false);
    expect(reach(3)).toBe(true);
  });

  it('hands over dry paint once everything is dried at once', () => {
    const tiles = new WetTiles(10, 10);
    tiles.beginStroke(0.35);
    tiles.touch(middle, 1, 30, 25);
    pass(tiles, 5);
    expect(tiles.toFinish()).toEqual([]);
    tiles.dryAll();
    expect(tiles.toFinish()).toContain(middle);
    expect(tiles.toFinish()).toEqual([]);
    expect(tiles.seconds()).toBe(0);
  });

  it('offers paint again and again while it may be drying', () => {
    const tiles = new WetTiles(10, 10);
    tiles.beginStroke(0.35);
    tiles.touch(middle, 1, 30, 25);
    pass(tiles, 10);
    expect(tiles.toFinish()).toEqual([]);
    pass(tiles, 10);
    expect(tiles.toFinish()).toContain(middle);
    pass(tiles, 1);
    expect(tiles.toFinish()).toContain(middle);
  });

  it('looks at a lifted spot for a moment without calling it wet', () => {
    const tiles = new WetTiles(10, 10);
    tiles.beginStroke(0.35);
    tiles.touchDry(middle);
    expect(tiles.active(middle)).toBe(true);
    expect(tiles.seconds()).toBe(0);
    pass(tiles, 4);
    expect(tiles.anyActive()).toBe(false);
  });
});
