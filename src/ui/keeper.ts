// Keeps a painting in the phone's storage while it is made, and opens it again.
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
//
// Every painting is a page of its own and stays, until the person throws it away. Only a loose one
// is taken away when another sheet comes: one without a single stroke, or a demo from the lab.
import {
  pack, pathOf, unpack, type Action, type CopyReceiver, type EngineState, type Packed, type PaperKind,
  type Picture, type Piece, type SavedPainting,
} from '../engine';
import type { Platform } from '../platform';
import {
  aboutName, deskName, largeName, looseName, looseRoot, newId, noteName, PageWatcher, pictureName, startOf, toStore,
  type About, type StoredPicture,
} from './pages';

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
interface Stage extends StoredPicture {
  step: number;
  /** The time of day, in milliseconds since 1970. */
  at: number;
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

/** What was closed and is not stored yet. */
let closing: Promise<unknown> = Promise.resolve();
const moves = new WeakMap<Files, Promise<void>>();

/**
 * Call it before a page is opened, listed or started: then all that was painted before is
 * stored, and a painting from before version 30 is a page like the others.
 */
export async function allStored(files: Files): Promise<void> {
  await closing;
  const move = moves.get(files) ?? moveIn(files);
  moves.set(files, move);
  await move.catch((error: unknown) => {
    moves.delete(files); // the next one tries again
    throw error;
  });
}

/** The names of everything that is stored of these pages. */
async function namesOf(files: Files, ids: readonly string[]): Promise<string[]> {
  const parts = await Promise.all(ids.map((id) => files.names(folder(id))));
  return [...parts.flat(), ...ids.flatMap((id) => [noteName(id), aboutName(id), pictureName(id), largeName(id), looseName(id)])];
}

/**
 * Takes these pages away for good, all of them or none. Only for what the person chose. Do not put
 * a page on the desk while this runs, because it clears the desk when one of these lies there.
 */
export async function throwAway(files: Files, ids: readonly string[]): Promise<void> {
  await allStored(files);
  const changes = new Map((await namesOf(files, ids)).map((name) => [name, null]));
  const desk = (await files.read(deskName)) as { id: string } | undefined;
  if (desk && ids.includes(desk.id)) changes.set(deskName, null);
  await files.write(changes);
}

/** Until version 29 there was one painting. It becomes the first page, all of it or nothing. */
async function moveIn(files: Files): Promise<void> {
  const found = (await files.read(deskName)) as Latest | OldLatest | { id: string } | undefined;
  if (!found || !('sheet' in found)) return;
  const note = upToDate(found);
  const { id, sheet, recording } = note;
  const names = await files.names(folder(id));
  const watcher = new PageWatcher();
  let known = false;
  let strokes = 0;
  try {
    for (const action of (await readRecording(files, note, names))?.actions ?? []) {
      watcher.did(action);
      if (action.kind === 'begin') strokes += 1;
    }
    known = recording !== undefined;
  } catch {
    // Only the month needs it. The painting must open all the same.
  }
  const { width, height } = sheet;
  const all = { left: -width / 2, top: -height / 2, right: width / 2, bottom: height / 2 };
  const about: About = known ? watcher.about : { ...watcher.about, box: all };
  const newest = names.filter((name) => name.startsWith(picturesStart(id))).sort().at(-1);
  const stage = newest && ((await files.read(newest)) as Stage | undefined);
  const changes = new Map<string, unknown>([[noteName(id), note], [aboutName(id), about], [deskName, { id }]]);
  if (stage) changes.set(pictureName(id), stage);
  if (known && strokes === 0) changes.set(looseName(id), true);
  await files.write(changes);
}

/** A painting from the phone's storage. */
export interface Opened {
  painting: SavedPainting;
  latest: Latest;
  about: About;
  /** Nobody painted on it yet, so it goes when another sheet comes. */
  loose: boolean;
  /** The pieces that were put back. */
  places: Place[];
  log: Batch[];
  /** Everything that is stored of this painting. */
  names: string[];
  /** Pieces that were missing or damaged, and are left out. */
  bad: number;
}

/** Null when no page was ever started. */
async function readLatest(files: Files): Promise<Latest | null> {
  await allStored(files);
  const desk = (await files.read(deskName)) as { id: string } | undefined;
  if (!desk) return null;
  const note = (await files.read(noteName(desk.id))) as Latest | undefined;
  if (!note) throw new Error(`page ${desk.id} has no note`);
  return note;
}

/**
 * The page on the desk, or null when none was ever started. Fails when the phone cannot read
 * its storage.
 */
export async function openLast(files: Files): Promise<Opened | null> {
  const latest = await readLatest(files);
  if (!latest) return null;
  const { id } = latest;
  const [names, about, loose] = await Promise.all([
    files.names(folder(id)), files.read(aboutName(id)), files.read(looseName(id)),
  ]);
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
    about: (about as About | undefined) ?? { name: '', used: {} },
    loose: loose !== undefined,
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
 * The recording of the page on the desk, or null when it has none. Call it when no `Keeper`
 * is at work on that page.
 */
export async function openRecording(files: Files): Promise<Recording | null> {
  const latest = await readLatest(files);
  return latest && readRecording(files, latest, await files.names(folder(latest.id)));
}

async function readRecording(files: Files, latest: Latest, names: string[]): Promise<Recording | null> {
  if (!latest.recording) return null;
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
  private page = new PageWatcher();
  private isLoose = true;
  /** True while the lab paints by itself. Its strokes do not make a page. */
  private demo = false;
  /** Small files that changed. They go along with whatever is stored next. */
  private readonly fresh = new Map<string, unknown>();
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

  /** A page of its own from the first stroke on, but not from the strokes of a demo. */
  startNew(sheet: Sheet, demo = false) {
    const { width, height } = sheet;
    const copies: Copy[] = [{ number: 0, size: { width, height }, state: null, pieces: [] }];
    const recording = { strokes: 0, points: 0 };
    const id = newId(this.now());
    this.latest = { id, sheet, time: this.now(), copies, recording };
    this.demo = demo;
    this.isLoose = true;
    this.fresh.set(noteName(id), this.latest);
    this.fresh.set(aboutName(id), this.page.about);
    this.fresh.set(looseName(id), true);
    this.fresh.set(deskName, { id });
    this.store([]).then(() => this.track(this.tidy()), () => {});
  }

  /** The person paints on it, also if it began as a demo. */
  byHand() {
    this.demo = false;
    if (!this.isLoose) return;
    this.isLoose = false;
    this.fresh.set(looseName(this.latest!.id), null);
    this.storeSoon();
  }

  /** Nobody painted on it yet, so it goes when another sheet comes. */
  get loose(): boolean {
    return this.isLoose;
  }

  get about(): About {
    return this.page.about;
  }

  /** When the page was started, in milliseconds since 1970. */
  get started(): number {
    return startOf(this.latest!.id);
  }

  /** Resolves when the name is stored, together with everything painted until now. */
  rename(name: string): Promise<void> {
    this.page.about = { ...this.page.about, name };
    this.fresh.set(aboutName(this.latest!.id), this.page.about);
    return this.store([]);
  }

  /** For the month. The large one shows the page as it was before, so it goes. */
  async keepPicture(picture: Picture) {
    const stored = await toStore(picture);
    const { id } = this.latest!;
    if (!this.closed) await this.store([[pictureName(id), stored], [largeName(id), null]]);
  }

  /** For Home. */
  async keepLarge(picture: Picture) {
    const stored = await toStore(picture);
    if (!this.closed) await this.store([[largeName(this.latest!.id), stored]]);
  }

  /** Goes on with a painting that was opened, on this sheet. It can be larger than it was. */
  resume({ painting, latest, about, loose, places, log, names }: Opened, sheet: Sheet) {
    const copies = latest.copies.map((copy) => ({ ...copy, size: sizeOf(copy, latest.sheet) }));
    this.latest = { ...latest, sheet, copies };
    this.page = new PageWatcher(about);
    this.isLoose = loose;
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
    if (action.kind === 'begin' && !this.demo) this.byHand();
    if (this.page.did(action)) this.fresh.set(aboutName(this.latest!.id), this.page.about);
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
    // Once more, because everything depends on it: a loose page is taken away one day.
    if (!this.isLoose) changes.push([looseName(latest.id), null]);
    const over = this.log.filter((batch) => !log.includes(batch)).flatMap(({ actions }) => actions);
    if (latest.recording && over.length > 0) {
      const stretch: Stretch = { ...pack(over), sheet: latest.sheet };
      changes.push([`${strokesStart(latest.id)}${this.number()}`, stretch]);
      const { strokes, points } = count(over);
      latest.recording = {
        strokes: latest.recording.strokes + strokes, points: latest.recording.points + points,
      };
    }
    await this.store([[noteName(latest.id), latest], ...changes]);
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
  async keepStage(picture: Picture) {
    if (!this.recorded) return;
    const stage: Stage = { ...(await toStore(picture)), step: picture.step, at: this.now() };
    if (!this.closed) await this.store([[`${picturesStart(this.latest!.id)}${this.number()}`, stage]]);
  }

  /** Stores what was done just now, without waiting. For when the person leaves. */
  flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (this.waiting.length > 0 || this.fresh.size > 0) this.store([]).catch(() => {});
  }

  /** Resolves when everything is stored. `allStored` waits for it too. */
  close(): Promise<void> {
    this.closed = true;
    this.flush();
    const rest = async () => {
      while (this.open.size > 0) await Promise.allSettled([...this.open]);
    };
    const stored = rest();
    closing = Promise.all([closing, stored]);
    return stored;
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
    const fresh = [...this.fresh];
    const all = new Map<string, unknown>([
      ...fresh,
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
    // What changed again meanwhile still has to be stored.
    for (const [name, value] of fresh) if (this.fresh.get(name) === value) this.fresh.delete(name);
    const mine = folder(this.latest!.id);
    for (const [name, value] of all) {
      if (value === null) this.names.delete(name);
      else if (name.startsWith(mine)) this.names.add(name);
    }
    this.slowestWrite = Math.max(this.slowestWrite, this.now() - start);
  }

  /** Clears away the other loose sheets. Every other page stays. */
  private async tidy() {
    try {
      const loose = (await this.files.names(looseRoot)).filter((name) => name !== looseName(this.latest!.id));
      const ids = loose.map((name) => name.slice(looseRoot.length));
      const old = [...(await namesOf(this.files, ids)), ...(await this.files.names(oldRoot))];
      if (old.length > 0) await this.files.write(new Map(old.map((name) => [name, null])));
    } catch {
      // Only takes room. The next sheet tries again.
    }
  }
}
