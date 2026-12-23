// Keeps the painting in the phone's storage while it is made, and opens it again.
//
// Two things are stored: copies of the page, piece by piece, and every stroke or setting
// since the last whole copy. A stroke is stored within half a second, so that is the most
// a crash can take. The note that a copy is whole comes last, so it never speaks of
// pieces that are missing.
import type { Action, CopyReceiver, EngineState, PaperKind, Piece, SavedPainting } from '../engine';
import type { Platform } from '../platform';

type Files = Platform['files'];
type Place = Pick<Piece, 'layer' | 'index'>;
type Change = [name: string, value: unknown];

export interface Sheet {
  width: number;
  height: number;
  paper: PaperKind;
}

/** The latest whole copy. */
interface Latest {
  id: string;
  sheet: Sheet;
  /** Counts the copies. What was done between copies 4 and 5 is stored under 4. */
  copy: number;
  /** The wet layer is kept in two places in turn, so a crash halfway leaves the one before. */
  turn: number;
  step: number;
  state: EngineState | null;
  time: number;
  wet: number[];
  dry: number[];
}

interface Kept {
  step: number;
  parts: Piece['parts'];
  sum: number;
}

/** Things done after copy number `copy`, in their order. */
interface Batch {
  copy: number;
  /** Its place among all batches, also when it had to be stored a second time. */
  place: number;
  tried: boolean;
  actions: Action[];
}

const root = 'painting/';
const latestName = `${root}latest`;
/** Where version 21 kept its test copies. */
const oldRoot = 'copy/';
/** Milliseconds before something done is stored. */
const soon = 500;

const pieceName = (id: string, turn: number, { layer, index }: Place) =>
  `${root}${id}/${layer === 'wet' ? `wet-${turn}` : 'dry'}/${index}`;
const digits = (value: number) => String(value).padStart(8, '0');
const actionsStart = (id: string) => `${root}${id}/actions/`;

/** Changes when any number in the piece does. */
function sumOf(parts: Piece['parts']): number {
  let sum = 2166136261;
  for (const part of parts) {
    if (part) for (const value of new Uint32Array(part.buffer)) sum = Math.imul(sum ^ value, 16777619);
    else sum = Math.imul(sum ^ 1, 16777619);
  }
  return sum >>> 0;
}

/** A painting from the phone's storage. */
export interface Opened {
  painting: SavedPainting;
  latest: Latest;
  /** Where actions are stored, oldest first. Those from before the copy are only left over. */
  notes: { name: string; copy: number }[];
  /** Pieces that were missing or damaged, and are left out. */
  bad: number;
}

/** Null when nothing was ever painted. Fails when the phone cannot read its storage. */
export async function openLast(files: Files): Promise<Opened | null> {
  const latest = (await files.read(latestName)) as Latest | undefined;
  if (!latest) return null;
  const { id, turn, step, state, wet, dry } = latest;
  const start = actionsStart(id);
  const notes = (await files.names(start))
    .sort()
    .map((name) => ({ name, copy: Number(name.slice(start.length).split('/')[0]) }));
  const since = notes.filter(({ copy }) => copy >= latest.copy);
  const actions = (await Promise.all(since.map(({ name }) => files.read(name)))) as Action[][];

  const places: Place[] = [
    ...wet.map((index): Place => ({ layer: 'wet', index })),
    ...dry.map((index): Place => ({ layer: 'dry', index })),
  ];
  const found = await Promise.all(
    places.map(async (place): Promise<Piece | null> => {
      const kept = (await files.read(pieceName(id, turn, place))) as Kept | undefined;
      // The finished picture may be newer, from a copy that was cut short. The engine knows.
      const fits = kept && (place.layer === 'dry' || kept.step === step);
      if (!fits || sumOf(kept.parts) !== kept.sum) return null;
      return { ...place, step: kept.step, parts: kept.parts };
    }),
  );
  const pieces = found.filter((piece) => piece !== null);
  return {
    painting: { state, pieces, actions: actions.flat() },
    latest,
    notes,
    bad: places.length - pieces.length,
  };
}

export class Keeper implements CopyReceiver {
  /** Whole copies stored since this sheet was opened. */
  copies = 0;
  /** True while a copy is on its way. */
  busy = false;
  private latest: Latest | null = null;
  /** The note of a new sheet, until it is stored. Goes along with whatever is stored next. */
  private fresh: Latest | null = null;
  private copy = 0;
  private notes: Opened['notes'] = [];
  private nextPlace = 0;
  private dry = new Set<number>();
  /** Done, but not stored yet. */
  private waiting: Batch[] = [];
  private readonly open = new Set<Promise<void>>();
  private storingActions = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private coming: { latest: Latest; started: number; all: number; arrived: number; failed: boolean } | null = null;
  private problem = '';
  private bytes = 0;
  private longest = 0;
  private slowestWrite = 0;

