import { describe, expect, it } from 'vitest';
import { paints } from '../src/engine';
import { mostPaints, readDesk, withPaint, writeDesk, type Desk } from '../src/ui/paint/desk';

const storage = (text: string | null = null) => {
  let kept = text;
  return { read: () => kept, write: (_: string, value: string) => ((kept = value), true) };
};
const usual: Desk = { tray: ['violet', 'coral', 'yellow', 'indigo', 'teal'], paintId: 'violet', tool: 'brush' };

describe('the paints on the desk', () => {
  it('go on the tray in the order they are added, up to nine', () => {
    const all = paints.map(({ id }) => id).reduce((desk, id) => (desk.tray.includes(id) ? desk : withPaint(desk, id)), usual);
    expect(all.tray).toEqual([...usual.tray, 'cerulean', 'green', 'viridian', 'rose']);
    expect(all.tray).toHaveLength(mostPaints);
    expect(all.paintId).toBe('violet');
  });

  it('leave one behind, and its neighbor is chosen in place of one that goes', () => {
    expect(withPaint({ ...usual, paintId: 'coral' }, 'coral')).toMatchObject({ paintId: 'yellow' });
    expect(withPaint({ ...usual, paintId: 'teal' }, 'teal')).toMatchObject({ paintId: 'indigo' });
    expect(withPaint({ ...usual, paintId: 'teal' }, 'coral')).toMatchObject({ paintId: 'teal' });
    const one: Desk = { ...usual, tray: ['violet'] };
    expect(withPaint(one, 'violet')).toBe(one);
  });

  it('come back as they were, also from before there was a paint box', () => {
    const phone = storage();
    const desk: Desk = { tray: ['grey', 'rose'], paintId: 'rose', tool: 'lift' };
    writeDesk(phone, desk);
    expect(readDesk(phone)).toEqual(desk);
    expect(readDesk(storage('{"paintId":"teal","tool":"water"}'))).toEqual({ ...usual, paintId: 'teal', tool: 'water' });
  });

  it('are the usual five when what was stored makes no sense', () => {
    for (const text of [null, '{oops', 'null', '[]', '{"tray":"violet"}', '{"tray":[]}', '{"tray":[3,"pink"],"paintId":"pink"}']) {
      expect(readDesk(storage(text)), String(text)).toEqual(usual);
    }
    const twice = JSON.stringify({ tray: ['rose', 'rose', 'pink', ...paints.map(({ id }) => id)], paintId: 'grey' });
    expect(readDesk(storage(twice)).tray).toHaveLength(mostPaints);
    expect(readDesk(storage(twice))).toMatchObject({ paintId: 'rose' });
  });
});
