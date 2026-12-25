import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { preventPinchZoom } from '../prevent-zoom';

beforeAll(preventPinchZoom);
afterEach(() => vi.unstubAllGlobals());

function pinch(maxTouchPoints: number): Event {
  vi.stubGlobal('navigator', { maxTouchPoints });
  const event = new Event('gesturestart', { bubbles: true, cancelable: true });
  document.body.dispatchEvent(event);
  return event;
}

test('cancela a pinça em tela de toque', () => {
  expect(pinch(5).defaultPrevented).toBe(true);
});

test('deixa o zoom do trackpad no computador', () => {
  expect(pinch(0).defaultPrevented).toBe(false);
});
