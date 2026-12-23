// Reads the painting off the graphics chip in small pieces, so that it can be stored.
//
// The wet layer makes sense only as it was at one moment, because water runs from cell
// to cell. A copy takes a few seconds, so it starts from a snapshot of that moment.
import type { Snapshot, Snapshots } from './snapshots';
import { areaOf, pieceSize, scaled } from './pieces';
import type { CopyReceiver, Piece } from './types';

/** Steps of paint time between copies: what has to be painted again after a crash. */
const copyEvery = 300;
/** The same while paint only dries. Then a crash only leaves it a little wetter. */
const copyDryingEvery = 900;
/** Pieces the chip is working on at the same time. */
const mostAsked = 2;
/** Pieces read but not stored yet, so a slow phone does not pile them up. */
const mostUnkept = 4;

type Place = Omit<Piece, 'parts'> & {
  /** Its number within the wet pieces of the snapshot. */
  w: number;
};

interface Asked extends Omit<Piece, 'parts'> {
  buffer: WebGLBuffer;
  done: WebGLSync;
  /** Numbers in each part, 0 for a part that is not used. */
  lengths: number[];
}

export class Copier {
  private readonly type: number;
  private readonly bytes: number;
  private spare: WebGLBuffer[] = [];
  private asked: Asked[] = [];
  /** The copy that is being made, and what of it is still to be read. */
  private copy: { snapshot: Snapshot | null; queue: Place[] } | null = null;
  private copied: number | null = null;
  private touched = true;
  private unkept = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext,
    private readonly columns: number,
    private readonly rows: number,
    /** Pixels in a cell of the finished picture. */
    private readonly detail: number,
    finished: WebGLFramebuffer,
    private readonly snapshots: Snapshots,
    private readonly receiver: CopyReceiver,
    private readonly note: (what: string) => void,
  ) {
    // Half numbers are what the textures hold. Whole ones work everywhere, at twice the size.
    gl.bindFramebuffer(gl.FRAMEBUFFER, finished);
    const half = gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE) === gl.HALF_FLOAT;
    this.type = half ? gl.HALF_FLOAT : gl.FLOAT;
    this.bytes = half ? 2 : 4;
  }

  /** Something was done to the painting, so the next copy should not wait long. */
  touch() {
    this.touched = true;
  }

  /** The page went to another moment, so the stored copy is of no use: make one at once. */
  startOver() {
    this.cancel();
    this.copied = null;
  }

  /** Gives up the copy that is being made. False when there is none. */
  cancel(): boolean {
    if (!this.copy) return false;
    this.letGo();
    this.copy = null;
    this.copied = null;
    for (const { buffer, done } of this.asked) {
      this.gl.deleteSync(done);
      this.spare.push(buffer);
    }
    this.asked = [];
    return true;
  }

  /**
   * One frame's worth of reading. Never call this during a stroke. `still` when nothing
   * moves any more. True while there is more to do.
   */
  work(step: number, still: boolean, take: () => Snapshot | null): boolean {
    this.collect();
    if (!this.copy) {
      // The copy before must be stored to its very end, so two are never on their way at once.
      if (this.unkept > 0) return true;
      const last = this.copied;
      if (step === (last ?? 0)) return false;
      const wait = this.touched ? copyEvery : copyDryingEvery;
      if (last !== null && !still && step - last < wait) return true;
      const snapshot = take();
      if (!snapshot) return true;
      this.begin(snapshot, step);
    }
    const { queue } = this.copy!;
    if (queue.length > 0) {
      if (this.asked.length < mostAsked && this.asked.length + this.unkept < mostUnkept) {
        this.ask(queue.shift()!);
        if (queue.length === 0) this.letGo();
      }
    } else if (this.asked.length === 0 && this.unkept === 0) {
      this.letGo();
      this.copy = null;
      this.waitFor(this.receiver.end());
    }
    return true;
  }

  stop() {
    const { gl } = this;
    this.asked.forEach(({ buffer, done }) => {
      gl.deleteSync(done);
      gl.deleteBuffer(buffer);
    });
    this.spare.forEach((buffer) => gl.deleteBuffer(buffer));
    this.asked = [];
    this.spare = [];
    this.copy = null;
  }

  private letGo() {
    if (this.copy?.snapshot) this.snapshots.release(this.copy.snapshot);
    if (this.copy) this.copy.snapshot = null;
  }

  private waitFor(storing: Promise<void>) {
    this.unkept += 1;
    const over = () => void (this.unkept -= 1);
    storing.then(over, over);
  }

  private begin(snapshot: Snapshot, step: number) {
    this.copied = step;
    this.touched = false;
    const pieces: Place[] = [
      ...snapshot.wet.map((index, w): Place => ({ layer: 'wet', index, version: 0, w })),
      ...[...snapshot.versions].flatMap((version, index): Place[] =>
        version === 0 ? [] : [{ layer: 'dry', index, version, w: 0 }],
      ),
    ];
    this.receiver.begin({
      state: snapshot.state,
      pieces: pieces.map(({ layer, index, version }) => ({ layer, index, version })),
    });
    const queue = pieces.filter(
      ({ layer, index, version }) => layer === 'wet' || !this.receiver.has(index, version),
    );
    this.copy = { snapshot, queue };
  }

  /** Asks the chip for one piece, without waiting for it. */
  private ask({ layer, index, version, w }: Place) {
    const { gl, snapshots } = this;
    const snapshot = this.copy!.snapshot!;
    const wet = layer === 'wet';
    const { width, height } = scaled(areaOf(index, this.columns, this.rows), wet ? 1 : this.detail);
    const numbers = width * height * 4;
    const lengths = wet
      ? Array.from({ length: 7 }, (_, kind) => (snapshot.kinds.includes(kind) ? numbers : 0))
      : [numbers];

    let buffer = this.spare.pop();
    if (!buffer) {
      buffer = gl.createBuffer();
      const most = pieceSize ** 2 * 4 * Math.max(7, this.detail ** 2);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, most * this.bytes, gl.STREAM_READ);
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    let offset = 0;
    lengths.forEach((length, kind) => {
      if (length === 0) return;
      const { target, x, y } = wet
        ? snapshots.wetAt(snapshot, w, snapshot.kinds.indexOf(kind))
        : snapshots.finishedAt(index, version);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target);
      gl.readPixels(x, y, width, height, gl.RGBA, this.type, offset);
      offset += length * this.bytes;
    });
    // Left in place, this would catch every later reading.
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)!;
    this.asked.push({ layer, index, version, buffer, done, lengths });
    this.note(`read ${layer} ${index}`);
  }

  /** Takes over the pieces that the chip has finished. */
  private collect() {
    const { gl } = this;
    for (;;) {
      const first = this.asked[0];
      if (!first || gl.getSyncParameter(first.done, gl.SYNC_STATUS) !== gl.SIGNALED) return;
      this.asked.shift();
      gl.deleteSync(first.done);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, first.buffer);
      let offset = 0;
      const parts = first.lengths.map((length) => {
        if (length === 0) return null;
        const part = this.bytes === 2 ? new Uint16Array(length) : new Float32Array(length);
        gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, offset, part);
        offset += part.byteLength;
        return part.some((value) => value !== 0) ? part : null;
      });
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      // What is read while the graphics vanish is all zeros, which would look like bare paper.
      if (gl.isContextLost()) return;
      this.spare.push(first.buffer);
      const { layer, index, version } = first;
      this.waitFor(this.receiver.keep({ layer, index, version, parts }));
    }
  }
}
