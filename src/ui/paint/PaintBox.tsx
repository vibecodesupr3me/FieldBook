// Screen 08: choose up to nine of the twelve paints. It lies over the painting, which stays
// open below, so nothing is lost. Where everything goes is in paintBox.css.
import { paints } from '../../engine';
import { Icon } from '../Icon';
import { swatch } from '../swatches';
import { mostPaints } from './desk';
import './paintBox.css';

interface PaintBoxProps {
  /** The paints on the tray, in their order. */
  tray: readonly string[];
  /** Puts it on the tray, or takes it off. */
  onPaint(id: string): void;
  onDone(): void;
}

export function PaintBox({ tray, onPaint, onDone }: PaintBoxProps) {
  const full = tray.length === mostPaints;
  const last = tray.length === 1;
  const help = full
    ? 'Nine is the limit. Tap one of yours to swap it out.'
    : last
      ? 'One paint always stays. Tap another to add it.'
      : 'Tap a paint to add it. Tap it again to take it out.';
  return (
    <main className="box">
      <section className="box-yours">
        <button className="box-back" aria-label="Back to the painting" onClick={onDone}>
          <Icon name="back" />
        </button>
        <h1 className="hand">Your paints</h1>
        <div className="box-places">
          {Array.from({ length: mostPaints }, (_, i) => {
            const paint = paints.find(({ id }) => id === tray[i]);
            if (!paint) return <span key={i} className="box-empty" />;
            const { id, name } = paint;
            return (
              <button key={id} aria-label={`Take out ${name}`} disabled={last} onClick={() => onPaint(id)}>
                <img src={swatch(id)} alt="" draggable={false} />
                <span>{name}</span>
              </button>
            );
          })}
          <b className="box-count">
            {tray.length} of {mostPaints}
          </b>
        </div>
        <p role="status">{help}</p>
      </section>
      <section className="box-all">
        <h2>Paint box</h2>
        <div className="box-paints">
          {paints.map(({ id, name }) => {
            const mine = tray.includes(id);
            return (
              <button key={id} aria-pressed={mine} disabled={mine ? last : full} onClick={() => onPaint(id)}>
                <img src={swatch(id)} alt="" draggable={false} />
                <span>{name}</span>
                {mine && (
                  <span className="box-tick">
                    <Icon name="tick" size={17} />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button className="pill main" onClick={onDone}>
          Done
        </button>
      </section>
    </main>
  );
}
