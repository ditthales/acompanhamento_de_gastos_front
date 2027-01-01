import logo from '@/assets/simbolo-pdf.png?inline';
import { t } from '@/i18n/pt-BR';
import { lineHeight, PdfPage, type TextStyle } from '@/lib/pdf/page';
import type { StatementCycle, StatementDocument, StatementRow, StatementSection } from './document';

/**
 * Desenho do extrato em PDF (FE-137). Só entra por `import()`: a biblioteca e a fonte pesam mais que a
 * tela inteira. Página A5, uma coluna: aberto no celular, o texto fica perto do tamanho do app; impresso,
 * cabe em A4.
 */
const INK = '#12312a';
const MUTED = '#586b65';
const LINE = '#d3dfda';
const GREEN = '#075e45';
const ON_GREEN_MUTED = '#c3e2d6';
const PANEL = '#e9f4ef';

const MARGIN = 32;
const FOOTER = 40;
const PANEL_PADDING = 14;
const AMOUNT_GAP = 16;
const LOGO = 30;

const BODY: TextStyle = { size: 10.5, color: INK };
const STRONG: TextStyle = { ...BODY, bold: true };
const NOTE: TextStyle = { size: 9, color: MUTED };
const SECTION: TextStyle = { size: 11.5, bold: true, color: INK };
const BALANCE: TextStyle = { size: 14, bold: true, color: INK };
const CYCLE: TextStyle = { size: 17, bold: true, color: GREEN };

class StatementRenderer extends PdfPage {
  constructor(private readonly content: StatementDocument) {
    super({ format: 'a5', side: MARGIN, top: MARGIN, foot: FOOTER, title: content.title });
  }

  render(): Blob {
    this.header();
    if (this.content.balance) this.balance(this.content.balance);
    if (this.content.overview.length > 0) this.overview();
    this.content.cycles.forEach((cycle) => this.cycle(cycle));
    this.footers();
    return this.pdf.output('blob');
  }

  /** Um cumprimento, e não um valor: é a maior letra do arquivo (D-058). */
  private header() {
    const { greeting, intro, issued } = this.content;
    const width = this.right - MARGIN;
    const white = '#ffffff';
    const small: TextStyle = { size: 9.5, color: ON_GREEN_MUTED };
    const hello: TextStyle = { size: 24, bold: true, color: white };
    const phrase: TextStyle = { size: 12, color: white };
    const greetingLines = this.wrap(greeting, hello, width);
    const introLines = this.wrap(intro, phrase, width);

    const height =
      28 +
      lineHeight(small) +
      24 +
      greetingLines.length * lineHeight(hello) +
      4 +
      introLines.length * lineHeight(phrase) +
      24;
    this.pdf.setFillColor(GREEN);
    this.pdf.rect(0, 0, this.width, height, 'F');

    let y = 28;
    // O centro do símbolo na altura do nome, que continua na linha da data.
    this.pdf.addImage(logo, 'PNG', MARGIN, y + lineHeight(small) / 2 - LOGO / 2, LOGO, LOGO);
    const name: TextStyle = { ...small, bold: true, color: white };
    this.write(t('app.name'), name, MARGIN + LOGO + 7, y);
    this.write(issued, small, this.right, y, 'right');
    y += lineHeight(small) + 24;
    y += this.write(greetingLines, hello, MARGIN, y) + 4;
    this.write(introLines, phrase, MARGIN, y);
    this.y = height + 24;
  }

  /** O total, do tamanho de um título de seção. */
  private balance(row: StatementRow) {
    this.row(row, BALANCE);
    this.y += 24;
  }

  private rowHeight({ label, note, amount }: StatementRow, style: TextStyle, inset = 0): number {
    const width = this.right - MARGIN - 2 * inset - this.widthOf(amount, style) - AMOUNT_GAP;
    const noteLines = note ? this.wrap(note, NOTE, width).length : 0;
    return this.wrap(label, style, width).length * lineHeight(style) + noteLines * lineHeight(NOTE);
  }

  /** Nome à esquerda (com a nota embaixo) e valor à direita, na altura da primeira linha. */
  private row(row: StatementRow, style: TextStyle, inset = 0): void {
    const amountWidth = this.widthOf(row.amount, style);
    const width = this.right - MARGIN - 2 * inset - amountWidth - AMOUNT_GAP;
    const label = this.wrap(row.label, style, width);
    const note = row.note ? this.wrap(row.note, NOTE, width) : [];
    this.write(row.amount, style, this.right - inset, this.y, 'right');
    this.y += this.write(label, style, MARGIN + inset, this.y);
    if (note.length > 0) this.y += this.write(note, NOTE, MARGIN + inset, this.y);
  }

