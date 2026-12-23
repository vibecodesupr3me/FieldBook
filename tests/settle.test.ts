import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { settle } from '../src/ui/settle';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('settling', () => {
  it('acts once after a burst', () => {
    const act = vi.fn();
    const size = settle(act, () => true, 300);
    size.nudge();
    vi.advanceTimersByTime(200);
    size.nudge();
    vi.advanceTimersByTime(299);
    expect(act).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(act).toHaveBeenCalledTimes(1);
  });

  it('does nothing in the background, and catches up afterwards', () => {
    const act = vi.fn();
    let inFront = true;
    const size = settle(act, () => inFront, 300);
    size.nudge(); // iOS shrinks the page while the person leaves
    inFront = false;
    vi.advanceTimersByTime(5000);
    expect(act).not.toHaveBeenCalled();
    inFront = true;
    size.nudge();
    vi.advanceTimersByTime(300);
    expect(act).toHaveBeenCalledTimes(1);
  });
});
