import logo from '@/assets/simbolo-pdf-verde.png?inline';
import { t } from '@/i18n/pt-BR';
import { lineHeight, PdfPage, type TextStyle } from '@/lib/pdf/page';
import { columnWidths } from '@/lib/pdf/table';
import type { Block, CycleDocument, Mark, Pair, Reckoning, Row, Table } from './document';

/**
 * Desenho do ciclo em PDF (FE-178), para imprimir e guardar numa pasta: A4 em retrato, com 20 mm dos dois
 * lados, onde passam os furos, e nada cheio de tinta. Tudo se lê em preto e branco: o verde só repete o que
 * o tamanho e o peso já dizem.
 *
 * O contorno da situação é a marca da folha: linha grossa no fechado, simples no atual e no reaberto,
 * tracejada no planejado. Ele emoldura o quadro do topo e, pequeno, volta no alto de todas as páginas.
 */
const MM = 72 / 25.4;
const SIDE = 20 * MM;
const EDGE = 15 * MM;
/** O cabeçalho e o rodapé corridos, dentro da área que toda impressora alcança. */
const RUNNING = 30;
const FOOTER = 22;

const INK = '#000000';
const GREEN = '#075e45';
const SOFT = '#3f3f3f';
const HAIR = '#8c8c8c';

const CYCLE: TextStyle = { size: 25, bold: true, color: INK };
const STATUS: TextStyle = { size: 17, bold: true, color: INK };
const SECTION: TextStyle = { size: 14, bold: true, color: GREEN };
const GROUP: TextStyle = { size: 11, bold: true, color: INK };
const BLOCK: TextStyle = { size: 9, bold: true, color: INK };
const BODY: TextStyle = { size: 9, color: INK };
const STRONG: TextStyle = { ...BODY, bold: true };
const NOTE: TextStyle = { size: 8, color: SOFT };
const HEAD: TextStyle = { size: 8, bold: true, color: SOFT };
const RESULT: TextStyle = { size: 13, bold: true, color: INK };

const GAP = 10;
/** Colunas de valor não ficam coladas uma na outra quando os valores são pequenos. */
const MONEY_MIN = 46;
const MARK = 7;
const MARK_COLUMN = MARK + 6;
const CHILD = 12;
/** Uma conta não atravessa a folha: o nome e o valor ficam perto, e o valor alinhado com as tabelas. */
const RECKONING = 300;
/** Linhas de observação por pedaço. Só uma observação maior que isso se divide entre páginas. */
const NOTE_LINES = 40;

/** Um pedaço que nunca é cortado ao meio. */
interface Piece {
  height: number;
  draw: () => void;
}

interface Flow {
  /** Desenhado de novo quando o bloco continua noutra página: o cabeçalho da tabela. */
  repeat?: Piece;
  pieces: Piece[];
}

const OUTLINE = {
  closed: { weight: 2.6, dash: [] },
  current: { weight: 0.9, dash: [] },
  reopened: { weight: 0.9, dash: [] },
  planned: { weight: 1.3, dash: [5, 3.5] },
} as const;

class CycleRenderer extends PdfPage {
  /** Títulos à espera do primeiro pedaço, para nunca ficarem sozinhos no pé da página. */
  private headings: Piece[] = [];
  /** Se algum título à espera diz em que seção e grupo a folha está. */
  private placed = true;
  /** O que se lê no alto quando uma seção continua. */
  private continued = '';

  constructor(private readonly content: CycleDocument) {
    super({
      format: 'a4',
      side: SIDE,
      top: EDGE + RUNNING,
      foot: EDGE + FOOTER,
      title: content.title,
    });
  }

  render(): Blob {
    this.masthead();
    this.content.sections.forEach((section, index) => {
      const title = t('cycles.pdf.section', { number: index + 1, title: section.title });
      this.heading(title, SECTION, 22, 7);
      this.placed = false;
      for (const group of section.groups) {
        this.continued = group.title
          ? t('cycles.pdf.continuedGroup', { title, group: group.title })
          : t('cycles.pdf.continued', { title });
        if (group.title) {
          this.heading(group.title, GROUP, 9, 4);
          this.placed = false;
        }
        group.blocks.forEach((block) => this.block(block));
      }
    });
    this.running();
    return this.pdf.output('blob');
  }

