// Keeps the painting in the phone's storage while it is made, and opens it again.
//
// Two things are stored: copies of the page, piece by piece, and every stroke or setting
// since then. A stroke is stored within half a second, so that is the most a crash can
// take. The note that lists the copies comes last, so it never speaks of pieces that are
// missing, and no piece in it is ever written over.
//
// An older copy stays, from before the last stroke. Without it, a crash just after undo
// would bring the stroke back.
//
// For the replay, every stroke and setting since the first one stays too. Once the copies no
// longer need them, they are packed tightly and put away.
import {
  pack, pathOf, unpack, type Action, type CopyReceiver, type EngineState, type Packed, type PaperKind,
  type Picture, type Piece, type SavedPainting,
} from '../engine';
import type { Platform } from '../platform';

type Files = Platform['files'];
type Change = [name: string, value: unknown];

interface Size {
  width: number;
  height: number;
}

export interface Sheet extends Size {
  paper: PaperKind;
}

/** Where a piece is stored. */
type Place = Omit<Piece, 'parts'> & { name: string };

/** A whole copy of the page. */
interface Copy {
  /** Counts the copies. What was done between copies 4 and 5 is stored under 4. */
  number: number;
  /** Of the sheet then. Missing before version 24, when a sheet never grew. */
  size?: Size;
  /** Null for the empty sheet. */
  state: EngineState | null;
  pieces: Place[];
}

interface Latest {
  id: string;
  sheet: Sheet;
  time: number;
  /** Oldest first. */
  copies: Copy[];
  /**
   * What was packed for the replay so far. Missing when the painting began before version 25:
   * then its first strokes are gone, and nothing is recorded.
   */
  recording?: { strokes: number; points: number };
}

/** A stretch of the recording, as it is stored. */
interface Stretch extends Packed {
  sheet: Sheet;
}

/** A small picture of the painting at a pause, for the replay. */
interface Stage extends Omit<Picture, 'file'> {
  /** The time of day, in milliseconds since 1970. */
  at: number;
  type: string;
  bytes: ArrayBuffer;
}

/** The same note, as version 22 wrote it. */
interface OldLatest extends Omit<Latest, 'copies'> {
  copy: number;
  turn: number;
  state: EngineState | null;
  wet: number[];
  dry: number[];
}

interface Kept {
  parts: Piece['parts'];
  sum: number;
}

/** Things done after copy number `copy`, in their order. */
interface Batch {
  copy: number;
  name: string;
  tried: boolean;
  actions: Action[];
}

const root = 'painting/';
const latestName = `${root}latest`;
/** Where version 21 kept its test copies. */
const oldRoot = 'copy/';
/** Milliseconds before something done is stored. */
const soon = 500;

const folder = (id: string) => `${root}${id}/`;
const actionsStart = (id: string) => `${folder(id)}actions/`;
/** What is here stays as long as the painting. */
const replay = (id: string) => `${folder(id)}replay/`;
const strokesStart = (id: string) => `${replay(id)}strokes/`;
const picturesStart = (id: string) => `${replay(id)}pictures/`;
const digits = (value: number) => String(value).padStart(8, '0');
const key = (index: number, version: number) => `${index}/${version}`;

/** Changes when any number in the piece does. */
function sumOf(parts: Piece['parts']): number {
  let sum = 2166136261;
  for (const part of parts) {
    if (part) for (const value of new Uint32Array(part.buffer)) sum = Math.imul(sum ^ value, 16777619);
    else sum = Math.imul(sum ^ 1, 16777619);
  }
  return sum >>> 0;
}

function upToDate(note: Latest | OldLatest): Latest {
  if ('copies' in note) return note;
  const { id, sheet, time, copy, turn, state, wet, dry } = note;
  const pieces = [
    ...wet.map((index): Place => ({ layer: 'wet', index, version: 0, name: `${folder(id)}wet-${turn}/${index}` })),
    ...dry.map((index): Place => ({ layer: 'dry', index, version: 1, name: `${folder(id)}dry/${index}` })),
  ];
  return { id, sheet, time, copies: [{ number: copy, state, pieces }] };
}

