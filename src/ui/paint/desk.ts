// What the person paints with. It comes back with the painting.
import { paints, type Tool } from '../../engine';
import type { Platform } from '../../platform';

export const tools = [
  ['brush', 'Brush'],
  ['water', 'Water'],
  ['lift', 'Lift'],
] as const satisfies readonly (readonly [Tool, string])[];

/** As many as the tray has room for. */
export const mostPaints = 9;
/** For the very first page. */
const firstPaints: readonly string[] = ['violet', 'coral', 'yellow', 'indigo', 'teal'];

export interface Desk {
  /** On the tray, in the order they were added. Never empty. */
  tray: readonly string[];
  /** The chosen one, always from the tray. */
  paintId: string;
  tool: (typeof tools)[number][0];
}

/** Puts a paint on the tray, or takes it off. One always stays. */
export function withPaint(desk: Desk, id: string): Desk {
  const { tray, paintId } = desk;
  const at = tray.indexOf(id);
  if (at < 0) return tray.length < mostPaints ? { ...desk, tray: [...tray, id] } : desk;
  if (tray.length === 1) return desk;
  const rest = tray.filter((other) => other !== id);
  // Without the chosen one, its neighbor is chosen.
  return { ...desk, tray: rest, paintId: paintId === id ? rest[Math.min(at, rest.length - 1)]! : paintId };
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
  const listed: unknown[] = Array.isArray(kept.tray) ? kept.tray : [];
  const known = [...new Set(listed)].filter((id): id is string => paints.some((paint) => paint.id === id));
  const tray = known.length > 0 ? known.slice(0, mostPaints) : firstPaints;
  return {
    tray,
    paintId: tray.find((id) => id === kept.paintId) ?? tray[0]!,
    tool: (tools.find(([tool]) => tool === kept.tool) ?? tools[0])[0],
  };
}

export const writeDesk = (storage: Platform['storage'], desk: Desk) => storage.write(key, JSON.stringify(desk));
