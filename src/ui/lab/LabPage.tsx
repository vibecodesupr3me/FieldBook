import { useEffect, useRef, useState } from 'react';
import {
  createEngine,
  GraphicsProblem,
  paints,
  type BrushState,
  type CopyReceiver,
  type History,
  type PaperKind,
  type Tool,
  type WatercolorEngine,
  engineVersion,
} from '../../engine';
import { platform } from '../../platform';
import { demos, makeHand, type Demo } from './demos';
import { FrameMeter } from './frameMeter';
import { drawingRatio, page } from './drawingSize';
import { LabLog } from './labLog';
import { Keeper, openLast, openRecording } from '../keeper';
import { settle } from '../settle';
import { home, onPaper, type View } from '../view';
import { connectInput } from './paintInput';
import { PictureCard, type Taken } from './PictureCard';
import { checkRecording } from './recordingCheck';
import {
  buildLabReport, labVersion, readDesk, sliders, startSettings, tools, writeDesk,
} from './settings';
import { runSpeedTest, type SpeedResult } from './speedTest';

const papers: [PaperKind, string][] = [
  ['smooth', 'Smooth'],
  ['cold', 'Cold'],
  ['rough', 'Rough'],
];
/** Waits before asking the phone for graphics memory again, in milliseconds. */
const asking = 'Waiting for the phone to lend its graphics. This can take ten seconds.';
const patience = [100, 100, 1500, 1500, 3000];
const log = new LabLog(platform.storage);
/** For the speed test: the reading has to go on, but nothing may replace the painting. */
const nowhere = (): CopyReceiver => {
  const kept = new Set<string>();
  return {
    did() {},
    begin() {},
    has: (index, version) => kept.has(`${index}/${version}`),
    keep: async ({ index, version }) => void kept.add(`${index}/${version}`),
    end: async () => {},
  };
};
/** `last` is the stored painting, `new` takes its place, and `test` leaves it alone. */
type SheetKind = 'last' | 'new' | 'test';
/** A pause this long is a stage for the replay, in milliseconds. */
const stagePause = 6000;
/** Pixels along the long side of a stage's picture. */
const stageSize = 512;
/** After losing the graphics this often in a minute, the person decides what happens. */
const mostRecoveries = 2;
const swatches = import.meta.glob<string>('../../../design/assets/swatch-*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});
const swatch = (id: string) => swatches[`../../../design/assets/swatch-${id}.webp`];
const hint =
  'Lean the Pencil for a wide wash. Hold it upright for a line. Move fast for dry brush. Two fingers zoom and move the page.';

export function LabPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<WatercolorEngine | null>(null);
  const [desk] = useState(() => readDesk(platform.storage));
  const [settings, setSettings] = useState(desk.settings);
  const [paintId, setPaintId] = useState(desk.paintId);
  const [tool, setTool] = useState<Tool>(desk.tool);
  const [paper, setPaper] = useState<PaperKind>('cold');
  const [wetMap, setWetMap] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState(hint);
  const [problem, setProblem] = useState<{ message: string; detail: string } | null>(null);
  const [replacing, setReplacing] = useState(false); // asked once whether the painting may go
  // Each try gets a new canvas, because one that was refused stays refused.
  const [sheet, setSheet] = useState<{ number: number; kind: SheetKind }>({ number: 0, kind: 'last' });
  // For the log: what was going on when something went wrong.
  const doing = useRef('painting');
  const sheetTime = useRef(0);
  const sheetReady = useRef<((engine: WatercolorEngine | null) => void) | null>(null);
  const newest = useRef<WatercolorEngine | null>(null); // also while it is still starting
  const recoveries = useRef<number[]>([]);
  const triesLeft = useRef([...patience]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [making, setMaking] = useState(false); // a picture
  const [picture, setPicture] = useState<Taken | null>(null);
  const [checking, setChecking] = useState<number | null>(null); // how much of the recording is painted, in percent
  const changed = useRef(0); // when the painting changed last, or 0 when its stage is kept
  const [history, setHistory] = useState<Pick<History, 'back' | 'forward'>>({ back: 0, forward: 0 });
  const [speed, setSpeed] = useState<SpeedResult | null>(null);
  const meter = useRef(new FrameMeter());
  const copyMeter = useRef(new FrameMeter()); // between strokes, while a copy is made
  const moveMeter = useRef(new FrameMeter()); // while two fingers move the page
  const moved = useRef({ times: 0, hand: 0 }); // for the report
  const viewRef = useRef<View>(home);
  const [shown, setShown] = useState({ percent: 100, away: false }); // away from the usual view
  const undone = useRef({ undo: 0, redo: 0, again: 0, slowest: 0 }); // for the report
  const keeperRef = useRef<Keeper | null>(null);
  const closing = useRef<Promise<unknown>>(Promise.resolve()); // the sheet before, until it is stored

  const usesPaint = tool === 'brush' || tool === 'spatter';
  const brush = useRef<BrushState | null>(null);
  brush.current = busy ? null : {
    tool,
    size: settings.size,
    mix: usesPaint ? [{ paintId, amount: 1 }] : [],
    water: settings.water / 100,
    load: settings.load / 100,
  };

  const applySettings = (engine: WatercolorEngine) => {
    engine.setDryingSpeed(60 / settings.drying);
    engine.setTuning({
      edge: settings.edge / 100,
      grain: settings.grain / 100,
      relief: settings.relief / 100,
      wetShows: settings.wetShows / 100,
      tiltWidth: settings.tiltWidth / 100,
      drySpeed: settings.drySpeed,
    });
  };

  const lookBack = () => {
    const { back = 0, forward = 0 } = engineRef.current?.history() ?? {};
    setHistory((was) => (was.back === back && was.forward === forward ? was : { back, forward }));
    const { x, y, zoom } = viewRef.current;
    const percent = Math.round(zoom * 100);
    const away = percent !== 100 || Math.hypot(x, y) > 1;
    setShown((was) => (was.percent === percent && was.away === away ? was : { percent, away }));
  };

  /** Shows this part of the sheet, or the nearest that has nothing but paper on the screen. */
  const show = (engine: WatercolorEngine, view: View) => {
    const { clientWidth: width, clientHeight: height } = canvasRef.current!;
    viewRef.current = onPaper(view, { width, height }, page);
    engine.setView(viewRef.current);
  };

  const travel = (way: 'undo' | 'redo') => {
    const engine = engineRef.current;
    if (!engine) return;
    const start = performance.now();
    engine[way]();
    changed.current = start;
    undone.current[way] += 1;
    const again = engine.history().working;
    const follow = () => {
      if (engineRef.current !== engine) return;
      if (engine.history().working) return void requestAnimationFrame(follow);
      lookBack();
      const took = Math.round(performance.now() - start);
      undone.current.slowest = Math.max(undone.current.slowest, took);
      if (!again) return;
      undone.current.again += 1;
      log.add(`${way} had to be painted again, ${took} ms`);
    };
    follow();
  };

  /**
   * A new sheet is a new engine on a new canvas. Resolves when it is ready, or to null when
   * another sheet was opened instead: a test must never paint on that one.
   */
  const openSheet = (kind: SheetKind, onPaper: PaperKind = paper) =>
    new Promise<WatercolorEngine | null>((resolve) => {
      sheetReady.current?.(null);
      sheetReady.current = resolve;
      sheetTime.current = performance.now();
      triesLeft.current = [...patience];
      setProblem(null);
      setReplacing(false);
      setPaper(onPaper);
      setSheet(({ number }) => ({ number: number + 1, kind }));
    });

  const startAgain = () => {
    setBusy(false);
    recoveries.current = [];
    void openSheet('last');
  };

  useEffect(
    () =>
      platform.onLeave(() => {
        log.add('left the page');
        keeperRef.current?.flush();
        newest.current?.stop();
      }, startAgain),
    [],
  );

  useEffect(() => {
    void platform.files.protect().then((sure) => log.add(`storage ${sure ? 'protected' : 'not protected'}`));
  }, []);

  useEffect(() => void writeDesk(platform.storage, { settings, paintId, tool }), [settings, paintId, tool]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const keeper = sheet.kind === 'test' ? null : new Keeper(platform.files);
    keeperRef.current = keeper;
    let gone = false;
    let strokes = 0;
    let cameBack = 0;
    let strokeTime = 0;
    const engine = createEngine({
      copyTo: keeper ?? nowhere(),
      onProblem: (message) => {
        gone = true;
        const now = performance.now();
        const ago = (when: number) => (when ? `${((now - when) / 1000).toFixed(1)} s` : 'never');
        log.add(
          `lost during ${doing.current}; back in front ${ago(cameBack)} ago, new sheet ${ago(sheetTime.current)} ago, stroke ${strokes} began ${ago(strokeTime)} ago; ${keeper?.progress() ?? 'not kept'}`,
        );
        for (const line of engine.workReport()) log.add(`  ${line}`);
        // Bring the painting back without asking, unless that goes wrong again and again.
        const time = Date.now();
        recoveries.current = recoveries.current.filter((when) => time - when < 60_000);
        if (recoveries.current.length < mostRecoveries) {
          recoveries.current.push(time);
          void openSheet('last');
        } else setProblem({ message, detail: 'context lost while in use' });
      },
    });
    newest.current = engine;
    if (sheet.kind === 'new') {
      viewRef.current = home;
      changed.current = 0;
    }
    setStatus(''); // not known until the sheet is ready
    lookBack();
    let retry: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    let painting = false;
    let moving = false;
    let frame = 0;
    let disconnect = () => {};
    const started = performance.now();
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const ratio = drawingRatio({ width, height }, window.devicePixelRatio);
      log.add(`paper ${width} x ${height} at ${ratio.toFixed(2)}`);
      // A test always sees the same.
      if (sheet.kind === 'test') engine.setView(home);
      else show(engine, viewRef.current);
      engine.resize(width, height, ratio);
      lookBack();
    };
    // iOS shrinks the page for a moment while the person leaves. Making new paper
    // just then is wasted work at the worst time, so wait until things are calm.
    let inUse = true;
    let fitted = '';
    const size = settle(
      () => {
        const now = `${canvas.clientWidth} x ${canvas.clientHeight}`;
        if (now !== fitted) fit();
        fitted = now;
      },
      () => inUse && !gone,
      300,
    );
    const observer = new ResizeObserver(size.nudge);

    // Never ask for graphics from the background: iOS refuses, and may go on refusing.
    let stopWaiting = () => {};
    const inFront = new Promise<void>((resolve) => {
      if (platform.isInFront()) return resolve();
      log.add('waiting to be in front');
      stopWaiting = platform.onFrontChange((now) => now && resolve());
    });
    const stopFront = platform.onFrontChange((now) => {
      log.add(now ? 'came to the front' : 'went to the background');
      meter.current.pause();
      copyMeter.current.pause();
      moveMeter.current.pause();
      inUse = now;
      if (now) cameBack = performance.now();
      if (now && changed.current) changed.current = cameBack; // leave the graphics in peace first
      if (now) engine.wake();
      else {
        keeper?.flush();
        engine.rest();
      }
      if (now && engineRef.current) size.nudge();
    });

    const lookUp = async () => {
      const start = performance.now();
      try {
        const opened = await openLast(platform.files);
        log.add(`storage read in ${((performance.now() - start) / 1000).toFixed(1)} s`);
        return opened;
      } catch (error) {
        log.add(`storage: ${String(error)}`);
        throw new Error('The phone could not open your stored painting. Nothing was deleted.');
      }
    };

    inFront
      .then(async () => {
        stopWaiting();
        await closing.current;
        const opened = !left && sheet.kind === 'last' ? await lookUp() : null;
        if (left) return;
        const onSheet = { ...page, paper: opened?.latest.sheet.paper ?? paper };
        await engine.start(canvas, onSheet);
        if (left) return;
        log.add(`graphics granted, ${onSheet.paper} paper`);
        setPaper(onSheet.paper);
        setMessage((now) => (now === asking ? hint : now));
        if (opened) keeper!.resume(opened, onSheet);
        else keeper?.startNew(onSheet);
        fit();
        fitted = `${canvas.clientWidth} x ${canvas.clientHeight}`;
        if (!platform.isInFront()) engine.rest(); // left while it was starting
        if (opened) {
          const { painting, bad } = opened;
          const empty = !painting.state && !painting.actions.some(({ kind }) => kind === 'begin');
          if (!empty) setMessage('Bringing your painting back.');
          const start = performance.now();
          const steps = await engine.load(painting);
          if (left) return;
          const took = ((performance.now() - start) / 1000).toFixed(1);
          log.add(`painting back: ${painting.pieces.length} pieces, ${bad} bad, ${steps} steps painted again, ${took} s`);
          setMessage(
            empty ? hint : bad === 0 ? 'Your painting is back.' : `Your painting is back, but ${bad} of its ${bad + painting.pieces.length} squares were damaged.`,
          );
        }
        engineRef.current = engine;
        applySettings(engine);
        engine.showWetMap(wetMap);
        observer.observe(canvas);
        lookBack();
        sheetReady.current?.(engine);
        sheetReady.current = null;
        disconnect = connectInput(canvas, engine, {
          sheet: page,
          brush: () => brush.current,
          view: () => viewRef.current,
          onView: (view) => sheet.kind !== 'test' && show(engine, view),
          onPainting: (now) => {
            painting = now;
            if (now) {
              strokes += 1;
              strokeTime = performance.now();
            }
            if (!now) {
              meter.current.pause();
              changed.current = performance.now();
            }
            lookBack();
          },
          onMoving: (now, hand) => {
            moving = now;
            if (now) moved.current.times += 1;
            else moveMeter.current.pause();
            if (hand) moved.current.hand += 1;
            lookBack();
          },
        });
      })
      .catch((error: unknown) => {
        if (left) return;
        log.add(`refused: ${error instanceof GraphicsProblem ? error.detail : String(error)}`);
        const wait = triesLeft.current.shift();
        if (error instanceof GraphicsProblem && wait !== undefined) {
          setMessage(asking);
          retry = setTimeout(() => setSheet(({ number, kind }) => ({ number: number + 1, kind })), wait);
          return;
        }
        setMessage(hint);
        setProblem({
          message: error instanceof Error ? error.message : 'The paper could not start.',
          detail: error instanceof GraphicsProblem ? error.detail : 'unexpected error',
        });
      });

    const watch = (time: number) => {
      if (painting) meter.current.frame(time);
      if (moving) moveMeter.current.frame(time);
      if (!painting && !moving && keeper?.busy && platform.isInFront()) copyMeter.current.frame(time);
      else copyMeter.current.pause();
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    const timer = setInterval(() => {
      if (!engineRef.current) return;
      lookBack();
      const { anyWet, secondsUntilDry } = engine.wetness();
      const wet = engine.history().working ? 'Painting it again' : anyWet ? `Wet, about ${Math.max(1, Math.ceil(secondsUntilDry))} s` : 'Dry';
      setStatus(`${wet}. ${keeper?.status() ?? 'Test'}.`);
      if (
        keeper?.recorded && changed.current && performance.now() - changed.current > stagePause &&
        !painting && !moving && platform.isInFront() && !engine.history().working
      ) {
        changed.current = 0;
        engine.exportImage({ longEdge: stageSize })
          .then((stage) => keeper.keepStage(stage))
          .catch((error: unknown) => log.add(`no picture for the replay: ${String(error)}`));
      }
    }, 500);
    const diary = setInterval(() => {
      if (!engineRef.current || gone || !platform.isInFront()) return;
      const seconds = Math.round((performance.now() - started) / 1000);
      log.still(`${doing.current}, ${seconds} s, ${strokes} strokes, ${engine.wetness().anyWet ? 'wet' : 'dry'}, ${keeper?.progress() ?? 'not kept'}`);
    }, 2000);
    return () => {
      left = true;
      stopWaiting();
      stopFront();
      clearInterval(diary);
      clearTimeout(retry);
      cancelAnimationFrame(frame);
      clearInterval(timer);
      size.stop();
      observer.disconnect();
      disconnect();
      engineRef.current = null;
      engine.stop();
      if (keeper) closing.current = Promise.all([closing.current, keeper.close()]);
    };
  }, [sheet]);

  useEffect(() => {
    if (engineRef.current) applySettings(engineRef.current);
  }, [settings]);

  const newSheet = (kind: PaperKind) => {
    void openSheet('new', kind);
  };

  const toggleWetMap = (on: boolean) => {
    engineRef.current?.showWetMap(on);
    setWetMap(on);
  };

  const test = async () => {
    if (!engineRef.current) return;
    setBusy(true);
    toggleWetMap(false);
    setMessage('Testing. Leave it alone for five seconds.');
    doing.current = 'speed test';
    log.add('speed test started');
    const engine = await openSheet('test');
    const result = engine && (await runSpeedTest(engine, page));
    doing.current = 'painting';
    if (!result || engineRef.current !== engine) {
      // The graphics were lost, and the painting is on its way back already.
      log.add('speed test cut short');
      setBusy(false);
      return;
    }
    log.add('speed test finished');
    setSpeed(result);
    await openSheet('last');
    setBusy(false);
    setMessage(
      `Whole page wet: ${result.wholePageWet?.perSecond ?? 0} frames a second. Now paint a little, then copy the results.`,
    );
  };

  const check = async () => {
    const painted = engineRef.current;
    if (!painted) return;
    if (!keeperRef.current?.recorded) {
      setMessage('This painting began before version 25, so its strokes were not recorded. Start a new sheet, paint a little, and try again.');
      return;
    }
    setBusy(true);
    toggleWetMap(false);
    setChecking(0);
    doing.current = 'recording check';
    log.add(`${doing.current} started`);
    let engine: WatercolorEngine | null = null;
    let result = 'The check was stopped.';
    try {
      const painting = await painted.exportImage({ longEdge: Math.max(page.width, page.height) });
      engine = await openSheet('test');
      const recording = engine && (await openRecording(platform.files));
      if (engine && recording) {
        const start = performance.now();
        const { steps, most, share } = await checkRecording(engine, recording, painting, (done) => setChecking(Math.floor(done * 100)));
        const older = recording.engines.some((version) => version !== engineVersion);
        const strokes = recording.actions.filter(({ kind }) => kind === 'begin').length;
        log.add(
          `recording: ${strokes} strokes, ${steps} steps in ${((performance.now() - start) / 1000).toFixed(1)} s, ${(share * 100).toFixed(2)}% of the points differ, by ${most} of 255 at most${older ? ', partly painted by an older version' : ''}`,
        );
        result = most === 0
          ? 'The recording paints exactly the same picture.'
          : `The recording paints it a little differently: ${(share * 100).toFixed(1)}% of the points, by ${most} of 255 at most.${older ? ' That is normal here, because an older version of the app painted some of it.' : ''}`;
      }
    } catch (error) {
      log.add(`recording check cut short: ${String(error)}`);
    }
    doing.current = 'painting';
    setChecking(null);
    // Otherwise the painting is on its way back already.
    if (engine && engineRef.current === engine) await openSheet('last');
    setBusy(false);
    setMessage(result);
  };

  const takePicture = async (whole: boolean) => {
    const engine = engineRef.current;
    if (!engine) return;
    const { clientWidth, clientHeight } = canvasRef.current!;
    const { x, y, zoom } = viewRef.current;
    const seen = { x, y, width: clientWidth / zoom, height: clientHeight / zoom };
    setMaking(true);
    setMessage('Making the picture.');
    const start = performance.now();
    try {
      const { file, width, height } = await engine.exportImage(whole ? {} : { area: seen });
      const day = new Date();
      const two = (value: number) => String(value).padStart(2, '0');
      const name = `Field Book ${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}.jpg`;
      log.add(`picture ${width} x ${height}, ${(file.size / 1e6).toFixed(1)} MB, ${((performance.now() - start) / 1000).toFixed(1)} s`);
      setPicture({ file: new File([file], name, { type: file.type }), width, height });
      setMessage(hint);
    } catch (error) {
      log.add(`no picture: ${String(error)}`);
      setMessage(error instanceof Error ? error.message : String(error));
    }
    setMaking(false);
  };

  const showDemo = async (demo: Demo) => {
    if (!engineRef.current) return;
    setBusy(true);
    setMore(false);
    setMessage(`${demo.name}. ${demo.look}`);
    const engine = await openSheet('new');
    if (!engine) return setBusy(false);
    const canvas = canvasRef.current!;
    // Beside the panel on the open phone, above it on the closed one.
    const wide = canvas.clientWidth >= 560;
    const middle = wide ? { x: canvas.clientWidth / 4 - 30, y: 0 } : { x: -40, y: -canvas.clientHeight / 2 + 150 };
    doing.current = `demo ${demo.name}`;
    log.add(`${doing.current} started`);
    await demo.run(makeHand(engine, middle));
    log.add(`${doing.current} finished`);
    doing.current = 'painting';
    setBusy(false);
  };

  const undoReport = () => {
    const { undo, redo, again, slowest } = undone.current;
    const now = engineRef.current?.history();
    return [
      `${undo} times, redo ${redo} times, painted again ${again} times, slowest ${slowest} ms`,
      ...(now ? [`now ${now.back} back, ${now.forward} forward, ${now.ready} at hand, ${now.megabytes} MB`] : []),
    ].join('; ');
  };

  const viewReport = () => {
    const { x, y, zoom } = viewRef.current;
    const { times, hand } = moved.current;
    return `${Math.round(zoom * 100)}% at ${Math.round(x)}, ${Math.round(y)}; moved ${times} times, ${hand} of them by the hand with the Pencil`;
  };

  const copy = async () => {
    const report = buildLabReport(
      platform.describe(),
      platform.screen(),
      settings,
      paper,
      meter.current.summary(),
      speed,
      moveMeter.current.summary(),
      copyMeter.current.summary(),
      keeperRef.current?.report() ?? [],
      undoReport(),
      viewReport(),
      [...(engineRef.current?.workReport().map((line) => `now: ${line}`) ?? []), ...log.all()],
    );
    const copied = await platform.copyText(report);
    setMessage(copied ? `Copied, ${labVersion}. Paste it into the chat.` : `Copying was blocked. ${report}`);
  };

  const pageButtons = (
    <>
      <button className="pill" disabled={history.back === 0} onClick={() => travel('undo')}>
        Undo
      </button>
      <button className="pill" disabled={history.forward === 0} onClick={() => travel('redo')}>
        Redo
      </button>
      <button
        className="pill"
        disabled={!shown.away}
        aria-label={`The page is at ${shown.percent}%. Back to the usual view`}
        onClick={() => {
          if (engineRef.current) show(engineRef.current, home);
          lookBack();
        }}
      >
        {shown.percent}%
      </button>
    </>
  );

  return (
    <main className="lab">
      <canvas key={sheet.number} ref={canvasRef} aria-label="Paper" />
      {problem && (
        <div className="card lab-card" role="alert">
          <p>{problem.message}</p>
          <button className="pill main" onClick={startAgain}>
            Bring my painting back
          </button>
          <p>
            Your painting is stored on the phone. Tap Copy details first and paste them to Claude. Then
            tap Bring my painting back. If that does not help, close Field Book and Safari fully in the
            app switcher and open Field Book again.
          </p>
          <button className="pill light" onClick={copy}>
            Copy details
          </button>
          <button
            className="pill light"
            onClick={() => {
              if (!replacing) return setReplacing(true);
              setBusy(false);
              newSheet(paper);
            }}
          >
            {replacing ? 'Yes, replace my painting' : 'Start on new paper'}
          </button>
          <p>
            <small>
              {labVersion}. {problem.detail}. {log.all().slice(-3).join('; ')}
            </small>
          </p>
        </div>
      )}
      {picture && !problem && <PictureCard picture={picture} onClose={() => setPicture(null)} />}
      {checking !== null && !problem && (
        <div className="card lab-card">
          <p role="status">Painting it again from the recording: {checking}%</p>
          <button className="pill light" onClick={() => void openSheet('last')}>
            Stop
          </button>
        </div>
      )}
      {hidden ? (
        <div className="lab-actions lab-show" inert={busy}>
          <button className="pill" onClick={() => setHidden(false)}>
            Tools
          </button>
          {pageButtons}
        </div>
      ) : (
        <section className="lab-panel" inert={busy}>
          {more && (
            <div className="lab-settings">
              <h2>A picture to keep or send</h2>
              <p>Of your painting as it is now. To choose a part, zoom in on it first.</p>
              <div className="lab-actions two">
                <button className="pill" disabled={making} onClick={() => takePicture(true)}>
                  Whole sheet
                </button>
                <button className="pill" disabled={making} onClick={() => takePicture(false)}>
                  What I see
                </button>
              </div>
              <h2>See the seven behaviors</h2>
              <p>Each one starts a new sheet, which replaces your painting. Then watch it dry, about a minute.</p>
              <div className="lab-actions two">
                {demos.map((demo) => (
                  <button key={demo.name} className="pill" onClick={() => showDemo(demo)}>
                    {demo.name}
                  </button>
                ))}
              </div>
              <h2>New sheet of paper</h2>
              <p>It replaces your painting.</p>
              <div className="lab-actions">
                {papers.map(([kind, name]) => (
                  <button
                    key={kind}
                    className="pill"
                    aria-pressed={paper === kind}
                    onClick={() => newSheet(kind)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <h2>Sliders</h2>
              {sliders.map(({ key, label, min, max, show: text }) => (
                <label key={key}>
                  <span className="lab-label">
                    {label}
                    <b>{text(settings[key])}</b>
                  </span>
                  <input
                    type="range"
                    min={min}
                    max={max}
                    value={settings[key]}
                    onChange={(event) =>
                      setSettings({ ...settings, [key]: Number(event.target.value) })
                    }
                  />
                </label>
              ))}
              <button className="pill" onClick={() => setSettings(startSettings)}>
                Set all sliders back
              </button>
              <h2>Tests</h2>
              <p>
                They leave your painting as it was. The crash test takes the graphics away on purpose;
                your painting should come back by itself. Check recording paints it again from the
                stored strokes, and compares the two.
              </p>
              <div className="lab-actions two">
                <button className="pill" onClick={test}>
                  Speed test
                </button>
                <button
                  className="pill"
                  onClick={() => {
                    log.add('crash test');
                    engineRef.current?.loseGraphics();
                  }}
                >
                  Crash test
                </button>
                <button className="pill" onClick={check}>
                  Check recording
                </button>
                <button className="pill" onClick={copy}>
                  Copy results
                </button>
                <a className="pill" href={import.meta.env.BASE_URL}>
                  Home
                </a>
              </div>
            </div>
          )}
          <p role="status">{message}</p>
          <div className="lab-actions">{pageButtons}</div>
          <div className="lab-actions four">
            {tools.map(([kind, name]) => (
              <button
                key={kind}
                className="pill"
                aria-pressed={tool === kind}
                onClick={() => setTool(kind)}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="lab-tray">
            {paints.map(({ id, name }) => (
              <button
                key={id}
                className="lab-paint"
                aria-label={name}
                aria-pressed={usesPaint && paintId === id}
                onClick={() => {
                  setPaintId(id);
                  if (!usesPaint) setTool('brush');
                }}
              >
                <img src={swatch(id)} alt="" />
              </button>
            ))}
          </div>
          <div className="lab-actions four">
            <button
              className="pill"
              onClick={() => {
                engineRef.current?.dryNow();
                changed.current = performance.now();
              }}
            >
              Dry it
            </button>
            <button className="pill" aria-pressed={wetMap} onClick={() => toggleWetMap(!wetMap)}>
              Wet map
            </button>
            <button className="pill" aria-expanded={more} onClick={() => setMore(!more)}>
              {more ? 'Less' : 'More'}
            </button>
            <button className="pill" onClick={() => setHidden(true)}>
              Hide
            </button>
          </div>
          <p className="lab-status">
            {status} <small>{labVersion}</small>
          </p>
        </section>
      )}
    </main>
  );
}
