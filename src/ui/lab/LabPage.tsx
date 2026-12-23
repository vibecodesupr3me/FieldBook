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
import { connectInput } from './paintInput';
import { buildLabReport, sliders, startSettings } from './settings';
import { runSpeedTest, type SpeedResult } from './speedTest';

// As large as the open phone and as tall as the closed one, so folding only
// shows more or less of the same sheet.
const page = { width: 951, height: 678 };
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
const patience = [300, 1000, 2500];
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
  // For the small print: what went wrong since the page opened, and during what.
  const history = useRef<string[]>([]);
  const doing = useRef('painting');
  const triesLeft = useRef([...patience]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('Dry');
  const [speed, setSpeed] = useState<SpeedResult | null>(null);
  const meter = useRef(new FrameMeter());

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
      tiltWidth: settings.tiltWidth / 100,
      drySpeed: settings.drySpeed,
    });
  };

  const startAgain = () => {
    triesLeft.current = [...patience];
    setProblem(null);
    setBusy(false);
    setSheet((n) => n + 1);
  };

  useEffect(
    () => platform.onLeave(() => engineRef.current?.stop(), startAgain),
    [],
  );

  useEffect(() => {
    const canvas = canvasRef.current!;
    const engine = createEngine({
      onProblem: (message) => {
        history.current.push(`lost during ${doing.current}`);
        setProblem({ message, detail: 'context lost while in use' });
      },
    });
    let retry: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    let painting = false;
    let frame = 0;
    let disconnect = () => {};
    const fit = () =>
      engine.resize(canvas.clientWidth, canvas.clientHeight, Math.min(window.devicePixelRatio, 3));
    const observer = new ResizeObserver(fit);

    engine
      .start(canvas, { ...page, paper })
      .then(() => {
        if (left) return;
        engineRef.current = engine;
        applySettings(engine);
        engine.showWetMap(wetMap);
        observer.observe(canvas);
        disconnect = connectInput(canvas, engine, () => brush.current, (now) => {
          painting = now;
          if (!now) meter.current.pause();
        });
      })
      .catch((error: unknown) => {
        if (left) return;
        const wait = triesLeft.current.shift();
        if (error instanceof GraphicsProblem && wait !== undefined) {
          retry = setTimeout(() => setSheet((n) => n + 1), wait);
          return;
        }
        setProblem({
          message: error instanceof Error ? error.message : 'The paper could not start.',
          detail: error instanceof GraphicsProblem ? error.detail : 'unexpected error',
        });
      });

    const watch = (time: number) => {
      if (painting) meter.current.frame(time);
      frame = requestAnimationFrame(watch);
    };
    frame = requestAnimationFrame(watch);
    const timer = setInterval(() => {
      if (!engineRef.current) return;
      const { anyWet, secondsUntilDry } = engine.wetness();
      setStatus(anyWet ? `Wet, about ${Math.max(1, Math.ceil(secondsUntilDry))} s` : 'Dry');
    }, 500);
    return () => {
      left = true;
      clearTimeout(retry);
      cancelAnimationFrame(frame);
      clearInterval(timer);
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
    engineRef.current?.clear(kind);
    setPaper(kind);
  };

  const toggleWetMap = (on: boolean) => {
    engineRef.current?.showWetMap(on);
    setWetMap(on);
  };

  const test = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    setBusy(true);
    toggleWetMap(false);
    setMessage('Testing. Leave it alone for about ten seconds.');
    doing.current = 'speed test';
    const result = await runSpeedTest(engine, page);
    doing.current = 'painting';
    setSpeed(result);
    setBusy(false);
    setMessage(
      `Whole page wet: ${result.wholePageWet?.perSecond ?? 0} frames a second. Now paint a little, then copy the results.`,
    );
  };

  const show = async (demo: Demo) => {
    const engine = engineRef.current;
    const canvas = canvasRef.current;
    if (!engine || !canvas) return;
    setBusy(true);
    setMore(false);
    setMessage(`${demo.name}. ${demo.look}`);
    engine.clear();
    // Beside the panel on the open phone, above it on the closed one.
    const wide = canvas.clientWidth >= 560;
    const middle = wide ? { x: canvas.clientWidth / 4 - 30, y: 0 } : { x: -40, y: -canvas.clientHeight / 2 + 150 };
    doing.current = `demo ${demo.name}`;
    await demo.run(makeHand(engine, middle));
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
    );
    const copied = await platform.copyText(report);
    setMessage(copied ? 'Copied. Paste it into the chat.' : `Copying was blocked. ${report}`);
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
            If that does not help, the phone wants a fresh start: close Field Book fully and open it again. If it still fails, send
            Claude a picture of this.
          </p>
          <p>
            <small>Round 2, third version. {[problem.detail, ...history.current].join('; ')}</small>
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
              <p>Each one starts a new sheet and shows drying sped up.</p>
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
              <h2>Speed</h2>
              <p>The speed test clears the page.</p>
              <div className="lab-actions">
                <button className="pill" onClick={test}>
                  Speed test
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
          <p className="lab-status">{status}</p>
        </section>
      )}
    </main>
  );
}
