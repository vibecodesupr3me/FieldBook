// What Home and the month know of the pages.
import { useEffect, useState } from 'react';
import { platform } from '../../platform';
import { allStored } from '../keeper';
import { log } from '../log';
import { listPages, onDesk, type PageCard } from '../pages';

const { files } = platform;

/** `who` asks is for the diary. */
export function usePages(who: string) {
  /** The newest first. Null until they are read. */
  const [pages, setPages] = useState<PageCard[] | null>(null);
  const [desk, setDesk] = useState<string | null>(null);
  /** To be told to the person. */
  const [unread, setUnread] = useState('');

  useEffect(() => {
    let left = false;
    const read = async () => {
      const start = performance.now();
      try {
        await allStored(files);
        const [all, last, used] = await Promise.all([listPages(files), onDesk(files), files.used()]);
        if (left) return;
        log.add(`${who}: ${all.length} pages in ${Math.round(performance.now() - start)} ms, ${used === null ? 'unknown' : Math.round(used / 1e6)} MB stored`);
        setPages(all);
        setDesk(last);
      } catch (error) {
        log.add(`${who}: ${String(error)}`);
        if (!left) setUnread('The phone could not read your pages. Nothing was deleted. Close Field Book fully and open it again.');
      }
    };
    void read();
    // It can come back as it was, after pages were painted in the lab.
    const stop = platform.onLeave(() => {}, () => void read());
    return () => {
      left = true;
      stop();
    };
  }, []);

  return { pages, desk, unread };
}
