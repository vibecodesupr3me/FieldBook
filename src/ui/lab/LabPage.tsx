import { useEffect, useRef, useState } from 'react';
import {
  createEngine,
  GraphicsProblem,
  paints,
  type BrushState,
  type PaperKind,
  type Tool,
  type WatercolorEngine,
} from '../../engine';
import { platform } from '../../platform';
import { demos, makeHand, type Demo } from './demos';
import { FrameMeter } from './frameMeter';
import { drawingRatio, page } from './drawingSize';
import { LabLog } from './labLog';
import { Keeper, lookAtLast } from '../keeper';
import { settle } from '../settle';
import { connectInput } from './paintInput';
import { copyOneSheet, sheets } from './savingTest';
import { buildLabReport, labVersion, sliders, startSettings } from './settings';
import { runSpeedTest, type SpeedResult } from './speedTest';

// As large as the open phone and as tall as the closed one, so folding only
// shows more or less of the same sheet.
const tools: [Tool, string][] = [
  ['brush', 'Brush'],
  ['water', 'Water'],
  ['lift', 'Lift'],
  ['spatter', 'Spatter'],
];
const papers: [PaperKind, string][] = [
  ['smooth', 'Smooth'],
  ['cold', 'Cold'],
  ['rough', 'Rough'],
];
/** Waits before asking the phone for graphics memory again, in milliseconds. */
const asking = 'Waiting for the phone to lend its graphics. This can take ten seconds.';
const patience = [100, 100, 1500, 1500, 3000];
const log = new LabLog(platform.storage);
/** The copy from before the app was closed. Looked at once, before anything replaces it. */
const lastCopy = lookAtLast(platform.files);
const swatches = import.meta.glob<string>('../../../design/assets/swatch-*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});
const swatch = (id: string) => swatches[`../../../design/assets/swatch-${id}.webp`];
const hint = 'Lean the Pencil for a wide wash. Hold it upright for a line. Move fast for dry brush.';

export function LabPage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<WatercolorEngine | null>(null);
  const [settings, setSettings] = useState(startSettings);
  const [paintId, setPaintId] = useState('teal');
  const [tool, setTool] = useState<Tool>('brush');
  const [paper, setPaper] = useState<PaperKind>('cold');
  const [wetMap, setWetMap] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState(hint);
  const [problem, setProblem] = useState<{ message: string; detail: string } | null>(null);
  // Each try gets a new canvas, because one that was refused stays refused.
  const [sheet, setSheet] = useState(0);
  // For the log: what was going on when something went wrong.
  const doing = useRef('painting');
  const sheetTime = useRef(0);
  const sheetReady = useRef<((engine: WatercolorEngine) => void) | null>(null);
  const triesLeft = useRef([...patience]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Dry');
  const [speed, setSpeed] = useState<SpeedResult | null>(null);
  const meter = useRef(new FrameMeter());
  const copyMeter = useRef(new FrameMeter()); // between strokes, while a copy is made
  const keeperRef = useRef<Keeper | null>(null);
  const lost = useRef(false);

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

  /** A new sheet is a new engine on a new canvas. Resolves when it is ready. */
  const freshSheet = (kind: PaperKind = paper) =>
    new Promise<WatercolorEngine>((resolve) => {
      sheetReady.current = resolve;
      sheetTime.current = performance.now();
      triesLeft.current = [...patience];
      setProblem(null);
      setPaper(kind);
      setSheet((n) => n + 1);
    });

  const startAgain = () => {
    setBusy(false);
    void freshSheet();
  };

  useEffect(
    () =>
      platform.onLeave(() => {
        log.add('left the page');
        engineRef.current?.stop();
      }, startAgain),
    [],
  );

  useEffect(() => {
    void platform.files.protect().then((sure) => log.add(`storage ${sure ? 'protected' : 'not protected'}`));
    void lastCopy.then((found) => {
      if (!found) return log.add('no copy from before');
      const { time, pieces, bad } = found;
      const at = new Date(time).toTimeString().slice(0, 8);
      log.add(`copy of ${at}: ${pieces} pieces, ${bad} bad`);
      setMessage(
        bad === 0
          ? `Test: the copy from ${at} is still whole (${pieces} pieces). The painting itself does not come back yet.`
          : `Test: the copy from ${at} is damaged, ${bad} of ${pieces} pieces. Please copy the results.`,
      );
    });
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const keeper = new Keeper(platform.files, lastCopy);
    keeperRef.current = keeper;
    lost.current = false;
    let gone = false;
    let strokes = 0;
    let cameBack = 0;
    let strokeTime = 0;
    const engine = createEngine({
      copyTo: keeper,
      onProblem: (message) => {
        gone = true;
        lost.current = true;
        const now = performance.now();
        const ago = (when: number) => (when ? `${((now - when) / 1000).toFixed(1)} s` : 'never');
        log.add(
          `lost during ${doing.current}; back in front ${ago(cameBack)} ago, new sheet ${ago(sheetTime.current)} ago, stroke ${strokes} began ${ago(strokeTime)} ago; ${keeper.progress()}`,
        );
        for (const line of engine.workReport()) log.add(`  ${line}`);
        setProblem({ message, detail: 'context lost while in use' });
      },
    });
    let retry: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    let painting = false;
    let frame = 0;
    let disconnect = () => {};
    const started = performance.now();
    const fit = () => {
      const { clientWidth: width, clientHeight: height } = canvas;
      const ratio = drawingRatio({ width, height }, window.devicePixelRatio);
      log.add(`paper ${width} x ${height} at ${ratio.toFixed(2)}`);
      engine.resize(width, height, ratio);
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
      inUse = now;
      if (now) cameBack = performance.now();
      if (now) engine.wake();
      else engine.rest();
      if (now && engineRef.current) size.nudge();
    });

    inFront
      .then(() => {
        stopWaiting();
        if (left) throw new Error('left');
        return engine.start(canvas, { ...page, paper });
      })
      .then(() => {
        if (left) return;
        log.add(`graphics granted, ${paper} paper`);
        engineRef.current = engine;
        setMessage((now) => (now === asking ? hint : now));
        applySettings(engine);
        engine.showWetMap(wetMap);
        fit();
        fitted = `${canvas.clientWidth} x ${canvas.clientHeight}`;
        observer.observe(canvas);
        if (!platform.isInFront()) engine.rest(); // left while it was starting
        sheetReady.current?.(engine);
        sheetReady.current = null;
        disconnect = connectInput(canvas, engine, () => brush.current, (now) => {
          painting = now;
          if (now) {
            strokes += 1;
            strokeTime = performance.now();
          }
          if (!now) meter.current.pause();
        });
      })
      .catch((error: unknown) => {
        if (left) return;
        log.add(`refused: ${error instanceof GraphicsProblem ? error.detail : String(error)}`);
        const wait = triesLeft.current.shift();
        if (error instanceof GraphicsProblem && wait !== undefined) {
          setMessage(asking);
          retry = setTimeout(() => setSheet((n) => n + 1), wait);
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
      if (!painting && keeper.busy && platform.isInFront()) copyMeter.current.frame(time);
      else copyMeter.current.pause();
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    const timer = setInterval(() => {
      if (!engineRef.current) return;
      const { anyWet, secondsUntilDry } = engine.wetness();
      const wet = anyWet ? `Wet, about ${Math.max(1, Math.ceil(secondsUntilDry))} s` : 'Dry';
      setStatus(`${wet}. Test copies: ${keeper.copies}.`);
    }, 500);
    const diary = setInterval(() => {
      if (!engineRef.current || gone || !platform.isInFront()) return;
      const seconds = Math.round((performance.now() - started) / 1000);
      log.still(`${doing.current}, ${seconds} s, ${strokes} strokes, ${engine.wetness().anyWet ? 'wet' : 'dry'}, ${keeper.progress()}`);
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
    };
  }, [sheet]);

  useEffect(() => {
    if (engineRef.current) applySettings(engineRef.current);
  }, [settings]);

  const newSheet = (kind: PaperKind) => {
    void freshSheet(kind);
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
    const result = await runSpeedTest(await freshSheet(), page);
    void freshSheet();
    log.add('speed test finished');
    doing.current = 'painting';
    setSpeed(result);
    setBusy(false);
    setMessage(
      `Whole page wet: ${result.wholePageWet?.perSecond ?? 0} frames a second. Now paint a little, then copy the results.`,
    );
  };

  const testSaving = async () => {
    if (!engineRef.current) return;
    setBusy(true);
    setMore(false);
    toggleWetMap(false);
    let good = 0;
    let slowest = 0;
    for (let i = 1; i <= sheets; i += 1) {
      setMessage(`Saving test, sheet ${i} of ${sheets}. Leave it alone, it takes about three minutes.`);
      doing.current = `saving test, sheet ${i}`;
      const engine = await freshSheet();
      const start = performance.now();
      if (await copyOneSheet(engine, keeperRef.current!, page, () => lost.current)) good += 1;
      if (lost.current) break;
      slowest = Math.max(slowest, (performance.now() - start) / 1000);
    }
    const result = `Saving test: ${good} of ${sheets} sheets copied, slowest ${slowest.toFixed(1)} s`;
    log.add(result);
    doing.current = 'painting';
    setBusy(false);
    setMessage(`${result}. Now copy the results.`);
    if (!lost.current) void freshSheet();
  };

  const show = async (demo: Demo) => {
    if (!engineRef.current) return;
    setBusy(true);
    setMore(false);
    setMessage(`${demo.name}. ${demo.look}`);
    const engine = await freshSheet();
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

  const copy = async () => {
    const report = buildLabReport(
      platform.describe(),
      platform.screen(),
      settings,
      paper,
      meter.current.summary(),
      speed,
      copyMeter.current.summary(),
      keeperRef.current?.report() ?? [],
      [...(engineRef.current?.workReport().map((line) => `now: ${line}`) ?? []), ...log.all()],
    );
    const copied = await platform.copyText(report);
    setMessage(copied ? `Copied, ${labVersion}. Paste it into the chat.` : `Copying was blocked. ${report}`);
  };

  return (
    <main className="lab">
      <canvas key={sheet} ref={canvasRef} aria-label="Paper" />
      {problem && (
        <div className="card lab-problem" role="alert">
          <p>{problem.message}</p>
          <button className="pill main" onClick={startAgain}>
            Start again
          </button>
          <p>
            Tap Copy details first and paste them to Claude. Then tap Start again. If that does not
            help, close Field Book and Safari fully in the app switcher and open Field Book again. If
            that fails too, restart the phone.
          </p>
          <button className="pill light" onClick={copy}>
            Copy details
          </button>
          <p>
            <small>
              {labVersion}. {problem.detail}. {log.all().slice(-3).join('; ')}
            </small>
          </p>
        </div>
      )}
      {hidden ? (
        <button className="pill lab-show" onClick={() => setHidden(false)}>
          Tools
        </button>
      ) : (
        <section className="lab-panel" inert={busy}>
          {more && (
            <div className="lab-settings">
              <h2>See the seven behaviors</h2>
              <p>Each one starts a new sheet. Then watch it dry, about a minute.</p>
              <div className="lab-actions two">
                {demos.map((demo) => (
                  <button key={demo.name} className="pill" onClick={() => show(demo)}>
                    {demo.name}
                  </button>
                ))}
              </div>
              <h2>New sheet of paper</h2>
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
              <h2>Tests</h2>
              <p>Both tests clear the page. The saving test takes about three minutes.</p>
              <div className="lab-actions two">
                <button className="pill" onClick={test}>
                  Speed test
                </button>
                <button className="pill" onClick={testSaving}>
                  Saving test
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
            <button className="pill" onClick={() => engineRef.current?.dryNow()}>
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
