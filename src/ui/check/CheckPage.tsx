import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { platform } from '../../platform';
import { directionDegrees, PenStats, tiltDegrees, type PenPoint } from './penStats';
import {
  buildReport,
  describeFold,
  describeTilt,
  describeTouches,
  parseSnapshots,
  positions,
  record,
  stayedAlive,
  type Position,
  type Snapshots,
} from './report';
import { ScribblePad, type Stroke } from './ScribblePad';

const storageKey = 'field-book.check';

// Made once each time the page loads. If folding the phone reloads the page,
// the id changes and the drawing is gone, which is what this page looks for.
const pageId = Math.random().toString(36).slice(2, 7);
const openedAt = performance.now();
const graphics = platform.probeGraphics();
const strokes: Stroke[] = [];

const yes = (value: boolean) => (value ? 'Yes' : 'No');

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      <dl>{children}</dl>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

export function CheckPage() {
  // Pencil numbers since the last recording, so each position gets its own.
  const [stats, setStats] = useState(() => new PenStats());
  const [snapshots, setSnapshots] = useState<Snapshots>(() =>
    parseSnapshots(platform.storage.read(storageKey)),
  );
  const [message, setMessage] = useState('');
  const [, refresh] = useState(0);
  const lastPoint = useRef<PenPoint | null>(null);
  const sizeChanges = useRef(0);

  const onPen = useCallback((point: PenPoint) => {
    lastPoint.current = point;
  }, []);

  useEffect(() => {
    // Redrawing the numbers four times a second keeps the scribble smooth.
    const timer = setInterval(() => refresh((n) => n + 1), 250);
    const stop = platform.onScreenChange(() => {
      sizeChanges.current += 1;
      refresh((n) => n + 1);
    });
    return () => {
      clearInterval(timer);
      stop();
    };
  }, []);

  useEffect(() => {
    // The whole page listens, because a palm often rests outside the scribble area.
    const touch = (event: PointerEvent) => {
      if (event.pointerType === 'touch') stats.touch();
    };
    window.addEventListener('pointerdown', touch);
    return () => window.removeEventListener('pointerdown', touch);
  }, [stats]);

  const save = (position: Position) => {
    const next = record(snapshots, position, {
      pageId,
      secondsAlive: Math.round((performance.now() - openedAt) / 1000),
      strokesOnPage: strokes.length,
      sizeChanges: sizeChanges.current,
      graphicsLost: graphics.timesLost(),
      screen: platform.screen(),
      fold: platform.fold(),
      pen: stats.summary(),
    });
    const stored = platform.storage.write(storageKey, JSON.stringify(next));
    setSnapshots(next);
    setStats(new PenStats());
    const drew = next[position]!.pen.strokes > 0;
    setMessage(
      `Recorded ${position}.` +
        (drew ? '' : ' No Pencil strokes yet: scribble, then tap it again.') +
        (stored ? '' : ' This browser would not save it, so keep the page open.'),
    );
  };

  const report = buildReport(platform.describe(), graphics.info, snapshots);
  const copy = async () => {
    const copied = await platform.copyText(report);
    setMessage(
      copied
        ? 'Copied. Paste it into the chat.'
        : 'Copying was blocked. Press and hold the text under Results, then copy it.',
    );
  };

  const screen = platform.screen();
  const pen = stats.summary();
  const point = lastPoint.current;
  const { canDrawTo } = graphics.info;
  const alive = stayedAlive(snapshots);
  const { top, right, bottom, left } = screen.safeArea;

  return (
    <main className="split">
      <section className="pane paper">
        <ScribblePad stats={stats} strokes={strokes} onPen={onPen} />
        <div className="buttons">
          {positions.map((position) => (
            <button key={position} className="pill light" onClick={() => save(position)}>
              {snapshots[position] ? '✓ ' : ''}Record {position}
            </button>
          ))}
        </div>
        <button className="pill main" onClick={copy}>
          Copy results
        </button>
        <p className="message" role="status">
          {message || 'Scribble with the Pencil, then record how the phone is folded.'}
        </p>
      </section>

      <section className="pane">
        <h1>Device check</h1>
        <Card title="Pencil">
          <Row label="Tilt now">
            {point ? `${Math.round(tiltDegrees(point.altitude))}°` : 'No Pencil yet'}
          </Row>
          <Row label="Leaning towards">
            {point ? `${directionDegrees(point.azimuth)}°` : 'No Pencil yet'}
          </Row>
          <Row label="Tilt range">{describeTilt(pen)}</Row>
          <Row label="Points per second">{pen.pointsPerSecond}</Row>
          <Row label="Events per second">{pen.eventsPerSecond}</Row>
          <Row label="Touches">{describeTouches(pen)}</Row>
        </Card>
        <Card title="Screen">
          <Row label="Usable size">
            {screen.viewport.width} x {screen.viewport.height}
          </Row>
          <Row label="Pixel ratio">{screen.pixelRatio}</Row>
          <Row label="Safe edges">
            top {top}, right {right}, bottom {bottom}, left {left}
          </Row>
          <Row label="From Home Screen">{yes(screen.installed)}</Row>
          <Row label="Fold">{describeFold(platform.fold())}</Row>
        </Card>
        <Card title="Staying alive">
          <Row label="Page id">{pageId}</Row>
          <Row label="Size changes">{sizeChanges.current}</Row>
          <Row label="Strokes kept">{strokes.length}</Row>
          <Row label="Survived folding">
            {alive === null ? 'Record two positions' : yes(alive)}
          </Row>
        </Card>
        <Card title="Graphics">
          <Row label="WebGL2">{yes(graphics.info.webgl2)}</Row>
          <Row label="16-bit float textures">{yes(canDrawTo.rgba16f)}</Row>
          <Row label="32-bit float textures">{yes(canDrawTo.rgba32f)}</Row>
          <Row label="Graphics memory lost">{graphics.timesLost()} times</Row>
        </Card>
        <section className="card">
          <h2>Results</h2>
          <pre>{report}</pre>
        </section>
      </section>
    </main>
  );
}
