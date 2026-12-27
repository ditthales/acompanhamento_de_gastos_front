import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isStandalone, useStandalone } from '../standalone';

function mockDisplayMode(standalone: boolean) {
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: standalone && media === '(display-mode: standalone)',
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'standalone');
});

describe('isStandalone (FE-151)', () => {
  it('no navegador, não', () => {
    mockDisplayMode(false);
    expect(isStandalone()).toBe(false);
  });

  it('pelo ícone, sim: Android, computador e iPhone', () => {
    mockDisplayMode(true);
    expect(isStandalone()).toBe(true);
    expect(renderHook(() => useStandalone()).result.current).toBe(true);

    mockDisplayMode(false);
    Object.defineProperty(navigator, 'standalone', { configurable: true, value: true });
    expect(isStandalone()).toBe(true);
  });
});
