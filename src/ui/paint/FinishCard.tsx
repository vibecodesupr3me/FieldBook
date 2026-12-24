// The question that Finish asks. It is high up, so the keyboard has room below it.
import { useState, type FormEvent } from 'react';
import { Icon } from '../Icon';
import './finishCard.css';

interface FinishCardProps {
  /** From before, when the page has one. */
  name: string;
  /** False while the painting is on its way back, because the phone took the graphics. */
  ready: boolean;
  /** Fails when the phone cannot store it. */
  onSave(name: string): Promise<void>;
  onClose(): void;
}

export function FinishCard({ name: before, ready, onSave, onClose }: FinishCardProps) {
  const [name, setName] = useState(before);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    (document.activeElement as HTMLElement | null)?.blur(); // puts the keyboard away
    setSaving(true);
    try {
      await onSave(name.trim());
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };

  return (
    <main className="finish" inert={saving}>
      <form onSubmit={save}>
        <header>
          <button type="button" className="finish-back" aria-label="Back to the painting" onClick={onClose}>
            <Icon name="back" />
          </button>
          <h1 className="hand">Finish the page</h1>
        </header>
        <label>
          <b>Name</b>
          <input
            className="hand"
            value={name}
            maxLength={60}
            autoFocus
            autoComplete="off"
            autoCorrect="off"
            enterKeyHint="done"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button className="pill main" disabled={!ready}>
          Save the page
        </button>
        {failed && <p role="alert">Not saved. The phone may be full. Make some room on it and tap Save again.</p>}
      </form>
    </main>
  );
}
