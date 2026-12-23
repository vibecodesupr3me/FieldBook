export function HomePage() {
  return (
    <main className="split">
      <section className="pane home">
        <h1 className="hand">Field Book</h1>
        <a className="pill main" href={`${import.meta.env.BASE_URL}lab/`}>
          Open the paint lab
        </a>
        <a className="pill light" href={`${import.meta.env.BASE_URL}finder/`}>
          Open the crash finder
        </a>
        <a className="pill light" href={`${import.meta.env.BASE_URL}check/`}>
          Open the device check
        </a>
      </section>
    </main>
  );
}
