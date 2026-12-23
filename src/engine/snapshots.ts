// Moments of the painting, put away on the graphics chip to go back to.
//
// The wet layer changes everywhere in every step, so each moment has its own copy of all
// that is wet. The finished picture changes in few places at a time, so moments share its
// pieces: one is put away only when it is about to change and a moment still needs it.
// Every look of a piece has a number, its version. 0 is bare paper.
import { makeProgram, makeTarget, makeTexture, type Program, type Rect } from './gl';
import { areaOf, pieceCount, pieceSize, piecesIn, scaled } from './pieces';
import { moveFragment, moveVertex } from './shaders';
import type { EngineState } from './types';

export interface Snapshot {
  state: EngineState;
  /** The version of every piece of the finished picture. */
  versions: Int32Array;
  /** Pieces of the wet layer, and which of its seven textures hold anything. */
  wet: number[];
  kinds: number[];
  /** Where those are: piece by piece, and in each piece kind by kind. */
  places: number[];
}

/** Gives up something that was put away. False when there is nothing left to give up. */
export type MakeRoom = () => boolean;

interface Spot {
  sheet: number;
  x: number;
  y: number;
}

/** From a texture to a texture, both in pixels. */
interface Move {
  to: Spot;
  from: Spot;
  width: number;
  height: number;
}

/** Places along a side of a sheet. One place holds a piece of the finished picture. */
const placesAcross = 8;
const placesInSheet = placesAcross ** 2;