const sizeOf = ({ size }: Copy, { width, height }: Sheet): Size => size ?? { width, height };

/** Everything done since the oldest copy. */
async function readLog(files: Files, { id, copies }: Latest, names: string[]): Promise<Batch[]> {
  const start = actionsStart(id);
  const all = await Promise.all(
    names
      .filter((name) => name.startsWith(start))
      .sort()
      .map(async (name): Promise<Batch> => {
        const copy = Number(name.slice(start.length).split('/')[0]);
        const actions = copy < copies[0]!.number ? [] : await files.read(name);
        return { copy, name, tried: false, actions: actions as Action[] };
      }),
  );
  return all.filter(({ copy }) => copy >= copies[0]!.number);
}

const count = (actions: readonly Action[]) => ({
  strokes: actions.filter(({ kind }) => kind === 'begin').length,
  points: actions.reduce(
    (sum, action) => sum + (action.kind === 'add' ? action.samples.length : action.kind === 'begin' ? 1 : 0), 0,
  ),
});

const since = (log: readonly Batch[], { number }: Copy) =>
  pathOf(log.filter(({ copy }) => copy >= number).flatMap(({ actions }) => actions));

/** A painting from the phone's storage. */
export interface Opened {
  painting: SavedPainting;
  latest: Latest;
  /** The pieces that were put back. */
  places: Place[];
  log: Batch[];
  /** Everything that is stored of this painting. */
  names: string[];
  /** Pieces that were missing or damaged, and are left out. */
  bad: number;
}

/** Null when nothing was ever painted. Fails when the phone cannot read its storage. */
export async function openLast(files: Files): Promise<Opened | null> {
  const note = (await files.read(latestName)) as Latest | OldLatest | undefined;
  if (!note) return null;
  const latest = upToDate(note);
  const names = await files.names(folder(latest.id));
  const log = await readLog(files, latest, names);

  // The newest copy, unless a stroke in it was undone.
  const ways = latest.copies.map((copy) => ({ copy, ...since(log, copy) }));
  const { copy, path } = ways.findLast(({ whole }) => whole) ?? ways[0]!;
  const found = await Promise.all(
    copy.pieces.map(async (place) => {
      const kept = (await files.read(place.name)) as Kept | undefined;
      return kept && sumOf(kept.parts) === kept.sum ? { place, parts: kept.parts } : null;
    }),
  );
  const good = found.filter((piece) => piece !== null);
  return {
    painting: {
      size: sizeOf(copy, latest.sheet),
      state: copy.state,
      pieces: good.map(({ place: { layer, index, version }, parts }) => ({ layer, index, version, parts })),
      actions: path,
    },
    latest,
    places: good.map(({ place }) => place),
    log,
    names,
    bad: found.length - good.length,
  };
}

/** Everything that was ever done on a sheet, also what was undone. */
export interface Recording {
  /** As it was in the end. */
  sheet: Sheet;
  /** Versions of the engine that painted it. */
  engines: number[];
  actions: Action[];
}

/**
 * The recording of the stored painting, or null when it has none. Call it when no `Keeper`
 * is at work on that painting.
 */
