import { describe, expect, it } from 'vitest';
import type { Action, PenSample } from '../src/engine';
import { engineVersion, pack, storable, unpack } from '../src/engine/recording';
import { stepsIn } from '../src/engine/timeline';

const sample = (i: number): PenSample =>
  storable({ x: i / 3, y: -i / 7, tilt: 0.8, azimuth: 2.1, speed: 411.7, time: i * 2.9 });
const brush = { tool: 'brush' as const, size: 60, mix: [{ paintId: 'teal', amount: 1 }], water: 0.7, load: 0.55 };

describe('a recording', () => {
  it('gives back exactly what was packed', () => {
    const actions: Action[] = [
      { kind: 'drying', multiplier: 1.3, step: 0 },
      { kind: 'begin', brush, first: sample(1), moment: 1, at: 1_766_000_000_123, step: 4 },
      { kind: 'add', samples: [sample(2), sample(3)], step: 5 },
      { kind: 'add', samples: [], step: 6 },
      { kind: 'add', samples: [sample(4)], step: 6 },
      { kind: 'end', step: 7 },
      { kind: 'jump', to: 1, moment: 2, step: 30 },
      { kind: 'dry', step: 31 },
    ];
    const packed = structuredClone(pack(actions)); // as storage does
    expect(unpack(packed)).toEqual(actions);
    expect(packed.engine).toBe(engineVersion);
    expect(packed.points.byteLength).toBe(4 * 6 * 4);
  });

  it('counts the steps it takes to do it again, without what was undone', () => {
    expect(stepsIn([], 0, 0)).toBe(0);
    expect(stepsIn([{ kind: 'end', step: 10 }], 4, 25)).toBe(21);
    const path = [
      { kind: 'end' as const, step: 10 },
      { kind: 'skip' as const, step: 20, to: 100 },
      { kind: 'end' as const, step: 130 },
    ];
    expect(stepsIn(path, 0, 130)).toBe(50);
  });
});
