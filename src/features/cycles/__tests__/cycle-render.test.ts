import type { jsPDF as JsPDF } from 'jspdf';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Block, CycleDocument, Group, Row } from '../cycle-pdf/document';
import { drawCycle } from '../cycle-pdf/render';

interface Drawn {
  page: number;
  text: string;
  /** Caixa do texto: a linha de base é `bottom`. */
  left: number;
  right: number;
  top: number;
  bottom: number;
}
interface Line {
  page: number;
  x: number[];
  y: number[];
}
const paper = vi.hoisted(() => ({ texts: [] as unknown[], lines: [] as unknown[], pages: 0 }));

// O texto de um PDF com fonte embutida vira números de letras: anota o que foi desenhado e onde.
vi.mock('jspdf', async (original) => {
  const { jsPDF } = await original<typeof import('jspdf')>();
  function Recorder(...args: ConstructorParameters<typeof JsPDF>) {
    const pdf = new jsPDF(...args);
    const page = () => pdf.getCurrentPageInfo().pageNumber;
    const text = pdf.text.bind(pdf);
    pdf.text = ((value: string, x: number, y: number, options?: { align?: string }) => {
      const width = pdf.getTextWidth(value);
      const left = options?.align === 'right' ? x - width : x;
      const size = pdf.getFontSize();
      paper.texts.push({
        page: page(),
        text: value.replace(/\u00a0/g, ' '),
        left,
        right: left + width,
        top: y - size * 0.72,
        bottom: y,
      });
      return text(value, x, y, options as never);
    }) as never;
    const line = pdf.line.bind(pdf);
    pdf.line = (x1: number, y1: number, x2: number, y2: number) => {
      paper.lines.push({ page: page(), x: [x1, x2], y: [y1, y2] });
      return line(x1, y1, x2, y2);
    };
    const rect = pdf.rect.bind(pdf);
    pdf.rect = (x: number, y: number, w: number, h: number) => {
      paper.lines.push({ page: page(), x: [x, x + w], y: [y, y + h] });
      return rect(x, y, w, h);
    };
    const output = pdf.output.bind(pdf);
    pdf.output = ((type: 'blob') => {
      paper.pages = pdf.getNumberOfPages();
      return output(type);
    }) as never;
    return pdf;
  }
  return { jsPDF: Recorder };
});

beforeEach(() => {
  paper.texts = [];
  paper.lines = [];
  paper.pages = 0;
});

const MM = 72 / 25.4;
const A4 = [210 * MM, 297 * MM] as const;

const row = (n: number, extra: Partial<Row> = {}): Row => ({
  mark: 'paid',
  cells: [`${n}/12/26`, `Compra ${n}`, 'Mercado', '1,00', '2,00'],
  ...extra,
});
const table = (rows: Row[]): Block => ({
  kind: 'table',
  columns: [
    { label: 'Data', type: 'date' },
    { label: 'Descrição', type: 'text' },
    { label: 'Categoria', type: 'text' },
    { label: 'Minha parte', type: 'money' },
    { label: 'Valor', type: 'money' },
  ],
  rows,
  totals: [['Despesas', '', '', '1.000.000,00', '2.000.000,00']],
});
const many = (count: number, extra?: Partial<Row>) =>
  table(Array.from({ length: count }, (_, n) => row(n, extra)));

const sheet = (blocks: Block[], overrides: Partial<CycleDocument> = {}): CycleDocument => ({
  title: 'Ciclo dez-26-jan-27',
  cycle: 'dez-26-jan-27',
  period: '05/12/2026 a 04/01/2027',
  workspace: 'Casa',
  badge: 'current',
  status: 'CICLO ATUAL',
  explanation: 'Em andamento.',
  running: 'Atual, parcial em 30/12/2026',
  issued: '30/12/2026, 11:14',
  info: [],
  sections: [{ title: 'Lançamentos', groups: [{ title: 'Inter', blocks }] satisfies Group[] }],
  ...overrides,
});