  constructor(
    private readonly files: Files,
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** An empty sheet takes the place of the painting that was kept until now. */
  startNew(sheet: Sheet) {
    const id = this.now().toString(36);
    this.latest = {
      id, sheet, copy: 0, turn: 0, step: 0, state: null, time: this.now(), wet: [], dry: [],
    };
    this.fresh = this.latest;
    this.store([]).then(() => this.track(this.tidy()), () => {});
  }

  /** Goes on with a painting that was opened. */
  resume({ latest, notes, painting }: Opened) {
    this.latest = latest;
    // Without the damaged ones, so they are reported once.
    this.dry = new Set(painting.pieces.filter(({ layer }) => layer === 'dry').map(({ index }) => index));
    this.notes = [...notes];
    this.copy = Math.max(latest.copy, notes.at(-1)?.copy ?? 0);
    this.nextPlace = 1 + Number(notes.at(-1)?.name.split('/').at(-1) ?? -1);
    void this.track(this.tidy());
  }

  did(action: Action) {
    const last = this.waiting.at(-1);
    if (last && !last.tried && last.copy === this.copy) last.actions.push(action);
    else {
      const place = this.nextPlace++;
      this.waiting.push({ copy: this.copy, place, tried: false, actions: [action] });
    }
    this.storeSoon();
  }

  begin({ step, pieces, state }: Parameters<CopyReceiver['begin']>[0]) {
    const { id, sheet, turn } = this.latest!;
    this.busy = true;
    this.copy += 1; // what was done until now belongs to the copy before
    this.coming = {
      latest: {
        id, sheet, copy: this.copy, turn: 1 - turn, step, state, time: 0, dry: [],
        wet: pieces.filter(({ layer }) => layer === 'wet').map(({ index }) => index),
      },
      started: this.now(),
      all: pieces.length,
      arrived: 0,
      failed: false,
    };
  }

  async keep(piece: Piece): Promise<void> {
    const coming = this.coming!;
    const { step, parts } = piece;
    coming.arrived += 1;
    for (const part of parts) this.bytes += part?.byteLength ?? 0;
    const kept: Kept = { step, parts, sum: sumOf(parts) };
    try {
      // A piece of the finished picture can only be used with everything done before it, so
      // `store` puts that in the same write.
      await this.store([[pieceName(coming.latest.id, coming.latest.turn, piece), kept]]);
    } catch (error) {
      coming.failed = true;
      throw error;
    }
    if (piece.layer === 'dry') this.dry.add(piece.index);
  }

  async end(): Promise<void> {
    const { latest, started, failed } = this.coming!;
    this.busy = false;
    if (failed) return; // the copy before stays, with everything done since
    latest.dry = [...this.dry];
    latest.time = this.now();
    const old = this.notes.filter(({ copy }) => copy < latest.copy);
    await this.store([[latestName, latest], ...old.map(({ name }): Change => [name, null])]);
    this.latest = latest;
    this.notes = this.notes.filter((note) => !old.includes(note));
    this.copies += 1;
    this.longest = Math.max(this.longest, this.now() - started);
  }

  /** Stores what was done just now, without waiting. For when the person leaves. */
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.waiting.length > 0 || this.fresh) this.store([]).catch(() => {});
  }

  /** Resolves when everything is stored. Call it before the painting is opened again. */
  async close() {
    this.closed = true;
    this.flush();
    while (this.open.size > 0) await Promise.allSettled([...this.open]);
  }

  /** For the person. */
  status(): string {
    if (this.problem) return 'Not saved, the phone may be full.';
    return this.waiting.length > 0 || this.storingActions > 0 ? 'Saving' : 'Saved';
  }

  /** Where it is, for the log: a crash then shows what was going on. */
  progress(): string {
    const { coming, copies } = this;
    return this.busy && coming ? `copy ${copies + 1}, ${coming.arrived} of ${coming.all} pieces` : `${copies} copies`;
  }

  report(): string[] {
    return [
      `${this.copies} copies, ${Math.round(this.bytes / 1e6)} MB, longest ${(this.longest / 1000).toFixed(1)} s, slowest writing ${this.slowestWrite} ms`,
      ...(this.problem ? [`failed: ${this.problem}`] : []),
    ];
  }

  private storeSoon() {
    if (this.closed) return;
    this.timer ??= setTimeout(() => this.flush(), soon);
  }

  /** Stores this together with everything done until now: all of it or nothing. */
  private store(changes: Change[]): Promise<void> {
    return this.track(this.write(changes));
  }

  /** `close` waits for this. */
  private track(work: Promise<void>): Promise<void> {
    this.open.add(work);
    const over = () => void this.open.delete(work);
    work.then(over, over);
    return work;
  }

  private async write(changes: Change[]) {
    const { id } = this.latest!;
    const batches = this.waiting;
    this.waiting = [];
    const notes = batches.map(({ copy, place }) => ({
      name: `${actionsStart(id)}${digits(copy)}/${digits(place)}`,
      copy,
    }));
    const start = this.now();
    this.storingActions += batches.length;
    try {
      await this.files.write(
        new Map([
          ...(this.fresh ? [[latestName, this.fresh] as Change] : []),
          ...batches.map(({ actions }, i): Change => [notes[i]!.name, actions]),
          ...changes,
        ]),
      );
    } catch (error) {
      this.problem = String(error);
      for (const batch of batches) batch.tried = true;
      this.waiting = [...batches, ...this.waiting];
      this.storeSoon();
      throw error;
    } finally {
      this.storingActions -= batches.length;
    }
    this.problem = '';
    this.fresh = null;
    this.notes.push(...notes);
    this.slowestWrite = Math.max(this.slowestWrite, this.now() - start);
  }

  /** Clears what is left of older sheets. */
  private async tidy() {
    const mine = `${root}${this.latest!.id}/`;
    try {
      const names = [...(await this.files.names(root)), ...(await this.files.names(oldRoot))];
      const old = names.filter((name) => name !== latestName && !name.startsWith(mine));
      if (old.length > 0) await this.files.write(new Map(old.map((name) => [name, null])));
    } catch {
      // Only takes room. The next sheet tries again.
    }
  }
}
