// Remembers what the graphics chip was asked to do and how long it took, so that
// after a crash the log can name the work that was never finished.

export interface FrameRecord<Done> {
  since: number;
  work: string[];
  done: Done;
}

export class Recorder<Done> {
  private work: string[] = [];
  private unfinished: FrameRecord<Done>[] = [];
  private last: string | null = null;
  private slowest = { took: 0, work: '' };

  constructor(
    private readonly isDone: (done: Done) => boolean,
    private readonly forget: (done: Done) => void,
  ) {}

  /** Something was handed to the chip in this frame. */
  note(what: string) {
    // Never grows without end, also when nobody closes the frame.
    if (this.work.length < 40) this.work.push(what);
  }

  /** Whether anything was handed over since the last frame was closed. */
  get open(): boolean {
    return this.work.length > 0;
  }

  close(done: Done, now: number) {
    this.unfinished.push({ since: now, work: this.work, done });
    this.work = [];
  }

  /** How many frames the chip still has to finish. Gives up on one after a second. */
  behind(now: number): number {
    for (;;) {
      const first = this.unfinished[0];
      if (!first || (!this.isDone(first.done) && now - first.since < 1000)) break;
      this.unfinished.shift();
      this.forget(first.done);
      const took = Math.round(now - first.since);
      this.last = `${took} ms: ${first.work.join(', ')}`;
      if (took > this.slowest.took) this.slowest = { took, work: first.work.join(', ') };
    }
    return this.unfinished.length;
  }

  /** Everything handed over is finished. */
  settled() {
    for (const { done } of this.unfinished) this.forget(done);
    this.unfinished = [];
    this.work = [];
  }

  report(now: number): string[] {
    return [
      `slowest ${this.slowest.took} ms: ${this.slowest.work || 'nothing yet'}`,
      `last finished ${this.last ?? 'nothing yet'}`,
      ...this.unfinished.map(
        ({ since, work }) => `unfinished for ${Math.round(now - since)} ms: ${work.join(', ')}`,
      ),
      ...(this.work.length > 0 ? [`just asked: ${this.work.join(', ')}`] : []),
    ];
  }
}
