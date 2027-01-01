import { describe, expect, it } from 'vitest';
import type { PersonBalances } from '@/features/settlements/types';
import { makeSettlement, mockId } from '@/test/factories';
import type { LedgerDetail } from '../ledger';
import {
  statementDocument,
  statementFilename,
  type StatementInput,
} from '../statement-pdf/document';
import { drawStatement } from '../statement-pdf/render';

type Cycle = PersonBalances['cycles'][number];
const NOV = mockId('cycle', 1);
const DEC = mockId('cycle', 2);

const cycle = (overrides: Partial<Cycle>): Cycle => ({
  cycle_id: DEC,
  label: 'dez-26-jan-27',
  reference_month: '2026-12-01',
  status: 'open',
  owed_cents: 0,
  i_owe_cents: 0,
  settled_cents: 0,
  received_cents: 0,
  paid_cents: 0,
  carried_in_cents: 0,
  carried_out_cents: 0,
  balance_cents: 0,
  agreed_cents: null,
  forecast_in_cents: 0,
  deferred_cents: 0,
  pending_cents: (overrides.balance_cents ?? 0) + (overrides.forecast_in_cents ?? 0),
  ...overrides,
});

const detail = (overrides: Partial<LedgerDetail> = {}): LedgerDetail => ({
  cycle_id: DEC,
  shares: [],
  settlements: [],
  paid_by_person: [],
  incomes: [],
  expenses: [],
  carryovers: [],
  ...overrides,
});

const share = (description: string, cents: number, installment?: [number, number]) => ({
  transaction_id: description,
  description,
  occurred_on: '2026-12-05',
  amount_cents: cents * 2,
  share_cents: cents,
  installment_number: installment?.[0] ?? null,
  installments_count: installment?.[1] ?? null,
  is_recurring: false,
});

const expense = (description: string, cents: number, settled = false) => ({
  transaction_id: description,
  description,
  occurred_on: '2026-12-10',
  due_date: '2026-12-15',
  amount_cents: cents,
  is_settled: settled,
  installment_number: null,
  installments_count: null,
  is_recurring: false,
});

function build(
  cycles: Cycle[],
  details: LedgerDetail[],
  { name = 'Mãe', ...input }: Partial<StatementInput> & { name?: string } = {},
) {
  return statementDocument({
    balances: {
      person: { id: mockId('person', 3), name },
      total_balance_cents: cycles.reduce((sum, c) => sum + c.balance_cents, 0),
      cycles,
    },
    details: new Map(details.map((d, i) => [cycles[i]!.cycle_id, d])),
    selfName: 'Ana',
    today: '2026-12-25',
    ...input,
  });
}

/** O `R$` vem com espaço fixo. */
const plain = <T>(value: T) => JSON.parse(JSON.stringify(value).replace(/\u00a0/g, ' ')) as T;