  /** O contorno da situação, no quadro do topo e no alto das páginas. */
  private outline(x: number, y: number, width: number, height: number, scale = 1) {
    const { weight, dash } = OUTLINE[this.content.badge];
    this.pdf.setDrawColor(INK);
    this.pdf.setLineWidth(weight * scale);
    this.pdf.setLineDashPattern(
      dash.map((n) => n * scale),
      0,
    );
    // Por dentro da medida, para a linha grossa não passar da margem.
    const inset = (weight * scale) / 2;
    this.pdf.rect(x + inset, y + inset, width - 2 * inset, height - 2 * inset);
    this.pdf.setLineDashPattern([], 0);
  }

  /** O alto da primeira página: que ciclo é, de quem e em que situação. */
  private masthead() {
    const { cycle, period, workspace, status, explanation, info } = this.content;
    const width = this.right - this.left;
    this.y = EDGE;
    this.pdf.addImage(logo, 'PNG', this.left, this.y, 20, 20);
    const name: TextStyle = { size: 10, bold: true, color: GREEN };
    this.write(t('app.name'), name, this.left + 26, this.y + 3);
    const space = this.wrap(workspace, { ...BODY, size: 10 }, width / 2)[0] ?? '';
    this.write(space, { ...BODY, size: 10 }, this.right, this.y + 3, 'right');
    this.y += 38;
    this.y += this.write(this.wrap(cycle, CYCLE, width), CYCLE, this.left, this.y);
    this.y += this.write(period, { ...BODY, size: 11 }, this.left, this.y) + 14;

    const text: TextStyle = { ...BODY, size: 10 };
    const lines = this.wrap(explanation, text, width - 32);
    const height = 12 + lineHeight(STATUS) + 2 + lines.length * lineHeight(text) + 14;
    this.outline(this.left, this.y, width, height);
    this.write(status, STATUS, this.left + 16, this.y + 12);
    this.write(lines, text, this.left + 16, this.y + 14 + lineHeight(STATUS));
    this.y += height + 12;
    if (info.length > 0) this.flow({ pieces: this.pairs(info) });
  }

  private heading(text: string, style: TextStyle, before: number, after: number) {
    const lines = this.wrap(text, style, this.right - this.left);
    this.headings.push({
      height: before + lines.length * lineHeight(style) + after,
      draw: () => {
        // No alto da página, o espaço de cima não separa de nada.
        if (this.y !== this.top) this.y += before;
        this.y += this.write(lines, style, this.left, this.y) + after;
      },
    });
  }

  /**
   * Põe os pedaços na folha, passando de página quando o próximo não cabe. Os títulos à espera e o
   * cabeçalho vão com os dois primeiros, para uma seção não começar com um item só no pé da página.
   */
  private flow({ repeat, pieces }: Flow) {
    pieces.forEach((piece, index) => {
      const opening = index === 0;
      const heads = opening ? [...this.headings, ...(repeat ? [repeat] : [])] : [];
      const next = opening && pieces.length > 1 ? pieces[1]!.height : 0;
      const needed = heads.reduce((sum, h) => sum + h.height, 0) + piece.height;
      const room = this.bottom - this.y;
      // Dois itens juntos, desde que caibam numa página: uma observação enorme não espera por isso.
      const wanted = needed + next <= this.bottom - this.top ? needed + next : needed;
      if (room < wanted && this.y !== this.top) {
        this.newPage();
        if (this.placed) {
          this.y += this.write(this.continued, NOTE, this.left, this.y) + 6;
          if (!opening) repeat?.draw();
        }
      }
      heads.forEach((head) => head.draw());
      if (opening) this.headings = [];
      this.placed = true;
      piece.draw();
    });
  }

  private block(block: Block) {
    if (block.kind !== 'reckoning' && 'title' in block && block.title) {
      this.heading(block.title, BLOCK, 8, 3);
    }
    switch (block.kind) {
      case 'text': {
        const lines = this.wrap(block.text, NOTE, this.right - this.left);
        const height = lines.length * lineHeight(NOTE) + 6;
        const draw = () => {
          this.write(lines, NOTE, this.left, this.y);
          this.y += height;
        };
        return this.flow({ pieces: [{ height, draw }] });
      }
      case 'pairs':
        return this.flow({ pieces: this.pairs(block.rows) });
      case 'table':
        return this.table(block);
      case 'reckoning':
        return this.reckoning(block);
    }
  }

  /** Nome e valor lado a lado, com os valores começando na mesma linha vertical. */
  private pairs(rows: Pair[]): Piece[] {
    const label = Math.max(...rows.map((r) => this.widthOf(r.label, NOTE))) + 14;
    return rows.map((row, index) => {
      const lines = this.wrap(row.value, BODY, this.right - this.left - label);
      const height = lines.length * lineHeight(BODY) + 2 + (index === rows.length - 1 ? 6 : 0);
      return {
        height,
        draw: () => {
          this.write(row.label, NOTE, this.left, this.y + 1);
          this.write(lines, BODY, this.left + label, this.y);
          this.y += height;
        },
      };
    });
  }

