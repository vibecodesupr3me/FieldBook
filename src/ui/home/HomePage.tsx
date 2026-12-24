import { version } from '../settings';

export function HomePage({ onPaint }: { onPaint(): void }) {
  return (
    <main className="split">
      <section className="pane home">
        <h1 className="hand">Field Book</h1>
        <button className="pill main" onClick={onPaint}>
          Paint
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
