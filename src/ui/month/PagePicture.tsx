import { useEffect, useState } from 'react';
import { platform } from '../../platform';
import { readPicture, type PageCard } from '../pages';

/** Bare paper until the picture is there. `large` is for Home. */
export function PagePicture({ page, large = false }: { page: PageCard; large?: boolean }) {
  const [address, setAddress] = useState('');
  useEffect(() => {
    let left = false;
    let made = '';
    readPicture(platform.files, page.id, large).then(
      (picture) => {
        if (left || !picture) return;
        made = URL.createObjectURL(picture);
        setAddress(made);
      },
      () => {}, // then it stays bare paper
    );
    return () => {
      left = true;
      URL.revokeObjectURL(made);
    };
  }, [page, large]);
  return <span className="month-picture">{address && <img src={address} alt="" draggable={false} />}</span>;
}
