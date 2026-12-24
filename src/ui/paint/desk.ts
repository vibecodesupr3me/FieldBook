// What the person paints with. It comes back with the painting.
import { paints, type Tool } from '../../engine';
import type { Platform } from '../../platform';

export const tools = [
  ['brush', 'Brush'],
  ['water', 'Water'],
  ['lift', 'Lift'],
] as const satisfies readonly (readonly [Tool, string])[];

/** For the very first page. */
export const firstPaints = ['violet', 'coral', 'yellow', 'indigo', 'teal'].map(
  (id) => paints.find((paint) => paint.id === id)!,
);

export interface Desk {
  paintId: string;
  tool: (typeof tools)[number][0];
}

const key = 'field-book.desk';

/** Anything that is missing or makes no sense gets its usual value. */
export function readDesk(storage: Platform['storage']): Desk {
  let kept: Partial<Record<keyof Desk, unknown>> = {};
  try {
    kept = JSON.parse(storage.read(key) ?? '{}') ?? {};
  } catch {
    // Damaged, so as if there were none.
  }
  return {
    paintId: (firstPaints.find(({ id }) => id === kept.paintId) ?? firstPaints[0]!).id,
    tool: (tools.find(([tool]) => tool === kept.tool) ?? tools[0])[0],
  };
}

export const writeDesk = (storage: Platform['storage'], desk: Desk) => storage.write(key, JSON.stringify(desk));