/** Desenha e confere o que vale para qualquer folha: margens, nada por cima de nada, páginas cheias. */
function draw(document: CycleDocument) {
  const blob = drawCycle(document);
  const texts = paper.texts as Drawn[];
  const lines = paper.lines as Line[];
  const on = (page: number) => texts.filter((x) => x.page === page);
  for (const x of texts) {
    expect(x.left, x.text).toBeGreaterThanOrEqual(20 * MM - 0.1);
    expect(x.right, x.text).toBeLessThanOrEqual(A4[0] - 20 * MM + 0.2);
    expect(x.top, x.text).toBeGreaterThanOrEqual(15 * MM - 0.1);
    expect(x.bottom, x.text).toBeLessThanOrEqual(A4[1] - 15 * MM + 0.1);
  }
  for (const { x, y } of lines) {
    expect(Math.min(...x)).toBeGreaterThanOrEqual(20 * MM - 0.1);
    expect(Math.max(...x)).toBeLessThanOrEqual(A4[0] - 20 * MM + 0.1);
    expect(Math.min(...y)).toBeGreaterThanOrEqual(15 * MM - 0.1);
    expect(Math.max(...y)).toBeLessThanOrEqual(A4[1] - 15 * MM + 0.1);
  }
  for (let page = 1; page <= paper.pages; page += 1) {
    const all = on(page).sort((a, b) => a.top - b.top);
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        if (b.top >= a.bottom) break;
        const overlap = a.left < b.right - 0.1 && b.left < a.right - 0.1;
        expect(overlap, `"${a.text}" sobre "${b.text}"`).toBe(false);
      }
    });
    // Rodapé e alto da página à parte, sempre há conteúdo.
    expect(all.length).toBeGreaterThan(4);
  }
  return {
    blob,
    pages: paper.pages,
    page: (n: number) => on(n).map((x) => x.text),
    pageOf: (text: string) => texts.find((x) => x.text === text)?.page,
  };
}

const read = (blob: Blob) =>
  new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(blob, 'latin1');
  });