export class Snapshots {
  /** The versions on the page now. */
  readonly versions: Int32Array;
  private newest = 0;
  private readonly side: number;
  private readonly partsInPlace: number;
  private readonly sheets: { texture: WebGLTexture; target: WebGLFramebuffer }[] = [];
  private free: number[] = [];
  private readonly stored = new Map<number, number>(); // the place of a version
  private readonly held = new Set<Snapshot>();
  private readonly mover: Program;
  private readonly shape: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly wetTargets: WebGLFramebuffer[][];

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly columns: number,
    private readonly rows: number,
    /** Pixels in a cell of the finished picture. */
    private readonly detail: number,
    /** Both sets of the wet layer. */
    private readonly sets: WebGLTexture[][],
    private readonly finished: { texture: WebGLTexture; target: WebGLFramebuffer },
    /** Make these parts bare and dry, in cells and in pixels of the finished picture. */
    private readonly bare: { wet(rects: Rect[]): void; finished(rects: Rect[]): void },
    private readonly note: (what: string) => void,
    /** Places to use at most. The sheets for them, of 19 MB each, are made when they are needed. */
    private readonly mostPlaces: number,
  ) {
    this.versions = new Int32Array(pieceCount(columns, rows));
    this.side = pieceSize * detail;
    this.partsInPlace = Math.floor(detail) ** 2;
    this.mover = makeProgram(gl, moveVertex, moveFragment);
    this.wetTargets = sets.map((set) => set.map((texture) => makeTarget(gl, [texture])));
    this.buffer = gl.createBuffer();
    this.shape = gl.createVertexArray();
    gl.bindVertexArray(this.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    [4, 2].forEach((size, place) => {
      gl.enableVertexAttribArray(place);
      gl.vertexAttribPointer(place, size, gl.FLOAT, false, 24, place * 16);
      gl.vertexAttribDivisor(place, 1);
    });
  }

  /** Puts this moment away. Null when there is no room, whatever is given up. */
  take(state: EngineState, set: number, used: boolean[], rects: Rect[], makeRoom: MakeRoom): Snapshot | null {
    const wet = [...new Set(rects.flatMap((rect) => piecesIn(rect, this.columns)))];
    const kinds = used.flatMap((is, i) => (is ? [i] : []));
    const count = Math.ceil((wet.length * kinds.length) / this.partsInPlace);
    while (this.room() < count) if (!makeRoom()) return null;
    const places = Array.from({ length: count }, () => this.place());
    const snapshot = { state, versions: this.versions.slice(), wet, kinds, places };
    this.held.add(snapshot);
    this.move(
      kinds.map((kind, k) => ({
        source: this.sets[set]![kind]!,
        moves: wet.map((index, w): Move => {
          const { x, y, width, height } = this.area(index);
          return { from: { sheet: 0, x, y }, to: this.partSpot(snapshot, w, k), width, height };
        }),
      })),
    );
    if (count > 0) this.note(`put away ${wet.length} x ${kinds.length}`);
    return snapshot;
  }

  /** Call before these pieces of the finished picture change. */
  change(pieces: number[], makeRoom: MakeRoom) {
    this.putAway(pieces, makeRoom);
    for (const index of pieces) this.versions[index] = this.newest += 1;
  }

  /** Makes the page look as it did. `rects` is what is wet now. Must not give up this snapshot. */
  restore(snapshot: Snapshot, rects: Rect[], makeRoom: MakeRoom) {
    const { versions, wet, kinds } = snapshot;
    const changed = [...versions.keys()].filter((index) => versions[index] !== this.versions[index]);
    this.putAway(changed, makeRoom);
    const paint = changed.filter((index) => versions[index] !== 0);
    this.bare.finished(
      changed.filter((index) => versions[index] === 0).map((index) => scaled(this.area(index), this.detail)),
    );
    this.fill(this.finished.target, this.detail, paint, (index) => this.spot(this.stored.get(versions[index]!)!));
    this.versions.set(versions);

    this.bare.wet(
      [...new Set(rects.flatMap((rect) => piecesIn(rect, this.columns)))].map((index) => this.area(index)),
    );
    const order = new Map(wet.map((index, w) => [index, w]));
    for (const targets of this.wetTargets) {
      kinds.forEach((kind, k) =>
        this.fill(targets[kind]!, 1, wet, (index) => this.partSpot(snapshot, order.get(index)!, k)),
      );
    }
    this.note(`go back ${wet.length} x ${kinds.length}, ${changed.length}`);
  }

  release(snapshot: Snapshot) {
    if (!this.held.delete(snapshot)) return;
    this.free.push(...snapshot.places);
    snapshot.versions.forEach((version, index) => {
      const place = this.stored.get(version);
      if (place === undefined || this.isHeld(index, version)) return;
      this.stored.delete(version);
      this.free.push(place);
    });
  }

  /** A piece that was stored on the phone is on the page again. */
  known(index: number, version: number) {
    this.versions[index] = version;
    this.newest = Math.max(this.newest, version);
  }

  /** Where to read a piece as it was in a snapshot that is still held. */
  finishedAt(index: number, version: number): { target: WebGLFramebuffer; x: number; y: number } {
    if (this.versions[index] === version) {
      const { x, y } = scaled(this.area(index), this.detail);
      return { target: this.finished.target, x, y };
    }
    return this.reading(this.spot(this.stored.get(version)!));
  }

  /** The same for one kind of one wet piece, counted within the snapshot. */
  wetAt(snapshot: Snapshot, w: number, k: number) {
    return this.reading(this.partSpot(snapshot, w, k));
  }

  /** Megabytes made, and in use. */
  size(): { made: number; used: number } {
    const each = (this.side ** 2 * 8) / 1e6;
    const made = this.sheets.length * placesInSheet;
    return { made: Math.round(made * each), used: Math.round((made - this.free.length) * each) };
  }

  stop() {
    const { gl } = this;
    this.sheets.forEach(({ texture, target }) => {
      gl.deleteFramebuffer(target);
      gl.deleteTexture(texture);
    });
    this.wetTargets.flat().forEach((target) => gl.deleteFramebuffer(target));
    gl.deleteBuffer(this.buffer);
  }

  private readonly area = (index: number) => areaOf(index, this.columns, this.rows);

  private room() {
    return this.mostPlaces - (this.sheets.length * placesInSheet - this.free.length);
  }

  private place(): number {
    if (this.free.length === 0) {
      const { gl } = this;
      const size = this.side * placesAcross;
      const texture = makeTexture(gl, gl.RGBA16F, size, size);
      const first = this.sheets.length * placesInSheet;
      this.sheets.push({ texture, target: makeTarget(gl, [texture]) });
      this.free = Array.from({ length: placesInSheet }, (_, i) => first + placesInSheet - 1 - i);
      this.note(`sheet ${this.sheets.length}`);
    }
    return this.free.pop()!;
  }

  private isHeld(index: number, version: number): boolean {
    for (const { versions } of this.held) if (versions[index] === version) return true;
    return false;
  }

  /** Keeps what the page shows here now, where a moment needs it. */
  private putAway(pieces: number[], makeRoom: MakeRoom) {
    const moves: Move[] = [];
    for (const index of pieces) {
      const version = this.versions[index]!;
      const needed = () => version !== 0 && !this.stored.has(version) && this.isHeld(index, version);
      // With nothing left to give up, no moment is left that could need it.
      while (needed() && this.room() === 0 && makeRoom());
      if (!needed() || this.room() === 0) continue;
      const place = this.place();
      this.stored.set(version, place);
      const { x, y, width, height } = scaled(this.area(index), this.detail);
      moves.push({ from: { sheet: 0, x, y }, to: this.spot(place), width, height });
    }
    if (moves.length === 0) return;
    this.move([{ source: this.finished.texture, moves }]);
    this.note(`keep ${moves.length}`);
  }

  private spot(place: number): Spot {
    const inSheet = place % placesInSheet;
    return {
      sheet: Math.floor(place / placesInSheet),
      x: (inSheet % placesAcross) * this.side,
      y: Math.floor(inSheet / placesAcross) * this.side,
    };
  }

  private partSpot({ kinds, places }: Snapshot, w: number, k: number): Spot {
    const part = w * kinds.length + k;
    const { sheet, x, y } = this.spot(places[Math.floor(part / this.partsInPlace)]!);
    const inPlace = part % this.partsInPlace;
    const wide = Math.floor(this.detail);
    return { sheet, x: x + (inPlace % wide) * pieceSize, y: y + Math.floor(inPlace / wide) * pieceSize };
  }

  private reading({ sheet, x, y }: Spot) {
    return { target: this.sheets[sheet]!.target, x, y };
  }

  /** From the page to the sheets. One sheet after the other, because changing over takes time. */
  private move(list: { source: WebGLTexture; moves: Move[] }[]) {
    const size = this.side * placesAcross;
    for (const sheet of new Set(list.flatMap(({ moves }) => moves.map(({ to }) => to.sheet)))) {
      for (const { source, moves } of list) {
        const here = moves.filter(({ to }) => to.sheet === sheet);
        if (here.length > 0) this.draw(source, this.sheets[sheet]!.target, size, size, here);
      }
    }
  }

  /** From the sheets to the page. */
  private fill(target: WebGLFramebuffer, by: number, pieces: number[], from: (index: number) => Spot) {
    const moves = pieces.map((index): Move => {
      const { x, y, width, height } = scaled(this.area(index), by);
      return { from: from(index), to: { sheet: 0, x, y }, width, height };
    });
    for (const sheet of new Set(moves.map((each) => each.from.sheet))) {
      this.draw(
        this.sheets[sheet]!.texture, target, this.columns * by, this.rows * by,
        moves.filter((each) => each.from.sheet === sheet),
      );
    }
  }

  private draw(source: WebGLTexture, target: WebGLFramebuffer, width: number, height: number, moves: Move[]) {
    const { gl, mover } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, width, height);
    mover.use();
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.uniform1i(mover.at('source'), 0);
    gl.uniform2f(mover.at('size'), width, height);
    gl.bindVertexArray(this.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    const numbers = moves.flatMap((m) => [m.to.x, m.to.y, m.width, m.height, m.from.x, m.from.y]);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(numbers), gl.STREAM_DRAW);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, moves.length);
  }
}
