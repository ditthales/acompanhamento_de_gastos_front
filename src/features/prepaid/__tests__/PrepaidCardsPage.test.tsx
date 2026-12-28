import { notifications } from '@mantine/notifications';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { axe } from 'vitest-axe';
import { createQueryClient } from '@/api/query-client';
import { App } from '@/app/App';
import { createSessionStore, type SessionStore } from '@/features/auth/session-store';
import { db } from '@/test/db';
import { errorOnce } from '@/test/errors';
import { mockId } from '@/test/factories';
import { asViewer } from '@/test/roles';
import { seedPrepaid } from '@/test/seed';
import { createChannelHub } from '@/test/session';

const MEAL = mockId('prepaidCard', 1);

let store: SessionStore;
beforeEach(() => {
  // As situações do exemplo da issue dependem do dia: 27/12, ao meio-dia de São Paulo.
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-27T15:00:00Z') });
});
afterEach(() => {
  store?.stop();
  notifications.cleanQueue();
  vi.useRealTimers();
});

async function renderCards(search = '') {
  window.history.replaceState(null, '', `/pre-pagos${search}`);
  const hub = createChannelHub();
  store = createSessionStore({ createChannel: () => hub.channel() });
  const user = userEvent.setup();
  const utils = render(<App sessionStore={store} queryClient={createQueryClient()} />);
  await screen.findByRole('heading', { name: 'Pré-pagos', level: 1 });
  return { user, ...utils };
}

const cards = async () =>
  within(await screen.findByRole('list', { name: 'Pré-pagos' })).getAllByRole('listitem');
const texts = async () => (await cards()).map((c) => c.textContent.replace(/\s/g, ' '));
const row = (name: string) => db.prepaidCards.find((c) => c.name === name)!;

