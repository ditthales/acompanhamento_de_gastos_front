import { render, type RenderOptions } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { AppProviders } from '@/app/providers';
import { createSessionStore } from '@/features/auth/session-store';
import { createChannelHub } from './session';

/**
 * Renderiza um componente com os providers do app (Mantine, TanStack Query, sessão logada pelos
 * mocks e avisos), sem roteador. A sessão faz o boot pelo MSW (`refresh` + `GET /v1/me`); os
 * hooks de dados esperam o workspace e consultam sozinhos.
 */
export function renderWithProviders(ui: ReactElement, options?: RenderOptions) {
  const hub = createChannelHub();
  const store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<AppProviders sessionStore={store}>{ui}</AppProviders>, options);
  return { user, store, ...utils };
}