  private overview() {
    this.y += this.write(t('people.statement.pdf.overview'), SECTION, MARGIN, this.y) + 6;
    for (const row of this.content.overview) {
      this.reserve(this.rowHeight(row, BODY) + 13);
      this.rule(this.y, LINE);
      this.y += 6;
      this.row(row, BODY);
      this.y += 7;
    }
    this.y += 22;
  }

  private cycle(cycle: StatementCycle) {
    const { label, sections } = cycle;
    const first = sections[0];
    // No extrato de um ciclo só, o nome dele já está na introdução.
    const title = !this.content.singleCycle ? lineHeight(CYCLE) + 8 : 0;
    this.reserve(title + (first ? this.sectionStart(first) : this.panelHeight(cycle)));
    if (title > 0) this.y += this.write(label, CYCLE, MARGIN, this.y) + 8;
    sections.forEach((section) => this.section(section));
    this.panel(cycle);
    this.y += 30;
  }

  private lastRowHeight(section: StatementSection, index: number): number {
    const row = this.rowHeight(section.rows[index]!, BODY) + 13;
    const closing = index === section.rows.length - 1 && section.total !== null;
    return row + (closing ? lineHeight(STRONG) + 14 : 0);
  }

  /** O título nunca fica sozinho no fim da página: vai com o primeiro item. */
  private sectionStart(section: StatementSection): number {
    return lineHeight(SECTION) + 6 + this.lastRowHeight(section, 0);
  }

  private section(section: StatementSection) {
    this.reserve(this.sectionStart(section));
    this.y +=
      this.write(this.wrap(section.title, SECTION, this.right - MARGIN), SECTION, MARGIN, this.y) +
      6;
    section.rows.forEach((row, index) => {
      // O total acompanha o último item.
      if (this.reserve(this.lastRowHeight(section, index)) && index > 0) {
        const continued = this.wrap(section.continued, SECTION, this.right - MARGIN);
        this.y += this.write(continued, SECTION, MARGIN, this.y) + 6;
      }
      this.rule(this.y, LINE);
      this.y += 6;
      this.row(row, BODY);
      this.y += 7;
    });
    if (section.total !== null) {
      this.rule(this.y, INK, 0.9);
      this.y += 6;
      this.row({ label: t('people.statement.pdf.total'), amount: section.total }, STRONG);
      this.y += 8;
    }
    this.y += 12;
  }

  private panelRows({ reckoning, agreement, result }: StatementCycle) {
    const total: TextStyle = { size: 12.5, bold: true, color: GREEN };
    return [
      ...reckoning.map((row) => ({ row, style: BODY, gap: 5 })),
      ...(agreement ? [{ row: agreement, style: STRONG, gap: 12 }] : []),
      { row: result, style: total, gap: agreement ? 6 : 12 },
    ].map((entry, index) => ({ ...entry, gap: index === 0 ? 0 : entry.gap }));
  }

  private panelHeight(summary: StatementCycle): number {
    return this.panelRows(summary).reduce((sum, { row, style, gap }) => {
      return sum + gap + this.rowHeight(row, style, PANEL_PADDING);
    }, 2 * PANEL_PADDING);
  }

  /** A conta do ciclo, inteira numa página só. */
  private panel(cycle: StatementCycle) {
    const height = this.panelHeight(cycle);
    if (this.reserve(height)) {
      // Sozinha no alto da página, a conta diz de que ciclo é.
      const title = t('people.statement.pdf.cycleBalance', { cycle: cycle.label });
      this.y += this.write(title, SECTION, MARGIN, this.y) + 8;
    }
    this.pdf.setFillColor(PANEL);
    this.pdf.roundedRect(MARGIN, this.y, this.right - MARGIN, height, 6, 6, 'F');
    const end = this.y + height;
    this.y += PANEL_PADDING;
    for (const { row, style, gap } of this.panelRows(cycle)) {
      this.y += gap;
      this.row(row, style, PANEL_PADDING);
    }
    this.y = end;
  }

  private footers() {
    if (this.pdf.getNumberOfPages() === 1) return;
    const y = this.height - 26;
    const style: TextStyle = { size: 8, color: MUTED };
    this.eachPage((page, pages) => {
      const number = t('people.statement.pdf.page', { page, pages });
      const width = this.right - MARGIN - this.widthOf(number, style) - AMOUNT_GAP;
      this.write(this.wrap(this.content.title, style, width)[0] ?? '', style, MARGIN, y);
      this.write(number, style, this.right, y, 'right');
    });
  }
}

export const drawStatement = (content: StatementDocument): Blob =>
  new StatementRenderer(content).render();
