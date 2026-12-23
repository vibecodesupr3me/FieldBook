import { useEffect, useRef, useState } from 'react';
import { createEngine, GraphicsProblem } from '../../engine';
import { platform } from '../../platform';
import { drawingRatio, page } from '../lab/drawingSize';
import { parse, plan, record, report, pauses, startAt, type Progress } from './plan';

const key = 'field-book.crash-finder-4';
/** Says that this page was loaded by the finder itself, right after a good stroke. */
const againKey = 'field-book.crash-finder-again';
/** Then the page loads again, because Safari keeps old drawing areas for a while. */
const triesPerVisit = 5;

const save = (progress: Progress) => platform.storage.write(key, JSON.stringify(progress));
const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time));
const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));

type Outcome = { kind: 'good' } | { kind: 'left' } | { kind: 'refused' } | { kind: 'crash'; what: string };

/** Opens a new sheet and makes one stroke, as close to a real one as possible. */
async function firstStroke(canvas: HTMLCanvasElement, at: number, turn: number): Promise<Outcome> {
  const { settle } = plan[at]!;
  const pause = pauses[turn % pauses.length]!;
  let crash = '';
  let left = !platform.isInFront();
  const stopWatching = platform.onFrontChange((now) => (left ||= !now));
  const engine = createEngine({
    settle,
    onProblem: () => (crash ||= engine.workReport().slice(1).join('; ')),
  });
  try {
    await engine.start(canvas, { ...page, paper: 'cold' });
    const { clientWidth: width, clientHeight: height } = canvas;
    engine.resize(width, height, drawingRatio({ width, height }, window.devicePixelRatio));
    await wait(pause);
    // The Pencil reports about eight points a frame.
    const points = 45 * 8;
    const point = (i: number) => ({
      x: page.width * (0.35 * (i / points) - 0.05),
      y: page.height * 0.3 * Math.sin((i / points) * 5),
      tilt: 0.7,
      azimuth: 0,
      speed: 450,
      time: (i * 1000) / 480,
    });
    await frame();
    engine.beginStroke(
      { tool: 'brush', size: 60, mix: [{ paintId: 'teal', amount: 1 }], water: 0.7, load: 0.55 },
      point(0),
    );
    for (let i = 1; i <= points && !crash && !left; i += 8) {
      await frame();
      engine.addSamples(Array.from({ length: 8 }, (_, n) => point(i + n)));
    }
    engine.endStroke();
    // The engine lays the stroke down once the sheet has settled.
    const end = performance.now() + Math.max(500, settle + 500);
    while (performance.now() < end && !crash && !left) await wait(50);
    if (!crash && !left && !engine.wetness().anyWet) throw new Error('The stroke was not painted.');
    // Safari does not always say that it took the graphics away, so ask.
    engine.rest();
    engine.wake();
    await wait(100);
    if (crash) return { kind: 'crash', what: `pause ${pause}; ${crash}` };
    return { kind: left ? 'left' : 'good' };
  } catch (error) {
    if (error instanceof GraphicsProblem) return { kind: 'refused' };
    throw error;
  } finally {
    stopWatching();
    engine.stop();
  }
}