describe('PrepaidCardsPage (FE-165)', () => {
  it('nome, saldo e situação, nessa ordem, sem somar os cartões', async () => {
    seedPrepaid(db);
    const { container } = await renderCards();
    expect(await texts()).toEqual([
      'AlimentaçãoR$ 300,00Conferido em 20/12Gastei',
      'CombustívelR$ 35,50Recarga de R$ 300,00 prevista para 25/12Registrar recargaGastei',
      'RefeiçãoR$ 420,00R$ 84,00 por dia até 01/01Gastei',
    ]);
    expect(screen.getByText('Só para acompanhar. Não entra nos totais do ciclo.')).toBeVisible();
    expect(document.body).not.toHaveTextContent('R$ 755,50');
    expect((await axe(container)).violations).toEqual([]);
  });

  it('vazia: explica para que serve e cria sem recarga', async () => {
    const { user } = await renderCards();
    expect(await screen.findByRole('heading', { name: 'Nenhum cartão ainda' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Novo cartão' }));
    const form = await screen.findByRole('form', { name: 'Novo cartão' });
    await user.type(within(form).getByLabelText(/^Nome/), 'Alimentação');
    await user.type(within(form).getByLabelText('Saldo de hoje'), '300');
    expect((await axe(form)).violations).toEqual([]);
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(async () =>
      expect(await texts()).toEqual(['AlimentaçãoR$ 300,00Conferido em 27/12Gastei']),
    );
    expect(window.location.search).toBe('');
    expect(row('Alimentação')).toMatchObject({ topup_cents: null, topup_day: null });
  });

  it('cria com recarga: valor e dia vão juntos, e o dia 31 avisa dos meses curtos', async () => {
    seedPrepaid(db);
    const { user } = await renderCards('?dialog=novo-pre-pago');
    const form = await screen.findByRole('form', { name: 'Novo cartão' });
    await user.type(within(form).getByLabelText(/^Nome/), 'Transporte');
    await user.type(within(form).getByLabelText('Valor'), '200');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Informe o dia da recarga.')).toBeVisible();

    await user.type(within(form).getByLabelText('Dia'), '31');
    expect(
      within(form).getByText('Em meses mais curtos, no último dia.', { exact: false }),
    ).toBeVisible();
    await user.clear(within(form).getByLabelText('Valor'));
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Informe o valor da recarga.')).toBeVisible();

    await user.type(within(form).getByLabelText('Valor'), '200');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(async () =>
      expect(await texts()).toContain('TransporteR$ 0,00Próxima recarga em 31/12Gastei'),
    );
  });

  it('nome repetido mostra o erro no campo', async () => {
    seedPrepaid(db);
    const { user } = await renderCards('?dialog=novo-pre-pago');
    const form = await screen.findByRole('form', { name: 'Novo cartão' });
    await user.type(within(form).getByLabelText(/^Nome/), 'refeição');
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    expect(await within(form).findByText('Já existe um cartão ativo com esse nome.')).toBeVisible();
    expect(within(form).getByLabelText(/^Nome/)).toBeInvalid();
  });

  it('edita tirando a recarga, sem oferecer o saldo', async () => {
    seedPrepaid(db);
    const { user } = await renderCards(`?dialog=editar-pre-pago&card=${MEAL}`);
    const form = await screen.findByRole('form', { name: 'Editar Refeição' });
    expect(within(form).queryByLabelText('Saldo de hoje')).toBeNull();
    await user.clear(within(form).getByLabelText('Valor'));
    await user.clear(within(form).getByLabelText('Dia'));
    await user.click(within(form).getByRole('button', { name: 'Salvar' }));
    await waitFor(async () =>
      expect(await texts()).toContain('RefeiçãoR$ 420,00Conferido em 20/12Gastei'),
    );
  });

  it('mostra os arquivados no fim, e restaura', async () => {
    seedPrepaid(db);
    const { user } = await renderCards();
    await cards();
    await user.click(screen.getByRole('switch', { name: 'Mostrar arquivados' }));
    expect((await texts()).at(-1)).toBe('CulturaArquivadoR$ 15,00Conferido em 28/10');
    await user.click(screen.getByRole('button', { name: 'Restaurar Cultura' }));
    expect(await screen.findByText('Cultura voltou para a lista.')).toBeInTheDocument();
    expect(row('Cultura').archived_at).toBeNull();
  });

  it('"Gastei" direto da lista: valor em foco, e o saldo muda sem recarregar', async () => {
    seedPrepaid(db);
    const { user } = await renderCards();
    await cards();
    expect(screen.getByRole('link', { name: 'Refeição' })).toHaveAttribute(
      'href',
      `/pre-pagos/${MEAL}`,
    );
    await user.click(screen.getByRole('link', { name: 'Gastei em Refeição' }));
    const dialog = await screen.findByRole('dialog', { name: 'Gastei em Refeição' });
    await waitFor(() => expect(within(dialog).getByLabelText(/^Valor/)).toHaveFocus());
    await user.keyboard('32,50{Enter}');
    await waitFor(async () =>
      expect(await texts()).toContain('RefeiçãoR$ 387,50R$ 77,50 por dia até 01/01Gastei'),
    );
  });

  it('registrar a recarga atrasada tira o aviso da lista', async () => {
    seedPrepaid(db);
    const { user } = await renderCards();
    await cards();
    await user.click(screen.getByRole('link', { name: 'Registrar recarga em Combustível' }));
    const dialog = await screen.findByRole('dialog', { name: 'Recarga em Combustível' });
    expect(await within(dialog).findByLabelText(/^Valor/)).toHaveValue('300,00');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(async () =>
      expect((await texts())[1]).toMatch(/^CombustívelR\$ 335,50.*por dia/),
    );
    expect(screen.queryByRole('link', { name: /Registrar recarga/ })).toBeNull();
  });

  it('erro ao carregar, com tentar de novo', async () => {
    seedPrepaid(db);
    errorOnce('GET', '/prepaid-cards', 400, 'VALIDATION_ERROR');
    const { user } = await renderCards();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar os cartões.',
    );
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await cards()).toHaveLength(3);
  });

  it('viewer vê a lista, sem ações', async () => {
    seedPrepaid(db);
    asViewer();
    await renderCards('?dialog=novo-pre-pago');
    expect(await cards()).toHaveLength(3);
    expect(screen.queryByRole('button', { name: /Novo|Arquivar/ })).toBeNull();
    expect(screen.queryByRole('link', { name: /Gastei|Registrar/ })).toBeNull();
    expect(screen.queryByRole('form')).toBeNull();
  });

  it('o pré-pago não aparece como conta de um lançamento', async () => {
    seedPrepaid(db);
    const { user } = await renderCards('?dialog=lancamento');
    const dialog = await screen.findByRole('dialog', { name: /lançamento/i });
    await user.click(await within(dialog).findByRole('combobox', { name: /Conta/ }));
    expect(await screen.findByRole('option', { name: /Inter/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Refeição|Alimentação/ })).toBeNull();
  });
});