export async function openRecording(files: Files): Promise<Recording | null> {
  const latest = (await files.read(latestName)) as Latest | undefined;
  if (!latest?.recording) return null;
  const names = await files.names(folder(latest.id));
  const start = strokesStart(latest.id);
  const stretches = await Promise.all(
    names.filter((name) => name.startsWith(start)).sort().map((name) => files.read(name) as Promise<Stretch>),
  );
  // The newest strokes are not packed yet.
  const newest = pack((await readLog(files, latest, names)).flatMap(({ actions }) => actions));
  const all = [...stretches, newest];
  return {
    sheet: latest.sheet,
    engines: [...new Set(all.map(({ engine }) => engine))],
    actions: all.flatMap(unpack),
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
  /** Counts the files, so that none ever has the name of another. */
  private next = 0;
  private names = new Set<string>();
  /** Dry pieces that are stored, by place and version. */
  private dry = new Map<string, Place>();
  /** What was done since the oldest copy, and what of it is not stored yet. */
  private log: Batch[] = [];
  private waiting: Batch[] = [];
  private readonly open = new Set<Promise<void>>();
  private storingActions = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private closed = false;
  private coming: {
    copy: Copy;
    listed: readonly Omit<Piece, 'parts'>[];
    wet: Map<number, Place>;
    all: number;
    arrived: number;
    failed: boolean;
    took: number;
    last: number;
  } | null = null;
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
    const { width, height } = sheet;
    const copies: Copy[] = [{ number: 0, size: { width, height }, state: null, pieces: [] }];
    const recording = { strokes: 0, points: 0 };
    this.latest = { id: this.now().toString(36), sheet, time: this.now(), copies, recording };
    this.fresh = this.latest;
    this.store([]).then(() => this.track(this.tidy()), () => {});
  }

  /** Goes on with a painting that was opened, on this sheet. It can be larger than it was. */
  resume({ painting, latest, places, log, names }: Opened, sheet: Sheet) {
    const copies = latest.copies.map((copy) => ({ ...copy, size: sizeOf(copy, latest.sheet) }));
    this.latest = { ...latest, sheet, copies };
    this.log = [...log];
    this.names = new Set(names);
    const { size } = painting;
    // On a larger sheet the pieces are others, so all of them have to be stored anew.
    if (size.width === sheet.width && size.height === sheet.height) {
      // Without the damaged ones, so they are reported once.
      for (const place of places) {
        if (place.layer === 'dry') this.dry.set(key(place.index, place.version), place);
      }
    }
    this.copy = Math.max(latest.copies.at(-1)!.number, ...log.map(({ copy }) => copy));
    this.next = 1 + Math.max(-1, ...names.map((name) => Number(name.split('/').at(-1))));
    void this.track(this.tidy());
  }

  did(action: Action) {
    const last = this.waiting.at(-1);
    if (last && !last.tried && last.copy === this.copy) last.actions.push(action);
    else {
      const name = `${actionsStart(this.latest!.id)}${digits(this.copy)}/${this.number()}`;
      const batch = { copy: this.copy, name, tried: false, actions: [action] };
      this.waiting.push(batch);
      this.log.push(batch);
    }
    this.storeSoon();
  }

  has(index: number, version: number): boolean {
    return this.dry.has(key(index, version));
  }

  begin({ state, pieces }: Parameters<CopyReceiver['begin']>[0]) {
    this.busy = true;
    this.copy += 1; // what was done until now belongs to the copy before
    const { width, height } = this.latest!.sheet;
    this.coming = {
      copy: { number: this.copy, size: { width, height }, state, pieces: [] },
      listed: pieces,
      wet: new Map(),
      all: pieces.filter(({ layer, index, version }) => layer === 'wet' || !this.has(index, version)).length,
      arrived: 0,
      failed: false,
      took: 0,
      last: this.now(),
    };
  }

  async keep({ layer, index, version, parts }: Piece): Promise<void> {
    const coming = this.coming!;
    coming.arrived += 1;
    this.timeCopy();
    for (const part of parts) this.bytes += part?.byteLength ?? 0;
    const place: Place = { layer, index, version, name: `${folder(this.latest!.id)}pieces/${this.number()}` };
    const kept: Kept = { parts, sum: sumOf(parts) };
    try {
      await this.store([[place.name, kept]]);
    } catch (error) {
      coming.failed = true;
      throw error;
    }
    if (layer === 'dry') this.dry.set(key(index, version), place);
    else coming.wet.set(index, place);
  }

  async end(): Promise<void> {
    const { copy, listed, wet, failed, took } = this.coming!;
    this.timeCopy();
    this.busy = false;
    if (failed) return; // the copies before stay, with everything done since
    copy.pieces = listed.map(({ layer, index, version }) =>
      layer === 'wet' ? wet.get(index)! : this.dry.get(key(index, version))!,
    );
    const older = this.latest!.copies.findLast((each) => {
      const { path, whole } = since(this.log, each);
      return whole && path.some(({ kind }) => kind === 'begin');
    });
    const copies = older ? [older, copy] : [copy];
    const latest = { ...this.latest!, time: this.now(), copies };
    const log = this.log.filter((batch) => batch.copy >= copies[0]!.number);
    const needed = new Set([...copies.flatMap(({ pieces }) => pieces), ...log].map(({ name }) => name));
    const old = [...this.names, ...this.log.map(({ name }) => name)].filter(
      (name) => !needed.has(name) && !name.startsWith(replay(latest.id)),
    );
    const changes = old.map((name): Change => [name, null]);
    const over = this.log.filter((batch) => !log.includes(batch)).flatMap(({ actions }) => actions);
    if (latest.recording && over.length > 0) {
      const stretch: Stretch = { ...pack(over), sheet: latest.sheet };
      changes.push([`${strokesStart(latest.id)}${this.number()}`, stretch]);
      const { strokes, points } = count(over);
      latest.recording = {
        strokes: latest.recording.strokes + strokes, points: latest.recording.points + points,
      };
    }
    await this.store([[latestName, latest], ...changes]);
    this.latest = latest;
    this.log = this.log.filter(({ name }) => !old.includes(name));
    for (const [place, { name }] of this.dry) if (!needed.has(name)) this.dry.delete(place);
    this.copies += 1;
    this.longest = Math.max(this.longest, took);
  }

  /** Whether this painting can be replayed: every stroke since the first is stored. */
  get recorded(): boolean {
    return this.latest?.recording !== undefined;
  }

  /** Keeps a small picture of the painting for the replay. */
  async keepStage({ file, ...rest }: Picture) {
    if (!this.recorded) return;
    const stage: Stage = { ...rest, at: this.now(), type: file.type, bytes: await file.arrayBuffer() };
    if (!this.closed) await this.store([[`${picturesStart(this.latest!.id)}${this.number()}`, stage]]);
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

  /** True while the phone refuses to store something. It is tried again and again. */
  get failing(): boolean {
    return this.problem !== '';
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
      this.recordingReport(),
      ...(this.problem ? [`failed: ${this.problem}`] : []),
    ];
  }

  private recordingReport(): string {
    const { id = '', recording } = this.latest ?? {};
    if (!recording) return 'no recording, because this painting began before version 25';
    const newest = count(this.log.flatMap(({ actions }) => actions));
    const pictures = [...this.names].filter((name) => name.startsWith(picturesStart(id))).length;
    return `recording of ${recording.strokes + newest.strokes} strokes with ${recording.points + newest.points} points, ${pictures} small pictures`;
  }

  private number() {
    return digits(this.next++);
  }

  /** Leaves out pauses, such as when the app is in the background. */
  private timeCopy() {
    const coming = this.coming!;
    coming.took += Math.min(1000, this.now() - coming.last);
    coming.last = this.now();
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
    const batches = this.waiting;
    this.waiting = [];
    const all = new Map<string, unknown>([
      ...(this.fresh ? [[latestName, this.fresh] as Change] : []),
      ...batches.map(({ name, actions }): Change => [name, actions]),
      ...changes,
    ]);
    const start = this.now();
    this.storingActions += batches.length;
    try {
      await this.files.write(all);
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
    for (const [name, value] of all) {
      if (value === null) this.names.delete(name);
      else if (name !== latestName) this.names.add(name);
    }
    this.slowestWrite = Math.max(this.slowestWrite, this.now() - start);
  }

  /** Clears what is left of older sheets. */
  private async tidy() {
    const mine = folder(this.latest!.id);
    try {
      const names = [...(await this.files.names(root)), ...(await this.files.names(oldRoot))];
      const old = names.filter((name) => name !== latestName && !name.startsWith(mine));
      if (old.length > 0) await this.files.write(new Map(old.map((name) => [name, null])));
    } catch {
      // Only takes room. The next sheet tries again.
    }
  }
}
