// Keeps copies of a painting in the phone's storage, and can tell whether one is whole.
// It does not put a painting back yet: that comes after the Duo has shown that reading
// and storing work.
import type { CopyReceiver, Piece } from '../engine';
import type { Platform } from '../platform';

type Files = Platform['files'];
type Place = Pick<Piece, 'layer' | 'index'>;

/** The latest whole copy. Written last, so it never speaks of pieces that are missing. */
interface Latest {
  id: string;
  /** The wet layer is kept twice in turn, so a crash halfway leaves the copy before. */
  turn: number;
  step: number;
  time: number;
  wet: number[];
  dry: number[];
}

interface Kept {
  step: number;
  parts: Piece['parts'];
  sum: number;
}

const root = 'copy/';
const latest = `${root}latest`;

/** Changes when any number in the piece does. */
function sumOf(parts: Piece['parts']): number {
  let sum = 2166136261;
  for (const part of parts) {
    if (part) for (const value of new Uint32Array(part.buffer)) sum = Math.imul(sum ^ value, 16777619);
    else sum = Math.imul(sum ^ 1, 16777619);
  }
  return sum >>> 0;
}

const nameOf = (id: string, turn: number, { layer, index }: Place) =>
  `${root}${id}/${layer === 'wet' ? `wet-${turn}` : 'dry'}/${index}`;

const seconds = (milliseconds: number) => `${(milliseconds / 1000).toFixed(1)} s`;

export class Keeper implements CopyReceiver {
  /** Whole copies stored so far. */
  copies = 0;
  /** True while a copy is on its way. */
  busy = false;
  private readonly id: string;
  private turn = 0;
  private step = 0;
  private started = 0;
  private all = 0;
  private arrived = 0;
  private writes: Promise<void>[] = [];
  private failed = false;
  private readonly dry = new Set<number>();
  private wet: number[] = [];
  private bytes = 0;
  private longest = 0;
  private largest = 0;
  private slowestWrite = 0;
  private problem = '';

  constructor(
    private readonly files: Files,
    /** Nothing is written before this is done, such as looking at the last copy. */
    private readonly after: Promise<unknown> = Promise.resolve(),
    private readonly now: () => number = () => Date.now(),
  ) {
    this.id = now().toString(36);
  }

  begin(step: number, pieces: readonly Place[]) {
    this.busy = true;
    this.turn = 1 - this.turn;
    this.step = step;
    this.started = this.now();
    this.all = pieces.length;
    this.arrived = 0;
    this.writes = [];
    this.wet = pieces.filter(({ layer }) => layer === 'wet').map(({ index }) => index);
  }

  keep(piece: Piece): Promise<void> {
    const { step, parts } = piece;
    this.arrived += 1;
    if (piece.layer === 'dry') this.dry.add(piece.index);
    for (const part of parts) this.bytes += part?.byteLength ?? 0;
    const kept: Kept = { step, parts, sum: sumOf(parts) };
    const write = this.write([[nameOf(this.id, this.turn, piece), kept]]);
    this.writes.push(write);
    return write;
  }

  end() {
    const { id, turn, step, started, wet, all, writes } = this;
    const dry = [...this.dry];
    void Promise.all(writes).then(async () => {
      // A piece that was not stored is not read again until it changes, so from then on
      // no copy of this sheet is whole.
      if (!this.failed) {
        const now: Latest = { id, turn, step, time: this.now(), wet, dry };
        await this.write([[latest, now]]);
      }
      if (this.failed) return;
      this.copies += 1;
      this.longest = Math.max(this.longest, this.now() - started);
      this.largest = Math.max(this.largest, all);
      if (this.copies === 1) await this.clearOthers();
    });
    this.busy = false;
  }

  /** Where it is, for the log: a crash then shows what was going on. */
  progress(): string {
    return this.busy
      ? `copy ${this.copies + 1}, ${this.arrived} of ${this.all} pieces`
      : `${this.copies} copies`;
  }

  report(): string[] {
    return [
      `${this.copies} copies stored, ${Math.round(this.bytes / 1e6)} MB read`,
      `largest copy ${this.largest} pieces, longest ${seconds(this.longest)}, slowest writing ${this.slowestWrite} ms`,
      ...(this.problem ? [`storing failed: ${this.problem}`] : []),
    ];
  }

  private async write(changes: [string, unknown][]) {
    await this.after;
    const start = this.now();
    try {
      await this.files.write(new Map(changes));
      this.slowestWrite = Math.max(this.slowestWrite, this.now() - start);
    } catch (error) {
      this.failed = true;
      this.problem ||= String(error);
    }
  }

  private async clearOthers() {
    const mine = `${root}${this.id}/`;
    const names = await this.files.names(root).catch(() => []);
    await this.write(
      names.filter((name) => name !== latest && !name.startsWith(mine)).map((name) => [name, null]),
    );
  }
}

export interface Found {
  time: number;
  pieces: number;
  /** Pieces that are missing, damaged or from another moment. */
  bad: number;
}

/** Looks at the last copy, as after the app was closed. Null when there is none. */
export async function lookAtLast(files: Files): Promise<Found | null> {
  const last = (await files.read(latest).catch(() => null)) as Latest | null | undefined;
  if (!last) return null;
  const { id, turn, step, time, wet, dry } = last;
  const places: Place[] = [
    ...wet.map((index): Place => ({ layer: 'wet', index })),
    ...dry.map((index): Place => ({ layer: 'dry', index })),
  ];
  let bad = 0;
  for (const place of places) {
    const kept = (await files.read(nameOf(id, turn, place)).catch(() => null)) as Kept | null | undefined;
    // Pieces of the finished picture may be newer, from a copy that was cut short.
    const fits = kept && (place.layer === 'dry' || kept.step === step);
    if (!fits || sumOf(kept.parts) !== kept.sum) bad += 1;
  }
  return { time, pieces: places.length, bad };
}
