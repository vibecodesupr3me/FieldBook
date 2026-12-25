import { useEffect, useState } from 'react';
import { platform } from '../../platform';
import { allStored } from '../keeper';
import { onDesk } from '../pages';
import { version } from '../settings';

interface HomePageProps {
  /** `last` goes on with the page on the desk. */
  onPaint(start: 'last' | 'new'): void;
  onPages(): void;
}

export function HomePage({ onPaint, onPages }: HomePageProps) {
  const [begun, setBegun] = useState(false);

  useEffect(() => {
    const { files } = platform;
    // When the phone cannot say, the painting screen explains what is wrong.
    allStored(files).then(() => onDesk(files)).then((id) => setBegun(id !== null), () => setBegun(true));
  }, []);

  return (
    <main className="split">
      <section className="pane home">
        <h1 className="hand">Field Book</h1>
        {begun && (
          <button className="pill main" onClick={() => onPaint('last')}>
            Keep painting
          </button>
        )}
        <button className={begun ? 'pill light' : 'pill main'} onClick={() => onPaint('new')}>
          Just paint
        </button>
        <button className="pill light" onClick={onPages}>
          All pages
        </button>
        <a className="pill light" href={`${import.meta.env.BASE_URL}lab/`}>
          Open the paint lab
        </a>
        <a className="pill light" href={`${import.meta.env.BASE_URL}check/`}>
          Open the device check
        </a>
        <p>{version}</p>
      </section>
    </main>
  );
}
