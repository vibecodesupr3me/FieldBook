// All pages of one day, over Home or the month.
import { Icon } from '../Icon';
import type { PageCard } from '../pages';
import { PagePicture } from './PagePicture';
import './month.css';

interface DayCardProps {
  day: string;
  pages: readonly PageCard[];
  /** What the arrow says. */
  back: string;
  problem: string;
  inert: boolean;
  onClose(): void;
  onOpen(id: string): void;
}

export function DayCard({ day, pages, back, problem, inert, onClose, onOpen }: DayCardProps) {
  return (
    <main className="day" inert={inert} onClick={({ target, currentTarget }) => target === currentTarget && onClose()}>
      <section>
        <header>
          <button className="month-back" aria-label={back} onClick={onClose}>
            <Icon name="back" />
          </button>
          <h1 className="hand">{day}</h1>
        </header>
        <div className="day-pages">
          {pages.map((page) => (
            <button key={page.id} className="month-page" aria-label={page.name || 'no name'} onClick={() => onOpen(page.id)}>
              <PagePicture page={page} />
              <span className="month-name">{page.name}</span>
            </button>
          ))}
        </div>
        {problem && <p role="alert">{problem}</p>}
      </section>
    </main>
  );
}