describe('folha do ciclo em PDF (FE-178)', () => {
  it('é A4 em retrato, com a fonte embutida e as propriedades', async () => {
    const pdf = await read(draw(sheet([many(1)])).blob);
    expect(pdf).toMatch(/\/MediaBox \[0 0 595\.\d+ 841\.\d+\]/);
    expect(pdf).toContain('/FontFile2');
    expect(pdf).toContain('/Lang (pt-BR)');
    expect(pdf).toContain('/Title (Ciclo dez-26-jan-27)');
    expect(pdf).toContain('/Author (Tudo Acertado)');
  });

  it('um item cabe numa página, com o quadro da situação no topo', () => {
    const { pages, page } = draw(sheet([many(1)]));
    expect(pages).toBe(1);
    expect(page(1)).toEqual(
      expect.arrayContaining(['CICLO ATUAL', 'Em andamento.', '1. Lançamentos', 'Página 1 de 1']),
    );
  });

  it.each([40, 600])(
    '%i itens: situação, período e página em todas; cabeçalho repetido',
    (count) => {
      const { pages, page, pageOf } = draw(sheet([many(count, { notes: ['Bia: R$ 1,00'] })]));
      expect(pages).toBeGreaterThan(1);
      for (let n = 2; n <= pages; n += 1) {
        expect(page(n)).toEqual(
          expect.arrayContaining([
            'dez-26-jan-27',
            '05/12/2026 a 04/01/2027',
            'Atual, parcial em 30/12/2026',
            `Página ${n} de ${pages}`,
            '1. Lançamentos: Inter (continuação)',
            'Descrição',
          ]),
        );
      }
      // Todos os itens saem, uma vez, e o total fica com o último.
      const items = (paper.texts as Drawn[]).filter((x) => x.text.startsWith('Compra '));
      expect(new Set(items.map((x) => x.text)).size).toBe(count);
      expect(items).toHaveLength(count);
      expect(pageOf('Despesas')).toBe(pageOf(`Compra ${count - 1}`));
    },
  );

  it('título nunca fica sozinho no pé, nem com um item só', () => {
    for (let before = 1; before < 32; before += 1) {
      paper.texts = [];
      paper.lines = [];
      const { pageOf } = draw(
        sheet([], {
          sections: [
            { title: 'Contas', groups: [{ title: null, blocks: [many(before)] }] },
            {
              title: 'Pessoas',
              groups: [
                {
                  title: 'Mãe',
                  blocks: [table([row(90), row(91), row(92)])],
                },
              ],
            },
          ],
        }),
      );
      expect(pageOf('2. Pessoas')).toBe(pageOf('Compra 91'));
    }
  });

  it('textos compridos quebram, milhões cabem na coluna e uma observação enorme se divide', () => {
    const { pages } = draw(
      sheet([
        table([
          row(1, {
            cells: [
              '01/12/26',
              'Um nome bem comprido para uma compra '.repeat(5).trim(),
              'Transporte, Manutenção do carro da família inteira',
              '-12.345.678,90',
              '+99.999.999,99',
            ],
          }),
          row(2, { cells: ['02/12/26', 'x'.repeat(300), 'Casa', '1,00', '1,00'] }),
          row(3, { notes: ['Linha de observação da compra. '.repeat(600)] }),
        ]),
      ]),
    );
    expect(pages).toBeGreaterThan(2);
  });

  it('nome de espaço, de ciclo e situação muito compridos não saem da folha', () => {
    const long = 'Nome muito comprido de verdade '.repeat(6).trim();
    draw(
      sheet([many(40)], { workspace: long, cycle: long, info: [{ label: 'Nota', value: long }] }),
    );
  });

  it('todos os blocos: conta com risco duplo, pares, subcategoria e texto', () => {
    const { page } = draw(
      sheet([
        { kind: 'text', text: 'Nenhuma fatura neste ciclo.' },
        { kind: 'pairs', title: 'Outros números', rows: [{ label: 'Itens', value: '6 de 19' }] },
        {
          kind: 'table',
          columns: [
            { label: 'Categoria', type: 'text' },
            { label: 'Do total', type: 'short' },
          ],
          rows: [{ cells: ['Transporte', '10%'] }, { child: true, cells: ['Uber', '4%'] }],
          totals: [],
        },
        {
          kind: 'reckoning',
          title: 'Saldo projetado',
          rows: [{ label: 'Falta pagar', note: 'ainda pode mudar', amount: '-R$ 10,00' }],
          result: { label: 'Saldo', note: 'Em aberto', amount: 'R$ 5,00' },
          highlight: true,
        },
      ]),
    );
    expect(page(1)).toEqual(
      expect.arrayContaining(['Outros números', 'Uber', 'Saldo projetado', 'ainda pode mudar']),
    );
    const at = (text: string) => (paper.texts as Drawn[]).find((x) => x.text === text)!.left;
    expect(at('Uber')).toBeGreaterThan(at('Transporte'));
  });

  it('o contorno distingue fechado, planejado e em andamento sem cor', async () => {
    const outline = async (badge: CycleDocument['badge']) => {
      const lines = paper.lines as Line[];
      lines.length = 0;
      drawCycle(sheet([many(1)], { badge }));
      const { x } = lines[0]!;
      // O recuo do quadro é metade da espessura da linha.
      return Promise.resolve(Math.round((x[0]! - 20 * MM) * 20) / 10);
    };
    expect(await outline('closed')).toBe(2.6);
    expect(await outline('current')).toBe(0.9);
    expect(await outline('reopened')).toBe(0.9);
    expect(await outline('planned')).toBe(1.3);
  });
});
