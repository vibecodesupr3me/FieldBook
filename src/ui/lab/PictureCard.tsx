import { useEffect, useState } from 'react';
import { platform } from '../../platform';

export interface Taken {
  file: File;
  width: number;
  height: number;
}

export function PictureCard({ picture, onClose }: { picture: Taken; onClose(): void }) {
  const { file, width, height } = picture;
  const [url, setUrl] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    const made = URL.createObjectURL(file);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [file]);

  const share = async () => {
    const result = await platform.share(file);
    setNote(
      result === 'failed'
        ? 'Sharing did not work. Press and hold the picture, then tap Save to Photos.'
        : '',
    );
  };

  return (
    <div className="card lab-card lab-picture" role="dialog" aria-label="Your picture">
      {url && <img src={url} alt="Your painting" />}
      <p>
        {width} x {height}, {(file.size / 1e6).toFixed(1)} MB
      </p>
      {note && <p role="alert">{note}</p>}
      {/* Apart from making the picture, because the phone only shares right after a tap. */}
      <button className="pill main" onClick={share}>
        Share or save
      </button>
      <button className="pill light" onClick={onClose}>
        Close
      </button>
    </div>
  );
}