  /** A situação do item em forma, além da palavra: caixa marcada, pela metade ou vazia. */
  private mark(mark: Mark, x: number, y: number) {
    this.pdf.setDrawColor(INK);
    this.pdf.setLineWidth(0.8);
    this.pdf.rect(x, y, MARK, MARK);
    if (mark === 'partial') {
      this.pdf.setFillColor(INK);
      this.pdf.triangle(x, y, x, y + MARK, x + MARK, y + MARK, 'F');
    }
    if (mark === 'paid') {
      this.pdf.setLineWidth(1.3);
      this.pdf.line(x + 1.6, y + 3.7, x + 3, y + 5.2);
      this.pdf.line(x + 3, y + 5.2, x + 5.6, y + 1.8);
    }
  }

  private table({ columns, rows, totals }: Table) {
    const marked = rows.some((row) => row.mark);
    const start = this.left + (marked ? MARK_COLUMN : 0);
    const texts = columns.map((c) => c.type === 'text');
    const alignRight = columns.map((c) => c.type === 'money' || c.type === 'short');
    const widths = columnWidths(
      columns.map((c, i) => ({
        flexible: texts[i]!,
        // O maior texto de cada coluna, no peso em que é escrito.
        content: Math.max(
          c.type === 'money' ? MONEY_MIN : 0,
          ...rows.map((r) => this.widthOf(r.cells[i]!, BODY)),
          ...totals.map((cells) => this.widthOf(cells[i]!, STRONG)),
        ),
        label: this.widthOf(c.label, HEAD),
      })),
      this.right - start,
      GAP,
    );
    const lefts = widths.map((_, i) => start + widths.slice(0, i).reduce((s, w) => s + w + GAP, 0));

    const cells = (values: string[], style: TextStyle, y: number, indent = 0) =>
      values.forEach((value, i) => {
        if (value === '') return;
        const inset = i === 0 ? indent : 0;
        const lines = this.wrap(value, style, widths[i]! - inset + 0.1);
        const [x, align] = alignRight[i]!
          ? ([lefts[i]! + widths[i]!, 'right'] as const)
          : ([lefts[i]! + inset, 'left'] as const);
        this.write(lines, style, x, y, align);
      });
    const linesOf = (values: string[], style: TextStyle, indent = 0) =>
      Math.max(
        ...values.map((value, i) =>
          value === ''
            ? 1
            : this.wrap(value, style, widths[i]! - (i === 0 ? indent : 0) + 0.1).length,
        ),
      );

    const labels = columns.map((c) => c.label);
    const headHeight = linesOf(labels, HEAD) * lineHeight(HEAD) + 4;
    const repeat: Piece = {
      height: headHeight,
      draw: () => {
        cells(labels, HEAD, this.y);
        this.y += headHeight;
        this.rule(this.y, INK, 1);
      },
    };

    const pieces = rows.flatMap((row, index) =>
      this.rowPieces(row, start, index === 0, cells, linesOf),
    );
    if (totals.length > 0) {
      const heights = totals.map((values) => {
        // O nome do total usa as colunas vazias à direita dele.
        const span = values.findIndex((v, i) => i > 0 && v !== '');
        const width = (span === -1 ? this.right : lefts[span]! - GAP) - start;
        const label = this.wrap(values[0]!, STRONG, width);
        return { values, label, height: label.length * lineHeight(STRONG) + 4 };
      });
      const height = 4 + heights.reduce((sum, r) => sum + r.height, 0);
      const last = pieces.pop();
      // O total nunca se separa do último item.
      pieces.push({
        height: (last?.height ?? 0) + height,
        draw: () => {
          last?.draw();
          this.rule(this.y, INK, 1);
          this.y += 4;
          for (const { values, label, height: used } of heights) {
            this.write(label, STRONG, start, this.y);
            cells(['', ...values.slice(1)], STRONG, this.y);
            this.y += used;
          }
        },
      });
    }
    this.flow({ repeat, pieces });
    this.y += 8;
  }

