import '@testing-library/jest-dom/vitest';
import { notifications } from '@mantine/notifications';
import { cleanup, configure } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, expect, vi } from 'vitest';
import * as axeMatchers from 'vitest-axe/matchers';
import { reset as resetDb } from './db';
import { server } from './server';

expect.extend(axeMatchers);

// As telas são carregadas sob demanda, e numa máquina carregada isso passa do 1 s padrão (FE-144).
// Fica abaixo do `testTimeout`, para o erro dizer qual elemento faltou.
configure({ asyncUtilTimeout: 5000 });

// O jsdom não tem matchMedia nem ResizeObserver, que o Mantine usa.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
});
// Nem scrollIntoView, que o Combobox do Mantine chama ao navegar pelas opções.
if (!('scrollIntoView' in Element.prototype)) {
  Object.defineProperty(Element.prototype, 'scrollIntoView', { value: () => undefined });
}
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

// Requisição sem handler é erro: o teste precisa declarar o que a tela chama.
beforeAll(() => server.listen({ onUnhandledFrame: 'error' }));
afterEach(() => {
  cleanup();
  // Os toasts vivem num store global do Mantine: sem limpar, passam de um teste para o outro
  // (e os além de 3 ficam na fila).
  notifications.clean();
  server.resetHandlers();
  resetDb();
  // O espaço escolhido (FE-140) não passa de um teste para o outro.
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});
afterAll(() => server.close());
