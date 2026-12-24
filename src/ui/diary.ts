// A short diary kept on the phone, so a crash that takes the page with it still
// leaves a trace. Holds no painting, only what the app was doing. The painting screen and
// the lab write in the same one, so a report from the lab shows both.
import type { Platform } from '../platform';

const key = 'field-book.lab-log'; // from when only the lab had one
const longest = 80;

export class Diary {
  private lines: string[];

  constructor(
    private readonly storage: Platform['storage'],
    private readonly now: () => Date = () => new Date(),
  ) {
    this.lines = parse(storage.read(key));
  }

  add(what: string) {
    this.lines = [...this.lines, `${this.time()} ${what}`].slice(-longest);
    this.save();
  }

  /** Replaces the last line while the same thing goes on, so it shows how far it got. */
  still(what: string) {
    const last = this.lines.at(-1);
    if (last?.includes(' still ')) this.lines = this.lines.slice(0, -1);
    this.add(`still ${what}`);
  }

  all(): string[] {
    return this.lines;
  }

  private time() {
    return this.now().toTimeString().slice(0, 8);
  }

  private save() {
    this.storage.write(key, JSON.stringify(this.lines));
  }
}

function parse(text: string | null): string[] {
  try {
    const value: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(value) ? value.filter((line) => typeof line === 'string') : [];
  } catch {
    return [];
  }
}