  /** Um item: a linha dos valores e, embaixo, o que mais se sabe dele. */
  private rowPieces(
    row: Row,
    start: number,
    first: boolean,
    cells: (values: string[], style: TextStyle, y: number, indent?: number) => void,
    linesOf: (values: string[], style: TextStyle, indent?: number) => number,
  ): Piece[] {
    const indent = row.child ? CHILD : 0;
    const width = this.right - start - indent;
    const notes = row.notes?.length ? this.wrap(this.joined(row.notes), NOTE, width) : [];
    const main = linesOf(row.cells, BODY, indent) * lineHeight(BODY);
    const write = (lines: string[]) => {
      this.y += this.write(lines, NOTE, start + indent, this.y);
    };
    const opening = notes.slice(0, NOTE_LINES);
    const pieces: Piece[] = [
      {
        height: 3.5 + main + opening.length * lineHeight(NOTE) + 3.5,
        draw: () => {
          if (!first) this.rule(this.y, HAIR, 0.5, this.left + indent);
          this.y += 3.5;
          if (row.mark) this.mark(row.mark, this.left, this.y + 2.6);
          cells(row.cells, BODY, this.y, indent);
          this.y += main;
          if (opening.length > 0) write(opening);
          this.y += 3.5;
        },
      },
    ];
    for (let from = NOTE_LINES; from < notes.length; from += NOTE_LINES) {
      const lines = notes.slice(from, from + NOTE_LINES);
      pieces.push({ height: lines.length * lineHeight(NOTE), draw: () => write(lines) });
    }
    return pieces;
  }

  /** "Pago. Conta corrente. Vencimento em 05/01/2027." sem ponto repetido depois de uma observação. */
  private joined(notes: string[]): string {
    return notes.map((note) => (/[.!?…]$/.test(note) ? note : `${note}.`)).join(' ');
  }

  /** Uma conta à vista, inteira numa página, com o nome ao lado e o risco duplo de quem fecha a soma. */
  private reckoning({ title, rows, result, highlight }: Reckoning) {
    const left = this.right - RECKONING;
    const total = highlight ? RESULT : STRONG;
    const line = (row: Reckoning['result'], style: TextStyle) => {
      const width = RECKONING - this.widthOf(row.amount, style) - GAP;
      const label = this.wrap(row.label, style, width);
      const note = row.note ? this.wrap(row.note, NOTE, width) : [];
      return {
        height: label.length * lineHeight(style) + note.length * lineHeight(NOTE) + 3,
        draw: () => {
          this.write(row.amount, style, this.right, this.y, 'right');
          const used = this.write(label, style, left, this.y);
          if (note.length > 0) this.write(note, NOTE, left, this.y + used);
        },
      };
    };
    const lines = rows.map((row) => line(row, BODY));
    const closing = line(result, total);
    const name = title ? this.wrap(title, BLOCK, left - this.left - 2 * GAP) : [];
    const height = 6 + lines.reduce((sum, l) => sum + l.height, 0) + 5 + closing.height + 14;
    const draw = () => {
      this.y += 6;
      if (name.length > 0) this.write(name, BLOCK, this.left, this.y);
      for (const l of lines) {
        l.draw();
        this.y += l.height;
      }
      this.rule(this.y, INK, 0.8, left);
      this.y += 5;
      closing.draw();
      this.y += closing.height + 1;
      this.rule(this.y, INK, 0.6, left);
      this.rule(this.y + 2, INK, 0.6, left);
      this.y += 13;
    };
    this.flow({ pieces: [{ height, draw }] });
  }

  /** Uma folha solta continua dizendo que ciclo é, em que situação e que parte falta. */
  private running() {
    const { cycle, period, running, workspace, issued } = this.content;
    this.eachPage((page, pages) => {
      if (page > 1) {
        const chip = this.widthOf(running, STRONG) + 14;
        const height = lineHeight(STRONG) + 6;
        this.outline(this.right - chip, EDGE, chip, height, 0.62);
        this.write(running, STRONG, this.right - 7, EDGE + 3, 'right');
        const dates = this.widthOf(period, BODY);
        const width = this.right - this.left - chip - GAP * 2 - dates;
        const name = this.wrap(cycle, STRONG, width)[0] ?? '';
        this.write(name, STRONG, this.left, EDGE + 3);
        this.write(period, BODY, this.left + this.widthOf(name, STRONG) + GAP, EDGE + 3);
      }
      const y = this.height - EDGE - lineHeight(NOTE);
      this.rule(y - 4, HAIR, 0.5);
      const number = t('people.statement.pdf.page', { page, pages });
      this.write(number, { ...NOTE, bold: true }, this.right, y, 'right');
      const origin = t('cycles.pdf.footer', { app: t('app.name'), workspace, issued });
      const width = this.right - this.left - this.widthOf(number, HEAD) - GAP;
      this.write(this.wrap(origin, NOTE, width)[0] ?? '', NOTE, this.left, y);
    });
  }
}

export const drawCycle = (content: CycleDocument): Blob => new CycleRenderer(content).render();
