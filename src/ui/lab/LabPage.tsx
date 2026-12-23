import { useEffect, useRef, useState } from 'react';
import { createEngine, paints, type BrushState, type WatercolorEngine } from '../../engine';
import { platform } from '../../platform';
import { FrameMeter } from './frameMeter';
import { connectInput } from './paintInput';
import { buildLabReport, sliders, startSettings } from './settings';
import { runSpeedTest, type SpeedResult } from './speedTest';

// As large as the open phone and as tall as the closed one, so folding only
// shows more or less of the same sheet.
const page = { width: 951, height: 678 };
const firstPaints = ['violet', 'coral', 'yellow', 'indigo', 'teal', 'cerulean'];
const tray = paints.filter(({ id }) => firstPaints.includes(id));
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
  const [water, setWater] = useState(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState(hint);
  const [problem, setProblem] = useState('');
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState('Dry');
  const [speed, setSpeed] = useState<SpeedResult | null>(null);
  const meter = useRef(new FrameMeter());

  const brush = useRef<BrushState>(null!);
  brush.current = {
    tool: water ? 'water' : 'brush',
    size: settings.size,
    mix: water ? [] : [{ paintId, amount: 1 }],
    water: settings.water / 100,
    load: settings.load / 100,
  };

  useEffect(() => {
    const canvas = canvasRef.current!;
    const engine = createEngine({ onProblem: setProblem });
    let painting = false;
    let frame = 0;
    let disconnect = () => {};
    const fit = () =>
      engine.resize(canvas.clientWidth, canvas.clientHeight, Math.min(window.devicePixelRatio, 3));
    const observer = new ResizeObserver(fit);

    engine
      .start(canvas, { ...page, paper: 'cold' })
      .then(() => {
        engineRef.current = engine;
        observer.observe(canvas);
        disconnect = connectInput(canvas, engine, () => brush.current, (now) => {
          painting = now;
          if (!now) meter.current.pause();
        });
      })
      .catch((error: unknown) =>
        setProblem(error instanceof Error ? error.message : 'The paper could not start.'),
      );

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
      cancelAnimationFrame(frame);
      clearInterval(timer);
      observer.disconnect();
      disconnect();
      engineRef.current = null;
      engine.stop();
    };
  }, []);

  useEffect(() => {
    const engine = engineRef.current;
    engine?.setDryingSpeed(60 / settings.drying);
    engine?.setTuning({
      edge: settings.edge / 100,
      tiltWidth: settings.tiltWidth / 100,
      drySpeed: settings.drySpeed,
    });
  }, [settings]);

  const test = async () => {
    const engine = engineRef.current;
    if (!engine) return;
    setTesting(true);
    setMessage('Testing. Leave it alone for five seconds.');
    const result = await runSpeedTest(engine, page);
    setSpeed(result);
    setTesting(false);
    setMessage(
      `Whole page wet: ${result.wholePageWet?.perSecond ?? 0} frames a second. Now paint a little, then copy the results.`,
    );
  };

  const copy = async () => {
    const report = buildLabReport(
      platform.describe(),
      platform.screen(),
      settings,
      meter.current.summary(),
      speed,
    );
    const copied = await platform.copyText(report);
    setMessage(copied ? 'Copied. Paste it into the chat.' : `Copying was blocked. ${report}`);
  };

  return (
    <main className="lab">
      <canvas ref={canvasRef} aria-label="Paper" />
      {problem && (
        <p className="card lab-problem" role="alert">
          {problem}
        </p>
      )}
      <section className="lab-panel" inert={testing}>
        {open && (
          <div className="lab-settings">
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
            <p>The speed test clears the page.</p>
            {sliders.map(({ key, label, min, max, show }) => (
              <label key={key}>
                <span className="lab-label">
                  {label}
                  <b>{show(settings[key])}</b>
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
          </div>
        )}
        <p role="status">{message}</p>
        <div className="lab-tray">
          {tray.map(({ id, name }) => (
            <button
              key={id}
              className="lab-paint"
              aria-label={name}
              aria-pressed={!water && paintId === id}
              onClick={() => {
                setPaintId(id);
                setWater(false);
              }}
            >
              <img src={swatch(id)} alt="" />
            </button>
          ))}
        </div>
        <div className="lab-actions">
          <button className="pill lab-water" aria-pressed={water} onClick={() => setWater(!water)}>
            Water
          </button>
          <button className="pill" onClick={() => engineRef.current?.clear()}>
            New sheet
          </button>
          <button className="pill" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? 'Hide' : 'Sliders'}
          </button>
        </div>
        <p className="lab-status">{status}</p>
      </section>
    </main>
  );
}
