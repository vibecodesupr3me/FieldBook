import { useEffect, useRef, useState } from 'react';
import { engineVersion, paints, type PaperKind, type Tool, type WatercolorEngine } from '../../engine';
import { platform } from '../../platform';
import { Diary } from '../diary';
import { page } from '../drawingSize';
import { openRecording } from '../keeper';
import { loadedBrush, startSettings, usesPaint, version } from '../settings';
import { swatch } from '../swatches';
import { useSheet } from '../useSheet';
import { demos, makeHand, type Demo } from './demos';
import { PictureCard, type Taken } from './PictureCard';
import { checkRecording } from './recordingCheck';
import { buildLabReport, readDesk, sliders, tools, writeDesk } from './settings';
import { runSpeedTest, type SpeedResult } from './speedTest';

const papers: [PaperKind, string][] = [
  ['smooth', 'Smooth'],
  ['cold', 'Cold'],
  ['rough', 'Rough'],
];
const log = new Diary(platform.storage);
const hint =
  'Lean the Pencil for a wide wash. Hold it upright for a line. Move fast for dry brush. Two fingers zoom and move the page.';

export function LabPage() {
  const [desk] = useState(() => readDesk(platform.storage));
  const [settings, setSettings] = useState(desk.settings);
  const [paintId, setPaintId] = useState(desk.paintId);
  const [tool, setTool] = useState<Tool>(desk.tool);
  const [wetMap, setWetMap] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [more, setMore] = useState(false);
  const [message, setMessage] = useState(hint);
  const [replacing, setReplacing] = useState(false); // asked once whether the painting may go
  const [busy, setBusy] = useState(false);
  const [making, setMaking] = useState(false); // a picture
  const [picture, setPicture] = useState<Taken | null>(null);
  const [checking, setChecking] = useState<number | null>(null); // how much of the recording is painted, in percent
  const [speed, setSpeed] = useState<SpeedResult | null>(null);
  const busyNow = useRef(busy);
  busyNow.current = busy;
  const {
    number, canvasRef, engineRef, keeperRef, doing, paper, problem, status, history, shown,
    openSheet, startAgain, travel, dryNow, showAll, seen, measured,
  } = useSheet({
    log,
    settings,
    wetMap,
    brush: () => (busyNow.current ? null : loadedBrush(tool, paintId, settings)),
    say: (text) => setMessage(text ?? hint),
    onRestart: () => setBusy(false),
  });

  useEffect(() => log.add(`lab, ${version}`), []);
  useEffect(() => setReplacing(false), [problem]);
  useEffect(() => void writeDesk(platform.storage, { settings, paintId, tool }), [settings, paintId, tool]);

  const newSheet = (kind: PaperKind) => {
    void openSheet('new', kind);
  };

  const test = async () => {
    if (!engineRef.current) return;
    setBusy(true);
    setWetMap(false);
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
    setWetMap(false);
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
    setMaking(true);
    setMessage('Making the picture.');
    const start = performance.now();
    try {
      const { file, width, height } = await engine.exportImage(whole ? {} : { area: seen() });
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

  const copy = async () => {
    const { painting, moving, copying, saving, undoing, view } = measured();
    const report = buildLabReport(
      platform.describe(),
      platform.screen(),
      settings,
      paper,
      painting,
      speed,
      moving,
      copying,
      saving,
      undoing,
      view,
      [...(engineRef.current?.workReport().map((line) => `now: ${line}`) ?? []), ...log.all()],
    );
    const copied = await platform.copyText(report);
    setMessage(copied ? `Copied, ${version}. Paste it into the chat.` : `Copying was blocked. ${report}`);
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
        onClick={showAll}
      >
        {shown.percent}%
      </button>
    </>
  );

  return (
    <main className="lab">
      <canvas key={number} ref={canvasRef} aria-label="Paper" />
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
              {version}. {problem.detail}. {log.all().slice(-3).join('; ')}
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
                aria-pressed={usesPaint(tool) && paintId === id}
                onClick={() => {
                  setPaintId(id);
                  if (!usesPaint(tool)) setTool('brush');
                }}
              >
                <img src={swatch(id)} alt="" />
              </button>
            ))}
          </div>
          <div className="lab-actions four">
            <button
              className="pill"
              onClick={dryNow}
            >
              Dry it
            </button>
            <button className="pill" aria-pressed={wetMap} onClick={() => setWetMap(!wetMap)}>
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
            {status} <small>{version}</small>
          </p>
        </section>
      )}
    </main>
  );
}
