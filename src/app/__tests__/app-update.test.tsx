import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { MantineProvider } from '@mantine/core';
import {
  browser,
  createAppUpdate,
  hasUnsavedWork,
  watchForms,
  type AppUpdate,
} from '../app-update';
import { UpdatePrompt } from '../UpdatePrompt';

class FakeWorker extends EventTarget {
  state = 'installing';
  postMessage = vi.fn((message: { type: string }) => {
    if (message.type === 'SKIP_WAITING') this.become('activated');
  });
  become(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}
class FakeRegistration extends EventTarget {
  active: FakeWorker | null = new FakeWorker();
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
  update = vi.fn(() => Promise.resolve());
  /** O servidor tem versão nova: baixa e fica esperando. */
  download() {
    const worker = new FakeWorker();
    this.installing = worker;
    this.dispatchEvent(new Event('updatefound'));
    this.installing = null;
    this.waiting = worker;
    worker.become('installed');
    return worker;
  }
}

let registration: FakeRegistration;
let container: EventTarget & { controller: object | null; register: ReturnType<typeof vi.fn> };
let update: AppUpdate;
let busy: boolean;
let reload: ReturnType<typeof vi.fn<() => void>>;

beforeEach(() => {
  busy = false;
  registration = new FakeRegistration();
  container = Object.assign(new EventTarget(), {
    controller: {},
    register: vi.fn(() => Promise.resolve(registration)),
  });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container });
  reload = vi.fn<() => void>();
  vi.spyOn(browser, 'reload').mockImplementation(reload);
  update = createAppUpdate(() => busy);
});
afterEach(() => {
  update.stop();
  Reflect.deleteProperty(navigator, 'serviceWorker');
  vi.useRealTimers();
});

function setVisibility(state: 'hidden' | 'visible') {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
  act(() => void document.dispatchEvent(new Event('visibilitychange')));
}
const prompt = () => {
  const user = userEvent.setup();
  return {
    user,
    ...render(
      <MantineProvider env="test">
        <UpdatePrompt update={update} />
      </MantineProvider>,
    ),
  };
};
const TITLE = 'Há uma versão nova';

describe('Versão nova do app (FE-153)', () => {
  it('avisa quando a versão nova está pronta, e "Atualizar" troca e recarrega', async () => {
    const { user, container: page } = prompt();
    await act(() => update.start());
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();

    let worker!: FakeWorker;
    act(() => void (worker = registration.download()));
    expect(screen.getByText(TITLE)).toBeVisible();
    expect(reload).not.toHaveBeenCalled();
    expect(await axe(page)).toHaveNoViolations();

    await user.click(screen.getByRole('button', { name: 'Atualizar' }));
    expect(worker.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).toHaveBeenCalledOnce();
  });

  it('"Agora não" esconde o aviso sem trocar', async () => {
    const { user } = prompt();
    await act(() => update.start());
    act(() => void registration.download());
    await user.click(screen.getByRole('button', { name: 'Agora não' }));
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(reload).not.toHaveBeenCalled();
  });

  it('versão que já esperava ao abrir também avisa', async () => {
    registration.waiting = new FakeWorker();
    registration.waiting.state = 'installed';
    await update.start();
    expect(update.isReady()).toBe(true);
  });

  it('a primeira visita não é versão nova', async () => {
    container.controller = null;
    registration.active = null;
    await update.start();
    registration.download();
    container.dispatchEvent(new Event('controllerchange'));
    expect(update.isReady()).toBe(false);
  });

  it('outra aba atualizou: esta avisa, sem recarregar sozinha', async () => {
    await update.start();
    container.dispatchEvent(new Event('controllerchange'));
    expect(update.isReady()).toBe(true);
    expect(reload).not.toHaveBeenCalled();
    update.apply();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('ao voltar do segundo plano, troca sozinho, mas não com algo pela metade', async () => {
    await update.start();
    registration.download();
    busy = true;
    setVisibility('hidden');
    setVisibility('visible');
    expect(reload).not.toHaveBeenCalled();

    busy = false;
    setVisibility('hidden');
    expect(reload).not.toHaveBeenCalled();
    setVisibility('visible');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('procura versão nova ao abrir, ao voltar e a cada hora, e aguenta ficar sem rede', async () => {
    vi.useFakeTimers();
    registration.update.mockRejectedValue(new TypeError('offline'));
    await update.start();
    expect(container.register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' });
    setVisibility('hidden');
    setVisibility('visible');
    expect(registration.update).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(registration.update).toHaveBeenCalledTimes(2);
  });

  it('sem service worker, ou se o registro falhar, o app segue, e atualizar só recarrega', async () => {
    container.register.mockRejectedValue(new Error('sem espaço'));
    await update.start();
    Reflect.deleteProperty(navigator, 'serviceWorker');
    await createAppUpdate(() => false).start();
    update.apply();
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('Algo pela metade (FE-153)', () => {
  it('diálogo aberto ou formulário mexido nesta tela', async () => {
    const stop = watchForms();
    const user = userEvent.setup();
    const { unmount } = render(
      <>
        <button type="button">Fora</button>
        <form aria-label="Perfil">
          <input aria-label="Nome" />
        </form>
      </>,
    );
    await user.click(screen.getByRole('button'));
    expect(hasUnsavedWork()).toBe(false);
    await user.type(screen.getByRole('textbox'), 'Ana');
    expect(hasUnsavedWork()).toBe(true);

    window.history.replaceState(null, '', '/pessoas');
    expect(hasUnsavedWork()).toBe(false);
    unmount();
    render(<div role="dialog" aria-label="Novo" />);
    expect(hasUnsavedWork()).toBe(true);
    stop();
  });
});
