import { describe, expect, it } from 'vitest';
import type { GraphicsInfo } from '../src/platform';
import { PenStats } from '../src/ui/check/penStats';
import {
  buildReport,
  parseSnapshots,
  record,
  stayedAlive,
  type Snapshot,
} from '../src/ui/check/report';

const graphics: GraphicsInfo = {
  webgl2: true,
  renderer: 'test',
  maxTextureSize: 4096,
  maxDrawBuffers: 8,
  canDrawTo: { rgba16f: true, rgba32f: false, rg16f: true, r16f: true },
  floatFiltering: false,
  floatBlending: false,
};

function snapshot(pageId: string, drew = true): Snapshot {
  const stats = new PenStats();
  if (drew) stats.begin({ time: 0, altitude: 1, azimuth: 0 });
  return {
    pageId,
    secondsAlive: 5,
    strokesOnPage: 1,
    sizeChanges: 0,
    graphicsLost: 0,
    screen: {
      viewport: { width: 466, height: 678 },
      screen: { width: 466, height: 678 },
      pixelRatio: 3,
      safeArea: { top: 1, right: 2, bottom: 3, left: 4 },
      orientation: 'portrait-primary',
      installed: true,
    },
    fold: { posture: null, segments: null },
    pen: stats.summary(),
  };
}

describe('results', () => {
  it('notices a page that was reloaded by folding', () => {
    expect(stayedAlive({ closed: snapshot('a') })).toBeNull();
    expect(stayedAlive({ closed: snapshot('a'), open: snapshot('a') })).toBe(true);
    expect(stayedAlive({ closed: snapshot('a'), open: snapshot('b') })).toBe(false);
  });

  it('keeps earlier Pencil numbers when a position is recorded again without drawing', () => {
    const once = record({}, 'open', snapshot('a'));
    const twice = record(once, 'open', snapshot('b', false));
    expect(twice.open?.pageId).toBe('b');
    expect(twice.open?.pen.strokes).toBe(1);
  });

  it('survives damaged saved results', () => {
    expect(parseSnapshots('{oops')).toEqual({});
    expect(parseSnapshots('[1]')).toEqual({});
    expect(parseSnapshots(null)).toEqual({});
  });

  it('reports every position, including missing ones', () => {
    const text = buildReport('phone', graphics, { closed: snapshot('a') });
    expect(text).toContain('Usable size: 466 x 678');
    expect(text).toContain('OPEN: not recorded');
    expect(text).toContain('HALF FOLDED: not recorded');
    expect(text).toContain('RGBA32F no');
  });
});
