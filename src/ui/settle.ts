/**
 * Holds back changes that come in a burst and acts once, when things are calm.
 * `may` is asked at that moment; if it says no, the change waits for `nudge`.
 */
export function settle(act: () => void, may: () => boolean, calm: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const nudge = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (may()) act();
    }, calm);
  };
  return { nudge, stop: () => clearTimeout(timer) };
}
