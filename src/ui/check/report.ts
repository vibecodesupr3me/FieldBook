import type { FoldInfo, GraphicsInfo, ScreenInfo } from '../../platform';
import type { PenSummary } from './penStats';

export const positions = ['closed', 'open', 'half folded'] as const;
export type Position = (typeof positions)[number];

export interface Snapshot {
  /** Changes whenever the page is loaded again. */
  pageId: string;
  secondsAlive: number;
  strokesOnPage: number;
  sizeChanges: number;
  graphicsLost: number;
  screen: ScreenInfo;
  fold: FoldInfo;
  pen: PenSummary;
}

export type Snapshots = Partial<Record<Position, Snapshot>>;

/** Recording a position again without drawing keeps the Pencil numbers it already had. */
export function record(all: Snapshots, position: Position, next: Snapshot): Snapshots {
  const before = all[position];
  const keepPen = before && next.pen.strokes === 0;
  return { ...all, [position]: keepPen ? { ...next, pen: before.pen } : next };
}

/** Did the page survive folding? Null until two positions are recorded. */
export function stayedAlive(all: Snapshots): boolean | null {
  const ids = Object.values(all).map((snapshot) => snapshot.pageId);
  return ids.length < 2 ? null : new Set(ids).size === 1;
}

/** Reads saved results, ignoring anything damaged. */
export function parseSnapshots(text: string | null): Snapshots {
  try {
    const value: unknown = JSON.parse(text ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Snapshots) : {};
  } catch {
    return {};
  }
}

const yes = (value: boolean) => (value ? 'yes' : 'no');

export const describeFold = ({ posture, segments }: FoldInfo) =>
  `posture ${posture ?? 'not supported'}, segments ${
    segments
      ? segments.map((s) => `${s.width}x${s.height} at ${s.x},${s.y}`).join(' + ') || 'none'
      : 'not supported'
  }`;

export const describeTouches = (pen: PenSummary) =>
  `${pen.touchesDuringStroke} while the Pencil was down, ${pen.touchesOutsideStroke} at other times`;

export const describeTilt = (pen: PenSummary) =>
  pen.tilt ? `${pen.tilt.min} to ${pen.tilt.max} degrees from upright` : 'no Pencil yet';

function section(position: Position, s: Snapshot | undefined): string[] {
  if (!s) return [`${position.toUpperCase()}: not recorded`];
  const { screen, pen } = s;
  const { top, right, bottom, left } = screen.safeArea;
  return [
    position.toUpperCase(),
    `  Usable size: ${screen.viewport.width} x ${screen.viewport.height}`,
    `  Screen size: ${screen.screen.width} x ${screen.screen.height}, pixel ratio ${screen.pixelRatio}, ${screen.orientation}`,
    `  Safe edges: top ${top}, right ${right}, bottom ${bottom}, left ${left}`,
    `  From Home Screen: ${yes(screen.installed)}`,
    `  Fold: ${describeFold(s.fold)}`,
    `  Page: ${s.pageId}, open ${s.secondsAlive}s, ${s.sizeChanges} size changes, ${s.strokesOnPage} strokes kept, graphics lost ${s.graphicsLost} times`,
    `  Pencil: ${pen.strokes} strokes, ${pen.points} points, ${pen.pointsPerSecond} points/s in ${pen.eventsPerSecond} events/s, ${pen.cancelled} cut short`,
    `  Tilt: ${describeTilt(pen)}, ${pen.directionsSeen} of 8 directions`,
    `  Touches: ${describeTouches(pen)}`,
  ];
}

export function buildReport(device: string, graphics: GraphicsInfo, all: Snapshots): string {
  const alive = stayedAlive(all);
  const can = graphics.canDrawTo;
  return [
    'FIELD BOOK DEVICE CHECK',
    `Device: ${device}`,
    `Page stayed alive: ${alive === null ? 'record two positions to find out' : yes(alive)}`,
    `WebGL2: ${yes(graphics.webgl2)}, ${graphics.renderer}, largest texture ${graphics.maxTextureSize}, ${graphics.maxDrawBuffers} draw buffers`,
    `Can draw to: RGBA16F ${yes(can.rgba16f)}, RGBA32F ${yes(can.rgba32f)}, RG16F ${yes(can.rg16f)}, R16F ${yes(can.r16f)}`,
    `32-bit float: filtering ${yes(graphics.floatFiltering)}, blending ${yes(graphics.floatBlending)}`,
    ...positions.flatMap((position) => ['', ...section(position, all[position])]),
  ].join('\n');
}
