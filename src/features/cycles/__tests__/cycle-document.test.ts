import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { registerSession } from '@/api/client';
import { db } from '@/test/db';
import { makeCycle, mockId } from '@/test/factories';
import { seedFullCycle } from '@/test/full-cycle';
import { MOCK_ACCESS_TOKEN } from '@/test/handlers';
import { SEED, SEED_WS, SHARED_WS, seedGeneralBudget } from '@/test/seed';
import { cycleDocument, cycleFilename, type CycleDocumentInput } from '../cycle-pdf/document';
import { fetchCycle } from '../cycle-pdf/fetch';
import { documentText, sectionText } from './cycle-pdf-text';

/** 11:14 no Recife. */
const NOW = new Date('2026-12-30T14:14:00Z');
let unregister: () => void;
beforeEach(() => {
  unregister = registerSession({
    getAccessToken: () => MOCK_ACCESS_TOKEN,
    refresh: () => Promise.reject(new Error('sem renovação')),
    clear: () => undefined,
  });
});
afterEach(() => unregister());

async function build(
  cycleId: string = SEED.cycles.open,
  { ws = SEED_WS, ...input }: Partial<CycleDocumentInput> & { ws?: string } = {},
) {
  return cycleDocument({
    data: await fetchCycle(ws, cycleId),
    viewerName: 'Ana',
    timeZone: 'America/Recife',
    now: NOW,
    ...input,
  });
}
const section = async (title: string, ...args: Parameters<typeof build>) =>
  sectionText((await build(...args)).sections.find((s) => s.title === title)!);

const TITLES = [
  'Resumo',
  'Contas a pagar e a receber',
  'Faturas dos cartões',
  'Lançamentos',
  'Prestações do ciclo',
  'Contas por pessoa',
  'Orçamentos',
  'Reservas',
  'Gastos por categoria',
];

describe('situação do ciclo no PDF (FE-177)', () => {
  it('atual', async () => {
    expect(await build()).toMatchObject({
      title: 'Ciclo dez-26-jan-27',
      period: '05/12/2026 a 04/01/2027',
      workspace: 'Minhas finanças',
      badge: 'current',
      status: 'CICLO ATUAL',
      explanation: 'Em andamento. Valores de 30/12/2026, 11:14; ainda podem mudar.',
      running: 'Atual, parcial em 30/12/2026',
      issued: '30/12/2026, 11:14',
    });
  });

  it('fechado: o destaque é a diferença entre receitas e despesas', async () => {
    const document = await build(SEED.cycles.closed);
    expect(document).toMatchObject({
      status: 'CICLO FECHADO',
      explanation: 'Fechado em 05/12/2026. Valores finais.',
      running: 'Fechado',
    });
    expect(document.info).toContainEqual({ label: 'Ciclo fechado em', value: '05/12/2026' });
    const text = sectionText(document.sections[0]!);
    expect(text).toContain('=> *Receitas menos despesas: ');
    expect(text).toContain('=> Saldo projetado: ');
  });

  it('planejado: fala do que há a receber e a pagar', async () => {
    const document = await build(SEED.cycles.planned);
    expect(document).toMatchObject({
      status: 'CICLO PLANEJADO',
      explanation:
        'Previsão feita em 30/12/2026. O ciclo ainda não começou a valer, e os valores podem mudar.',
      running: 'Planejado, previsão de 30/12/2026',
    });
    expect(sectionText(document.sections[0]!)).toMatch(/A receber: .*\nA pagar: .*\n=> \*Saldo/);
  });

  it('reaberto: um planejado antes do atual; sem ciclo atual, é planejado', async () => {
    const closed = db.cycles.find((c) => c.id === SEED.cycles.closed)!;
    Object.assign(closed, { status: 'planned', closed_at: null });
    expect(await build(closed.id)).toMatchObject({
      status: 'CICLO REABERTO',
      explanation: 'Foi fechado e reaberto. Valores de 30/12/2026, 11:14, até fechar de novo.',
      running: 'Reaberto, parcial em 30/12/2026',
    });
    db.cycles.find((c) => c.id === SEED.cycles.open)!.status = 'planned';
    expect((await build(closed.id)).status).toBe('CICLO PLANEJADO');
  });

  it('a situação vai no nome do arquivo, sem acento', () => {
    const name = (badge: 'closed' | 'current' | 'planned' | 'reopened', cycle = 'dez-26-jan-27') =>
      cycleFilename({ cycle, badge, today: '2026-12-30' });
    expect(name('closed')).toBe('ciclo-dez-26-jan-27-fechado-2026-12-30.pdf');
    expect(name('current')).toBe('ciclo-dez-26-jan-27-atual-2026-12-30.pdf');
    expect(name('planned')).toBe('ciclo-dez-26-jan-27-planejado-2026-12-30.pdf');
    expect(name('reopened', 'Férias de março')).toBe(
      'ciclo-ferias-de-marco-reaberto-2026-12-30.pdf',
    );
  });
});