describe('conteúdo do extrato em PDF (FE-137)', () => {
  it('ela me deve: os dois lados pelo nome, com parcela, origem, total e a conta', () => {
    const document = plain(
      build(
        [
          cycle({
            owed_cents: 20000,
            i_owe_cents: 5000,
            received_cents: 3000,
            balance_cents: 12000,
          }),
        ],
        [
          detail({
            shares: [share('Mercado', 5000), share('Geladeira', 15000, [3, 12])],
            paid_by_person: [
              {
                transaction_id: 'f',
                description: 'Farmácia',
                occurred_on: '2026-12-09',
                amount_cents: 8000,
                my_amount_cents: 4000,
              },
            ],
            expenses: [expense('Pão', 1000, true)],
            settlements: [makeSettlement({ amount_cents: 3000 })],
          }),
        ],
      ),
    );
    expect(document).toMatchObject({
      title: 'Contas de Mãe e Ana',
      issued: 'Atualizado em 25/12/2026',
      greeting: 'Oi, Mãe!',
      intro: 'Este é o resumo das suas contas com Ana.',
      balance: { label: 'Total a acertar', note: 'De Mãe para Ana', amount: 'R$ 120,00' },
      singleCycle: false,
      overview: [],
    });
    expect(document.cycles).toEqual([
      {
        label: 'dez-26-jan-27',
        sections: [
          {
            title: 'De Mãe para Ana',
            continued: 'De Mãe para Ana (continuação)',
            rows: [
              { label: 'Geladeira, 3 de 12', note: 'Parte de R$ 300,00', amount: 'R$ 150,00' },
              { label: 'Mercado', note: 'Parte de R$ 100,00, 05/12', amount: 'R$ 50,00' },
            ],
            total: 'R$ 200,00',
          },
          {
            title: 'De Ana para Mãe',
            continued: 'De Ana para Mãe (continuação)',
            rows: [
              {
                label: 'Farmácia',
                note: 'Parte de R$ 80,00 que Mãe pagou, 09/12',
                amount: 'R$ 40,00',
              },
              { label: 'Pão', note: 'Pago', amount: 'R$ 10,00' },
            ],
            total: 'R$ 50,00',
          },
          {
            title: 'Acertos',
            continued: 'Acertos (continuação)',
            rows: [{ label: 'Mãe pagou a Ana', note: '14/12/2026', amount: 'R$ 30,00' }],
            total: null,
          },
        ],
        reckoning: [
          { label: 'De Mãe para Ana', amount: 'R$ 200,00' },
          { label: 'De Ana para Mãe', amount: '-R$ 50,00' },
          { label: 'Mãe já pagou', amount: '-R$ 30,00' },
        ],
        agreement: null,
        result: { label: 'A acertar', note: 'De Mãe para Ana', amount: 'R$ 120,00' },
      },
    ]);
  });

  it('prestações e recorrentes no topo e sem data; o que é inteiro não é "parte" (FE-175)', () => {
    const whole = (description: string, cents: number) => ({
      ...share(description, cents),
      amount_cents: cents,
    });
    const paidByHer = (description: string, mine: number) => ({
      transaction_id: description,
      description,
      occurred_on: '2026-12-09',
      amount_cents: 2000,
      my_amount_cents: mine,
    });
    const document = plain(
      build(
        [cycle({ owed_cents: 7000, i_owe_cents: 6000, balance_cents: 1000 })],
        [
          detail({
            shares: [
              whole('Farmácia', 1000),
              { ...whole('Internet', 2000), occurred_on: '2026-12-20', is_recurring: true },
              { ...share('Celular', 4000, [2, 10]), occurred_on: '2026-12-22' },
            ],
            paid_by_person: [paidByHer('Padaria', 2000), paidByHer('Feira', 1000)],
            expenses: [
              { ...expense('Aluguel', 2000), occurred_on: '2026-12-11', is_recurring: true },
              { ...expense('Diarista', 1000, true), is_recurring: true },
            ],
          }),
        ],
      ),
    );
    const notes = document.cycles[0]!.sections.map((s) => s.rows.map((r) => [r.label, r.note]));
    expect(notes).toEqual([
      [
        ['Internet', undefined],
        ['Celular, 2 de 10', 'Parte de R$ 80,00'],
        ['Farmácia', '05/12'],
      ],
      [
        ['Diarista', 'Pago'],
        ['Aluguel', undefined],
        ['Padaria', 'Pago por Mãe, 09/12'],
        ['Feira', 'Parte de R$ 20,00 que Mãe pagou, 09/12'],
      ],
    ]);
    expect(JSON.stringify(document)).not.toMatch(/vence/i);
  });

  it('eu devo: a conta parte do que eu pago e chega ao valor positivo da frase', () => {
    const document = plain(
      build(
        [cycle({ owed_cents: 1000, i_owe_cents: 6000, paid_cents: 2000, balance_cents: -3000 })],
        [
          detail({
            shares: [share('Mercado', 1000)],
            expenses: [expense('iPhone', 6000)],
            settlements: [makeSettlement({ amount_cents: -2000 })],
          }),
        ],
      ),
    );
    expect(document.balance).toEqual({
      label: 'Total a acertar',
      note: 'De Ana para Mãe',
      amount: 'R$ 30,00',
    });
    expect(JSON.stringify(document)).not.toMatch(/\bdeve\b/i);
    const [first] = document.cycles;
    expect(first!.reckoning).toEqual([
      { label: 'De Ana para Mãe', amount: 'R$ 60,00' },
      { label: 'De Mãe para Ana', amount: '-R$ 10,00' },
      { label: 'Ana já pagou', amount: '-R$ 20,00' },
    ]);
    expect(first!.sections[1]!.rows[0]!.note).toBe('10/12');
    expect(first!.sections[2]!.rows[0]).toMatchObject({
      label: 'Ana pagou a Mãe',
      amount: 'R$ 20,00',
    });
  });

  it('vários ciclos trazem o saldo de cada um, e o previsto entra na conta', () => {
    const cycles = [
      cycle({
        carried_in_cents: 4000,
        owed_cents: 1000,
        balance_cents: 5000,
        forecast_in_cents: 700,
      }),
      cycle({
        cycle_id: NOV,
        label: 'nov-dez-26',
        reference_month: '2026-11-01',
        status: 'closed',
        owed_cents: 4000,
        carried_out_cents: 4000,
      }),
    ];
    const details = [
      detail({ shares: [share('Mercado', 1000)] }),
      detail({ shares: [share('Passagens', 4000)] }),
    ];
    const document = plain(build(cycles, details));
    expect(document.balance!.amount).toBe('R$ 50,00');
    expect(document.overview).toEqual([
      { label: 'dez-26-jan-27', note: 'De Mãe para Ana', amount: 'R$ 57,00' },
      { label: 'nov-dez-26', note: 'Em dia', amount: 'R$ 0,00' },
    ]);
    expect(document.cycles[0]!.reckoning.map((r) => r.label)).toEqual([
      'De Mãe para Ana',
      'Saldo de meses anteriores, de nov-dez-26',
      'Saldo de meses anteriores, ainda pode mudar',
    ]);

    // De um ciclo só: o saldo em destaque é o dele, e o nome do outro ciclo continua.
    const one = plain(build(cycles, details, { cycleId: NOV }));
    expect(one).toMatchObject({
      intro: 'Este é o resumo das suas contas com Ana no ciclo nov-dez-26. Está tudo em dia!',
      balance: null,
      singleCycle: true,
      overview: [],
    });
    expect(one.cycles).toHaveLength(1);
    expect(one.cycles[0]!.reckoning.at(-1)!.label).toBe('Passou para dez-26-jan-27');
  });

  describe('valor combinado (FE-163)', () => {
    const JAN = mockId('cycle', 3);
    const dec = cycle({
      owed_cents: 500000,
      balance_cents: 500000,
      agreed_cents: 150000,
      deferred_cents: 350000,
      pending_cents: 150000,
    });
    const jan = cycle({
      cycle_id: JAN,
      label: 'jan-27-fev-27',
      reference_month: '2027-01-01',
      status: 'planned',
      owed_cents: 80000,
      balance_cents: 80000,
      forecast_in_cents: 350000,
    });
    const details = [
      detail({ shares: [share('Curso', 80000)] }),
      detail({ shares: [share('Viagem', 500000)] }),
    ];
    const cents = (amount: string) => Number(amount.replace(/\D/g, ''));

    it('o ciclo vale o combinado, o resto vai para o próximo, e a lista soma o destaque', () => {
      const document = plain(build([jan, dec], details));
      expect(document.balance!.amount).toBe('R$ 5.800,00');
      expect(document.overview.map((r) => r.amount)).toEqual(['R$ 4.300,00', 'R$ 1.500,00']);
      expect(document.cycles[0]).toMatchObject({
        agreement: null,
        reckoning: [
          { label: 'De Mãe para Ana', amount: 'R$ 800,00' },
          {
            label: 'Saldo de meses anteriores, de dez-26-jan-27, ainda pode mudar',
            amount: 'R$ 3.500,00',
          },
        ],
        result: { amount: 'R$ 4.300,00' },
      });
      expect(document.cycles[1]).toMatchObject({
        reckoning: [
          { label: 'De Mãe para Ana', amount: 'R$ 5.000,00' },
          { label: 'Fica para jan-27-fev-27', amount: '-R$ 3.500,00' },
        ],
        agreement: { label: 'Combinado para este ciclo', amount: 'R$ 1.500,00 de R$ 5.000,00' },
        result: { label: 'A acertar', note: 'De Mãe para Ana', amount: 'R$ 1.500,00' },
      });
      expect(JSON.stringify(document)).not.toMatch(/você|\bdeve\b|te paga/i);
    });

    it('o PDF de um ciclo destaca o combinado', () => {
      const document = plain(build([jan, dec], details, { cycleId: DEC }));
      expect(document).toMatchObject({
        intro: 'Este é o resumo das suas contas com Ana no ciclo dez-26-jan-27.',
        balance: { label: 'Total a acertar neste ciclo', amount: 'R$ 1.500,00' },
        overview: [],
      });
      expect(document.cycles[0]!.reckoning.at(-1)!.label).toBe('Fica para jan-27-fev-27');
    });

    it('sem próximo ciclo, a lista diz o que fica para depois e continua somando', () => {
      const last = { ...jan, agreed_cents: 150000, deferred_cents: 280000, pending_cents: 150000 };
      const document = plain(build([last, dec], details));
      expect(document.overview.at(-1)).toEqual({
        label: 'Fica para depois de jan-27-fev-27',
        note: 'Passa do combinado',
        amount: 'R$ 2.800,00',
      });
      expect(document.overview.reduce((sum, r) => sum + cents(r.amount), 0)).toBe(580000);

      const alone = plain(build([dec], [details[1]!]));
      expect(alone.balance!.amount).toBe('R$ 5.000,00');
      expect(alone.overview.map((r) => r.amount)).toEqual(['R$ 1.500,00', 'R$ 3.500,00']);
    });

    it('pago em parte, diz quanto falta', () => {
      const paid = {
        ...dec,
        received_cents: 50000,
        balance_cents: 450000,
        pending_cents: 100000,
      };
      const document = plain(build([paid], [details[1]!]));
      expect(document.cycles[0]!.agreement!.note).toBe('faltam R$ 1.000,00');
      expect(document.cycles[0]!.result.amount).toBe('R$ 1.000,00');
    });
  });

  it('com uma linha só, a conta não repete o resultado nem o total', () => {
    const document = build(
      [cycle({ owed_cents: 1000, balance_cents: 1000 })],
      [detail({ shares: [share('Mercado', 1000)] })],
    );
    expect(document.cycles[0]!.reckoning).toEqual([]);
    expect(document.cycles[0]!.sections[0]!.total).toBeNull();
  });

  it('ciclo só com o que veio de antes diz de onde é o valor (FE-163)', () => {
    const document = plain(build([cycle({ forecast_in_cents: 40000 })], [detail()]));
    expect(document.cycles[0]).toMatchObject({
      sections: [],
      reckoning: [{ label: 'Saldo de meses anteriores, ainda pode mudar', amount: 'R$ 400,00' }],
      result: { label: 'A acertar', note: 'De Mãe para Ana', amount: 'R$ 400,00' },
    });
  });

  it('não leva as notas nem as contas dos acertos, e fala pelo nome', () => {
    const text = JSON.stringify(
      build(
        [cycle({ received_cents: 3000, balance_cents: -3000 })],
        [detail({ settlements: [makeSettlement({ amount_cents: 3000, notes: 'só para mim' })] })],
      ),
    );
    expect(text).not.toContain('só para mim');
    expect(text).not.toContain(mockId('account', 3));
    expect(text).not.toMatch(/você|\bdeve\b|te paga/i);
  });

  it('tira o que a fonte não desenha, e nenhum item fica sem nome', () => {
    const document = build(
      [cycle({ owed_cents: 2000, balance_cents: 2000 })],
      [detail({ shares: [share('Pizza 🍕 à noite', 1000), share('🎉🎉', 1000)] })],
      { name: 'Mãe ❤️' },
    );
    expect(document.greeting).toBe('Oi, Mãe!');
    expect(build([], [], { name: '❤️' }).greeting).toBe('Oi!');
    expect(document.cycles[0]!.sections[0]!.rows.map((r) => r.label)).toEqual([
      'Pizza à noite',
      'Lançamento',
    ]);
  });

  it('nome do arquivo sem acentos nem espaços', () => {
    const today = '2026-12-25';
    expect(statementFilename({ name: 'Mãe', today })).toBe('extrato-mae-2026-12-25.pdf');
    expect(statementFilename({ name: 'Tia  Rosa/SP', cycle: 'dez-26-jan-27', today })).toBe(
      'extrato-tia-rosa-sp-dez-26-jan-27-2026-12-25.pdf',
    );
    expect(statementFilename({ name: '❤️', today })).toBe('extrato-2026-12-25.pdf');
  });
});

