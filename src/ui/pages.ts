// The pages in the phone's storage, as the month and Home need them. The painting itself is
// kept by `Keeper` in keeper.ts, under names of its own.
//
// Nothing here ever takes a page away. That happens in two places in keeper.ts: `throwAway`, for the
// pages the person chose in the month, and `Keeper`, for one that is marked as loose: a sheet
// without a single stroke, or a demo from the lab.
import type { Action, BrushState, PenSample, Picture } from '../engine';
import type { Platform, Size } from '../platform';

type Files = Platform['files'];

/** Which page lies on the desk: `{ id }`. Until version 29 the only painting had its note here. */
export const deskName = 'painting/latest';
const root = 'page/';
/** What the painting is put back from. */
export const noteName = (id: string) => `${root}${id}/note`;
export const aboutName = (id: string) => `${root}${id}/about`;
export const pictureName = (id: string) => `${root}${id}/picture`;
/** For Home. Missing when only the small one is up to date. */
export const largeName = (id: string) => `${root}${id}/large`;
export const looseRoot = 'loose/';
export const looseName = (id: string) => `${looseRoot}${id}`;

/** Part of the sheet, in page units from its middle. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface About {
  /** From the person. Empty when they gave none. */
  name: string;
  /** Strokes with each paint. */
  used: Readonly<Record<string, number>>;
  /** Where the paint is. Missing when that is not known. */
  box?: Box;
}

/** A page in the month. */
export interface PageCard extends About {
  id: string;
  /** Milliseconds since 1970. A page belongs to the day it was started. */
  started: number;
}

/** A picture, as it is stored: its bytes, because Safari has had trouble with a Blob in its database. */
export interface StoredPicture extends Size {
  type: string;
  bytes: ArrayBuffer;
}

/** The time a page was started is its name in the storage. */
export const newId = (now: number) => now.toString(36);
export const startOf = (id: string) => parseInt(id, 36);

export async function toStore({ file, width, height }: Picture): Promise<StoredPicture> {
  return { type: file.type, bytes: await file.arrayBuffer(), width, height };
}

/** Every page that was painted on, the newest first. Wait for `allStored` before. */
export async function listPages(files: Files): Promise<PageCard[]> {
  const [names, loose] = await Promise.all([files.names(root), files.names(looseRoot)]);
  const ids = names
    .filter((name) => name.endsWith('/about'))
    .map((name) => name.split('/')[1]!)
    .filter((id) => !loose.includes(looseName(id)));
  const pages = await Promise.all(
    ids.map(async (id) => ({ id, started: startOf(id), ...((await files.read(aboutName(id))) as About) })),
  );
  return pages.sort((a, b) => b.started - a.started);
}

/** Null when there is none yet. `large` gives the small one when there is no other. */
export async function readPicture(files: Files, id: string, large = false): Promise<Blob | null> {
  const picture = ((large && (await files.read(largeName(id)))) || (await files.read(pictureName(id)))) as
    | StoredPicture
    | undefined;
  return picture ? new Blob([picture.bytes], { type: picture.type }) : null;
}

/** Puts a page on the desk, where the painting screen and the lab open it. */
export const putOnDesk = (files: Files, id: string) => files.write(new Map([[deskName, { id }]]));

/** The page on the desk, or null when none was ever started. Wait for `allStored` before. */
export const onDesk = async (files: Files): Promise<string | null> =>
  ((await files.read(deskName)) as { id: string } | undefined)?.id ?? null;

export const notOpened = 'The phone could not open this page. It may be full. Nothing was deleted.';

/** A day with its pages, for who cannot see the pictures. */
export const inWords = (day: string, pages: readonly PageCard[]) =>
  `${day}, ${pages.length > 1 ? `${pages.length} pages` : pages[0]!.name || 'no name'}`;

/** The days of the week of this moment, from Monday on. */
export function weekOf(now: number): Date[] {
  const day = new Date(now);
  const monday = day.getDate() - ((day.getDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, i) => new Date(day.getFullYear(), day.getMonth(), monday + i));
}

/** Months counted through all years, so the next one is always one more. */
export const monthOf = (time: number) => {
  const day = new Date(time);
  return day.getFullYear() * 12 + day.getMonth();
};

/** Adds the way of a brush of this size. */
function around(box: Box | undefined, samples: readonly PenSample[], size: number): Box | undefined {
  return samples.reduce<Box | undefined>((now, { x, y }) => {
    const [left, top, right, bottom] = [x - size / 2, y - size / 2, x + size / 2, y + size / 2];
    if (!now) return { left, top, right, bottom };
    return {
      left: Math.min(now.left, left),
      top: Math.min(now.top, top),
      right: Math.max(now.right, right),
      bottom: Math.max(now.bottom, bottom),
    };
  }, box);
}

/** Watches a page being painted, and writes down what the month shows of it. */
export class PageWatcher {
  private brush: BrushState | null = null;

  constructor(public about: About = { name: '', used: {} }) {}

  /** True when that changed something. */
  did(action: Action): boolean {
    if (action.kind === 'begin') this.brush = action.brush;
    const samples = action.kind === 'begin' ? [action.first] : action.kind === 'add' ? action.samples : [];
    // Water and Lift leave no color.
    if (!this.brush || this.brush.mix.length === 0 || samples.length === 0) return false;
    const used = { ...this.about.used };
    if (action.kind === 'begin') for (const { paintId } of this.brush.mix) used[paintId] = (used[paintId] ?? 0) + 1;
    this.about = { ...this.about, used, box: around(this.about.box, samples, this.brush.size) };
    return true;
  }
}

/** A small painting is not blown up beyond this, in page units. */
const smallest = 240;
/** Wet paint runs a little further than the brush went. */
const margin = 24;

/** The square of the sheet to show in the month: all of the painting, and no more than needed. */
export function squareFor(box: Box | undefined, sheet: Size) {
  const most = Math.min(sheet.width, sheet.height);
  if (!box) return { x: 0, y: 0, width: most, height: most };
  // Strokes can go on beyond the paper.
  const cut = (value: number, half: number) => Math.min(half, Math.max(-half, value));
  const [left, right] = [cut(box.left, sheet.width / 2), cut(box.right, sheet.width / 2)];
  const [top, bottom] = [cut(box.top, sheet.height / 2), cut(box.bottom, sheet.height / 2)];
  const side = Math.min(most, Math.max(smallest, right - left + 2 * margin, bottom - top + 2 * margin));
  return {
    x: cut((left + right) / 2, (sheet.width - side) / 2),
    y: cut((top + bottom) / 2, (sheet.height - side) / 2),
    width: side,
    height: side,
  };
}
