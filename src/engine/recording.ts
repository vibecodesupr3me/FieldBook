// How the strokes of a painting are kept for the replay: tightly packed, because the Pencil
// sends more than three hundred points a second. No graphics here, so it can be tested apart.
import type { Action, PenSample } from './types';

/**
 * Raise this whenever the same strokes would paint another picture than before. It is stored
 * with every recording, so a replay knows whether it can still match the painting.
 */
export const engineVersion = 1;

type With<Kind> = Extract<Action, { kind: Kind }>;
type Short =
  | Exclude<Action, With<'begin'> | With<'add'>>
  | Omit<With<'begin'>, 'first'>
  | (Omit<With<'add'>, 'samples'> & { count: number });

/** A stretch of a recording. */
export interface Packed {
  engine: number;
  actions: Short[];
  /** The points of all strokes, one after the other. */
  points: Float32Array;
}

const none: PenSample = { x: 0, y: 0, tilt: 0, azimuth: 0, speed: 0, time: 0 };
/** The order in which a point is stored. Never change it; new ones go at the end. */
const fields = Object.keys(none) as (keyof PenSample)[];

/** As exact as it is stored, so painting it again gives the same picture. */
export const storable = (sample: PenSample): PenSample => {
  const rounded = { ...none };
  for (const field of fields) rounded[field] = Math.fround(sample[field]);
  return rounded;
};

export function pack(actions: readonly Action[]): Packed {
  const samples: PenSample[] = [];
  const short = actions.map((action): Short => {
    if (action.kind === 'begin') {
      const { first, ...rest } = action;
      samples.push(first);
      return rest;
    }
    if (action.kind === 'add') {
      const { samples: more, ...rest } = action;
      samples.push(...more);
      return { ...rest, count: more.length };
    }
    return action;
  });
  const points = new Float32Array(samples.length * fields.length);
  samples.forEach((sample, i) => {
    fields.forEach((field, k) => (points[i * fields.length + k] = sample[field]));
  });
  return { engine: engineVersion, actions: short, points };
}

export function unpack({ actions, points }: Packed): Action[] {
  let at = 0;
  const next = (): PenSample => {
    const sample = { ...none };
    for (const field of fields) sample[field] = points[at++]!;
    return sample;
  };
  return actions.map((action): Action => {
    if (action.kind === 'begin') return { ...action, first: next() };
    if (action.kind === 'add') {
      const { count, ...rest } = action;
      return { ...rest, samples: Array.from({ length: count }, next) };
    }
    return action;
  });
}