const read = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob, 'latin1');
  });
const pages = (pdf: string) => pdf.match(/\/Type \/Page\b/g)?.length;

describe('arquivo do extrato (FE-137)', () => {
  const withItems = (count: number, description = 'Compra') =>
    build(
      [cycle({ owed_cents: count * 1000, balance_cents: count * 1000 })],
      [
        detail({
          shares: Array.from({ length: count }, (_, i) => share(`${description} ${i + 1}`, 1000)),
        }),
      ],
    );

  it('extrato curto cabe numa página A5, com a fonte embutida', async () => {
    const blob = drawStatement(withItems(3));
    expect(blob.type).toBe('application/pdf');
    const pdf = await read(blob);
    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pages(pdf)).toBe(1);
    expect(pdf).toMatch(/\/MediaBox \[0 0 419\.\d+ 595\.\d+\]/);
    expect(pdf).toContain('/FontFile2');
    expect(pdf).toContain('/Lang (pt-BR)');
    expect(pdf).toContain('/Subtype /Image');
  });

  it('extrato longo continua em outras páginas, também com nomes sem espaço', async () => {
    expect(pages(await read(drawStatement(withItems(40))))).toBeGreaterThan(3);
    expect(pages(await read(drawStatement(withItems(3, 'x'.repeat(400)))))).toBeGreaterThan(1);
  });
});