describe('conteúdo do PDF do ciclo (FE-177)', () => {
  it('ciclo vazio: as nove seções, cada uma dizendo que não há nada', async () => {
    db.cycles.push({
      ...makeCycle({
        id: mockId('cycle', 50),
        label: 'mar-abr-27',
        reference_month: '2028-03-01',
        start_date: '2028-03-05',
        end_date: '2028-04-04',
      }),
      workspace_id: SEED_WS,
    });
    db.transactions = [];
    db.settlements = [];
    const document = await build(mockId('cycle', 50));
    expect(document.sections.map((s) => s.title)).toEqual(TITLES);
    const text = documentText(document);
    for (const empty of [
      'Nada a pagar neste ciclo.',
      'Nada a receber neste ciclo.',
      'Nenhuma fatura neste ciclo.',
      'Nenhum lançamento neste ciclo.',
      'Nenhuma prestação neste ciclo.',
      'Nenhuma conta com pessoas neste ciclo.',
      'Nenhum orçamento neste ciclo.',
      'Nenhuma reserva neste ciclo.',
      'Nenhuma despesa neste ciclo.',
    ]) {
      expect(text).toContain(empty);
    }
  });

  it('resumo: total, já foi e falta, e as duas contas à vista', async () => {
    seedFullCycle();
    expect(await section('Resumo')).toBe(
      [
        ' | Total | Já pago ou recebido | Falta',
        'Receitas | 10.739,50 | 9.730,00 | 1.009,50',
        'Despesas | 4.694,03 | 1.599,90 | 3.094,13',
        'Saldo projetado',
        'Saldo no banco: R$ 10.130,10',
        'Falta receber: +R$ 1.009,50',
        'Falta pagar: -R$ 3.094,13',
        '=> *Saldo projetado: R$ 8.045,47',
        'Receitas menos despesas',
        'Receitas: +R$ 10.739,50',
        'Despesas: -R$ 4.694,03',
        '=> Receitas menos despesas: R$ 6.045,47',
        'Fica para o próximo ciclo, pelo combinado: R$ 800,00',
        'Reservado em orçamentos, já nas despesas: R$ 647,70',
        'Itens pagos ou recebidos: 6 de 19',
      ].join('\n'),
    );
  });

  it('contas a pagar e a receber: os sete tipos, por vencimento, com situação e ajustes', async () => {
    seedFullCycle();
    const [out, incoming] = (await section('Contas a pagar e a receber')).split('### A receber');
    const dates = [...out!.matchAll(/^\[.\] [^|]+\| ([\d/]*) \|/gm)].map((m) => m[1]);
    expect(dates.slice(0, 5)).toEqual(['10/12/26', '22/12/26', '10/01/27', '12/01/27', '']);
    for (const line of [
      '[ ] Condomínio | 10/12/26 | 650,00 | 650,00 // Atrasado · Conta corrente · Casa · Recorrente',
      '[x] Internet | 22/12/26 | 0,00 | 129,90 // Pago · Conta corrente · Casa · Recorrente · Valor ajustado neste ciclo · Data ajustada',
      '[/] Inter | 10/01/27 | 324,13 | 824,13 // Pago em parte · Já pago R$ 500,00 · Fatura do cartão · Data ajustada',
      '[ ] Eu pago a Bruno |  | 70,00 | 70,00 // Em aberto',
      '[/] Viagem |  | 300,00 | 500,00 // Pago em parte · Já pago R$ 200,00 · Aporte na reserva · Planejado R$ 500,00 · Aportado R$ 200,00',
      '[ ] Mercado |  | 47,70 | 47,70 // Em aberto · O que falta gastar do orçamento · Gasto R$ 452,30 de R$ 500,00',
      '= Total |  | 3.094,13 | 4.694,03',
    ]) {
      expect(out).toContain(line);
    }
    for (const line of [
      '[ ] Tia Lúcia me paga | 28/12/26 | 90,00 | 90,00 // Atrasado',
      '[ ] Laís me paga |  | 600,00 | 1.400,00 // Em aberto · Combinado R$ 600,00 · R$ 800,00 ficam para o próximo ciclo · Inclui R$ 900,00 de ciclos anteriores',
      '[x] Reserva de emergência |  | 0,00 | 700,00 // Recebido · Retirada da reserva',
      '= Fica para o próximo ciclo |  |  | -800,00',
      '= Receitas do ciclo |  | 1.009,50 | 10.739,50',
    ]) {
      expect(incoming).toContain(line);
    }
  });

  it('faturas: paga em parte, fechada com diferença e com o resto da anterior', async () => {
    seedFullCycle();
    const text = await section('Faturas dos cartões');
    expect(text).toContain(
      '[/] Inter | 03/01/27 | 10/01/27 | 324,13 | 824,13 // Pago em parte · Pago R$ 500,00 em 29/12/2026 · Fatura fechada em 28/12/2026 · R$ 30,00 a mais que os lançamentos · Datas ajustadas neste ciclo · Lançamentos: ',
    );
    expect(text).toContain('Inclui R$ 150,00 que ficaram da fatura anterior');
    // No ciclo de onde veio, o resto não conta como pago.
    expect(await section('Faturas dos cartões', SEED.cycles.closed)).toContain(
      'Pago R$ 2.621,75 em 12/12/2026 · R$ 150,00 passaram para a próxima fatura',
    );
    expect(await section('Resumo', SEED.cycles.closed)).toContain(
      'Passou para a próxima fatura: R$ 150,00',
    );
  });

  it('lançamentos: por conta, do mais antigo ao mais novo, com tudo o que se sabe de cada um', async () => {
    seedFullCycle();
    const text = await section('Lançamentos');
    expect([...text.matchAll(/^### (.+)$/gm)].map((m) => m[1])).toEqual([
      'Inter (cartão)',
      'Nubank (cartão)',
      'Conta corrente',
      'Carteira antiga',
      'Sem conta',
      'Total dos lançamentos do ciclo',
    ]);
    for (const line of [
      '[ ] 05/12/26 | Notebook, 6 de 12 | Comer fora | 280,63 | 280,63',
      '[ ] 13/12/26 | Uber mãe | Transporte, Uber | 0,00 | 23,50 // Mãe: R$ 23,50',
      '[ ] 15/12/26 | Estorno da passagem | Comer fora | -50,00 | -50,00 // Estorno',
      '[ ] 19/12/26 | Cashback | Sem categoria | +15,00 | +15,00',
      '[ ] 24/12/26 | Ceia | Comer fora | 100,00 | 300,00 // Mãe: R$ 100,00 · Parceira: R$ 100,00 · Peru, farofa e sobremesa',
      '= Despesas |  |  | 474,63 | 794,13\n= Receitas |  |  | +15,00 | +15,00',
      'Despesas no cartão: R$ 794,13\nDiferença para o valor cobrado: +R$ 30,00\n=> Valor da fatura (Pago em parte): R$ 824,13',
      'Ficou da fatura anterior: +R$ 150,00\n=> Valor da fatura (Em aberto): R$ 602,30',
      '[x] 05/12/26 | Internet | Casa | 129,90 | 129,90 // Recorrente · Valor ajustado neste ciclo · Vencimento em 22/12/2026, data ajustada · Pago em 22/12/2026',
      '[x] 05/12/26 | Salário | Salário | +9.000,00 | +9.000,00 // Recebido em 05/12/2026',
      '[ ] 19/12/26 | Bolo por encomenda | Sem categoria | +90,00 | +90,00 // De Tia Lúcia · Vencimento em 28/12/2026 · Em aberto',
      '[x] 18/12/26 | Presente da vizinha | Presentes | 70,00 | 70,00 // Pago em 18/12/2026',
      '[x] 16/12/26 | Farmácia | Comer fora | 40,00 | 80,00 // Pago por Bruno · Bruno: R$ 40,00 · Pago',
      'Despesas | 11 | 1.816,83 | 2.676,33\nReceitas | 3 | +9.105,00 | +9.105,00',
    ]) {
      expect(text).toContain(line);
    }
    const inter = text.slice(0, text.indexOf('### Nubank'));
    const dates = [...inter.matchAll(/^\[.\] (\d\d)\/12\/26/gm)].map((m) => m[1]);
    expect(dates).toEqual([...dates].sort());
  });

  it('prestações: a parcela do mês, o que falta e quem paga', async () => {
    seedFullCycle();
    const text = await section('Prestações do ciclo');
    expect(text).toContain(
      'Notebook | 6 de 12 | 280,63 | 280,63 // Inter · Compras · Parcelas depois desta: 6 · Última em jun/27 · Saldo devedor R$ 1.683,78 · Compra de R$ 3.367,51 · Comprado em 02/07/2026',
    );
    expect(text).toContain('Sofá | 10 de 10 | 450,00 | 450,00 // Nubank · Casa · Esta é a última');
    expect(text).toContain(
      'Empréstimo à Tia Lúcia | 3 de 10 | 100,00 | 100,00 // De Tia Lúcia · Todo dia 28',
    );
    expect(text).toContain('= Saldo devedor depois deste ciclo |  | 1.683,78 | 1.683,78');
  });

  it('pessoas: os dois lados, acertos, transferências, combinado e o saldo de antes', async () => {
    seedFullCycle();
    const text = await section('Contas por pessoa');
    expect(text).toContain(
      [
        '### Bruno',
        'Eu pago a Bruno',
        'Item | Valor',
        'Farmácia | 40,00 // Minha parte, de R$ 80,00, 16/12',
        'Acertos',
        'Data | Quem pagou | Valor',
        '09/12/26 | Bruno me pagou | 30,00 // Conta corrente · Pix',
        'A conta do ciclo',
        'Eu pago a Bruno: +R$ 40,00',
        'Bruno já pagou: +R$ 30,00',
        '=> Eu devo a Bruno: R$ 70,00',
      ].join('\n'),
    );
    expect(text).toContain(
      [
        'Veio de nov-dez-26 | 900,00 // Laís me deve',
        'A conta do ciclo',
        'Laís me paga: +R$ 500,00',
        'Saldo de meses anteriores, de nov-dez-26: +R$ 900,00',
        'Fica para jan-fev-27: -R$ 800,00',
        'Combinado: R$ 600,00 de R$ 1.400,00',
        '=> Laís me deve: R$ 600,00',
      ].join('\n'),
    );
    expect(text).toContain('Saldo de ciclos anteriores: Mãe me deve R$ 426,50');
  });

  it('o orçamento geral vem antes das categorias e diz o que entra nele (FE-180)', async () => {
    seedFullCycle();
    seedGeneralBudget(db);
    const lines = (await section('Orçamentos')).split('\n');
    expect(lines[2]).toBe(
      'Gastos gerais | 800,00 | 276,40 | 523,60 | 34,6% // ' +
        'Gastos do ciclo sem orçamento próprio, fora recorrentes e parcelas · Reservado R$ 523,60',
    );
    expect(lines[3]).toMatch(/^Mercado/);
  });

  it('orçamentos: na ordem das categorias, com a subcategoria abaixo da principal', async () => {
    seedFullCycle();
    expect(await section('Orçamentos')).toBe(
      [
        'O gasto é só a minha parte.',
        'Categoria | Limite | Gasto | Resta | Usado',
        'Mercado | 500,00 | 452,30 | 47,70 | 90,5% // Perto do limite · Reservado R$ 47,70',
        'Casa | 600,00 | 779,90 | -179,90 | 130% // Passou do limite',
        'Transporte | 600,00 | 0,00 | 600,00 | 0% // Reservado R$ 450,00',
        '> Uber | 150,00 | 0,00 | 150,00 | 0% // Reservado R$ 150,00',
        'Comer fora | 300,00 | 514,63 | -214,63 | 171,5% // Passou do limite · Limite só deste ciclo',
        '= Total | 2.000,00 | 1.746,83 | 253,17 | ',
        '= Reservado nas despesas do ciclo |  |  | 647,70 | ',
      ].join('\n'),
    );
  });

  it('reservas: do saldo no começo ao do fim, com cada movimento', async () => {
    seedFullCycle();
    const text = await section('Reservas');
    expect(text).toContain(
      [
        '08/12/26 | Aporte | +700,00',
        '12/12/26 | Retirada | -700,00 // Conserto do carro',
        '28/12/26 | Ajuste do saldo | +7,32 // Rendimento',
        'Saldo no começo do ciclo: R$ 1.000,00',
        'Aportes: +R$ 700,00',
        'Retiradas: -R$ 700,00',
        'Ajustes do saldo: +R$ 7,32',
        '=> Saldo até agora: R$ 1.007,32',
      ].join('\n'),
    );
    expect(text).toContain(
      'Falta aportar: R$ 300,00\nPrevisto no fim do ciclo: R$ 1.500,00\nAlvo atual: R$ 6.000,00, até 01/07/2027',
    );
    const closed = await section('Reservas', SEED.cycles.closed);
    expect(closed).toContain('=> Saldo no fim do ciclo: R$ 1.000,00');
    expect(closed).not.toContain('Previsto no fim');
  });

  it('categorias: subcategorias sob a principal e a conta até as despesas do resumo', async () => {
    seedFullCycle();
    // Um gasto direto na principal, ao lado do da subcategoria.
    const uber = db.transactions.find((x) => x.description === 'Uber mãe')!;
    db.transactions.push({
      ...uber,
      id: mockId('transaction', 700),
      category_id: mockId('category', 3),
      description: 'Pedágio',
      amount_cents: 1000,
      my_amount_cents: 1000,
      shares: [],
    });
    const text = await section('Gastos por categoria');
    expect(text).toContain(
      'Transporte | 10,00 | 33,50 | 1,3%\n> Uber | 0,00 | 23,50 | 0,9%\n> Sem subcategoria | 10,00 | 10,00 | 0,4%',
    );
    expect(text).toMatch(/Contas com pessoas: -R\$ [\d.,]+\nResto de fatura do ciclo anterior: \+/);
    expect(text).toMatch(/=> Despesas no resumo do mês: R\$ [\d.,]+$/);
  });

  it('emoji some dos textos, e um nome só de emoji não fica vazio', async () => {
    db.transactions.find((x) => x.description === 'Condomínio')!.description = '🏠🏠';
    db.workspaces[0]!.name = 'Casa 🏡';
    const document = await build();
    expect(document.workspace).toBe('Casa');
    expect(documentText(document)).toContain('Sem nome | Casa | 650,00');
    expect(documentText(document)).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});

describe('espaço compartilhado no PDF do ciclo (FE-177)', () => {
  it('visto por outro membro, "eu" é sempre o nome do dono dos números', async () => {
    seedFullCycle();
    const document = await build(SEED.cycles.open, { viewerName: 'Bia' });
    expect(document.info).toContainEqual({ label: 'De quem são os números', value: 'Ana' });
    const text = documentText(document);
    expect(text).toContain('Ana paga a Bruno');
    expect(text).toContain('Mãe paga a Ana');
    expect(text).toContain('Mãe deve a Ana');
    expect(text).toContain('Bruno pagou a Ana');
    expect(text).toContain('Parte de Ana');
    expect(text).toContain('O gasto é só a parte de Ana.');
    expect(text).not.toMatch(/\b(eu|me|minha|meu|você|te)\b/i);
  });

  it('quem só pode ver também monta o documento', async () => {
    db.cycles.push({
      ...makeCycle({ id: mockId('cycle', 51), status: 'open' }),
      workspace_id: SHARED_WS,
    });
    expect((await build(mockId('cycle', 51), { ws: SHARED_WS })).workspace).toBe(
      'Finanças da família',
    );
  });
});