export function FinderPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [progress, setProgress] = useState(() => parse(platform.storage.read(key)));
  const [found] = useState(() => platform.storage.read(key) !== null);
  const [stop, setStop] = useState<'crash' | 'refused' | 'failed' | null>(null);
  const [turn, setTurn] = useState(0);
  const [message, setMessage] = useState('');
  const finished = progress.at >= plan.length;
  // Graphics worked a moment ago, so being refused now means they were lost since.
  const workedBefore = useRef(false);

  const keep = (next: Progress) => {
    save(next);
    setProgress(next);
  };

  useEffect(() => {
    workedBefore.current = platform.storage.read(againKey) === 'yes';
    platform.storage.write(againKey, 'no');
  }, []);

  useEffect(() => {
    if (progress.running) void platform.keepAwake();
  }, [progress.running]);

  // One try for each turn, on a new canvas each time.
  useEffect(() => {
    if (!progress.running || stop || finished) return;
    let gone = false;
    let stopWaiting = () => {};
    const go = async () => {
      await new Promise<void>((resolve) => {
        if (platform.isInFront()) return resolve();
        stopWaiting = platform.onFrontChange((now) => now && resolve());
      });
      stopWaiting();
      if (gone) return;
      const outcome = await firstStroke(canvasRef.current!, progress.at, turn);
      if (gone) return;
      if (outcome.kind === 'refused') {
        if (!workedBefore.current) return setStop('refused');
        keep(record(progress, 'just after the stroke before'));
        return setStop('crash');
      }
      workedBefore.current = true;
      if (outcome.kind === 'crash') {
        keep(record(progress, outcome.what));
        return setStop('crash');
      }
      const next = outcome.kind === 'good' ? record(progress, null) : progress;
      keep(next);
      if (next.running && turn + 1 >= triesPerVisit) {
        platform.storage.write(againKey, 'yes');
        return platform.reload();
      }
      setTurn((n) => n + 1);
    };
    go().catch((error: unknown) => {
      setMessage(String(error));
      setStop('failed');
    });
    return () => {
      gone = true;
      stopWaiting();
    };
  }, [turn, progress.running, stop]);

  const copy = async () => {
    const text = report(progress, platform.describe(), found);
    setMessage((await platform.copyText(text)) ? 'Copied. Paste it to Claude.' : 'Press and hold the list to copy it.');
  };

  /** Loads the page again, so a stroke that is still being made cannot disturb the next part. */
  const pause = () => {
    save({ ...progress, running: false });
    platform.reload();
  };

  const now = plan[progress.at];
  return (
    <main className="lab">
      <canvas key={turn} ref={canvasRef} />
      <div className="lab-panel finder">
        <h1>Crash finder</h1>
        {finished ? (
          <p>
            <b>All done.</b> Tap Copy results and paste them to Claude.
            {stop === 'crash' && ' Then close Field Book fully before you paint again.'}
          </p>
        ) : stop === 'crash' ? (
          <p>
            <b>It caught a crash. That is good news.</b> Close Field Book fully in the app switcher
            and open the crash finder again. No need to copy anything until it says All done.{' '}
            <b>If it does not go on by itself, tap Part {progress.at + 1}.</b>
          </p>
        ) : stop === 'refused' ? (
          <p>
            <b>The phone still refuses its graphics.</b> Close Field Book and Safari fully in the app
            switcher and come back here. If that does not help, restart the phone. Nothing is lost.
          </p>
        ) : stop === 'failed' ? (
          <p>
            <b>Something else went wrong.</b> Send Claude a picture of this.
          </p>
        ) : progress.running ? (
          <p>
            <b>
              Part {progress.at + 1} of {plan.length}: {now!.name}, stroke{' '}
              {progress.results[progress.at]!.good + 1} of {now!.tries}.
            </b>{' '}
            Leave the phone open and do not touch it. The page blinks now and then.
          </p>
        ) : (
          <p>
            It paints first strokes by itself to test the fix.
            Tap Part 1 to start. Three minutes at most for each part, then the next one follows.
          </p>
        )}
        <pre>{report(progress, '', found).split('\n').slice(2).join('\n')}</pre>
        {message && <p>{message}</p>}
        {!progress.running && !stop && (
          <div className="lab-actions">
            {plan.map(({ name }, i) => (
              <button
                key={name}
                className="pill main"
                aria-label={`Part ${i + 1}: ${name}`}
                onClick={() => keep(startAt(progress, i))}
              >
                Part {i + 1}
              </button>
            ))}
          </div>
        )}
        <div className="lab-actions">
          {progress.running && !stop && (
            <button className="pill light" onClick={pause}>
              Stop
            </button>
          )}
          <button className="pill light" onClick={copy}>
            Copy results
          </button>
          <a className="pill light" href={import.meta.env.BASE_URL}>
            Home
          </a>
        </div>
      </div>
    </main>
  );
}
