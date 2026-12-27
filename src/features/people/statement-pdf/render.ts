import regular from '@expo-google-fonts/hanken-grotesk/400Regular/HankenGrotesk_400Regular.ttf?inline';
import semibold from '@expo-google-fonts/hanken-grotesk/600SemiBold/HankenGrotesk_600SemiBold.ttf?inline';
import { jsPDF } from 'jspdf';
import logo from '@/assets/simbolo-pdf.png?inline';
import { t } from '@/i18n/pt-BR';
import type { StatementCycle, StatementDocument, StatementRow, StatementSection } from './document';

/**
 * Desenho do extrato em PDF (FE-137). Só entra por `import()`: a biblioteca e a fonte pesam mais que a
 * tela inteira. Página A5, uma coluna: aberto no celular, o texto fica perto do tamanho do app; impresso,
 * cabe em A4. A fonte vai embutida, com algarismos da mesma largura, para os centavos se alinharem.
 */
const FONT = 'HankenGrotesk';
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
/** Altura da linha em relação ao corpo. */
const LEADING = 1.32;

interface TextStyle {
  size: number;
  bold?: boolean;
  color?: string;
}

const BODY: TextStyle = { size: 10.5, color: INK };
const STRONG: TextStyle = { ...BODY, bold: true };
const NOTE: TextStyle = { size: 9, color: MUTED };
const SECTION: TextStyle = { size: 11.5, bold: true, color: INK };
const CYCLE: TextStyle = { size: 17, bold: true, color: GREEN };

const base64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);
const lineHeight = (style: TextStyle) => style.size * LEADING;

class StatementRenderer {
  private readonly pdf = new jsPDF({ unit: 'pt', format: 'a5', compress: true });
  private readonly width = this.pdf.internal.pageSize.getWidth();
  private readonly bottom = this.pdf.internal.pageSize.getHeight() - FOOTER;
  private readonly right = this.width - MARGIN;
  private y = MARGIN;

  constructor(private readonly content: StatementDocument) {
    for (const [weight, data] of [
      ['normal', regular],
      ['bold', semibold],
    ] as const) {
      this.pdf.addFileToVFS(`${FONT}-${weight}.ttf`, base64(data));
      this.pdf.addFont(`${FONT}-${weight}.ttf`, FONT, weight);
    }
    this.pdf.setProperties({ title: content.title, creator: t('app.name') });
    this.pdf.setLanguage('pt-BR');
  }

  render(): Blob {
    this.header();
    if (this.content.overview.length > 0) this.overview();
    this.content.cycles.forEach((cycle) => this.cycle(cycle));
    this.footers();
    return this.pdf.output('blob');
  }

  private use({ size, bold, color = INK }: TextStyle) {
    this.pdf.setFont(FONT, bold ? 'bold' : 'normal');
    this.pdf.setFontSize(size);
    this.pdf.setTextColor(color);
  }

  private wrap(text: string, style: TextStyle, width: number): string[] {
    this.use(style);
    return this.pdf.splitTextToSize(text, width) as string[];
  }

  private widthOf(text: string, style: TextStyle): number {
    this.use(style);
    return this.pdf.getTextWidth(text);
  }

  /** Escreve as linhas a partir do topo `y` e devolve a altura usada. */
  private write(
    lines: string | string[],
    style: TextStyle,
    x: number,
    y: number,
    align: 'left' | 'right' = 'left',
  ): number {
    this.use(style);
    const all = Array.isArray(lines) ? lines : [lines];
    all.forEach((line, index) => {
      this.pdf.text(line, x, y + style.size + index * lineHeight(style), { align });
    });
    return all.length * lineHeight(style);
  }

  private rule(y: number, color = LINE, weight = 0.6) {
    this.pdf.setDrawColor(color);
    this.pdf.setLineWidth(weight);
    this.pdf.line(MARGIN, y, this.right, y);
  }

  private newPage() {
    this.pdf.addPage();
    this.y = MARGIN;
  }

  /** Passa para a página seguinte se `height` não couber. Devolve se passou. */
  private reserve(height: number): boolean {
    if (this.y + height <= this.bottom || this.y === MARGIN) return false;
    this.newPage();
    return true;
  }

  /** A resposta do extrato, sangrando a página: quem deve a quem, e quanto. */
  private header() {
    const { headline, amount, scope, issued } = this.content;
    const width = this.right - MARGIN;
    const white = '#ffffff';
    const small: TextStyle = { size: 9.5, color: ON_GREEN_MUTED };
    const phrase: TextStyle = amount
      ? { size: 17, color: white }
      : { size: 24, bold: true, color: white };
    const lines = this.wrap(headline, phrase, width);
    // Um valor muito grande diminui até caber numa linha.
    const big: TextStyle = { size: 40, bold: true, color: white };
    if (amount) big.size = Math.min(40, (40 * width) / this.widthOf(amount, big));

    const height =
      28 +
      lineHeight(small) +
      30 +
      lines.length * lineHeight(phrase) +
      (amount ? big.size * 1.2 : 0) +
      (scope ? 4 + lineHeight(small) : 0) +
      24;
    this.pdf.setFillColor(GREEN);
    this.pdf.rect(0, 0, this.width, height, 'F');

    let y = 28;
    // O centro do símbolo na altura do nome, que continua na linha da data.
    this.pdf.addImage(logo, 'PNG', MARGIN, y + lineHeight(small) / 2 - LOGO / 2, LOGO, LOGO);
    const name: TextStyle = { ...small, bold: true, color: white };
    this.write(t('app.name'), name, MARGIN + LOGO + 7, y);
    this.write(issued, small, this.right, y, 'right');
    y += lineHeight(small) + 30;
    y += this.write(lines, phrase, MARGIN, y);
    if (amount) {
      this.write(amount, big, MARGIN, y);
      y += big.size * 1.2;
    }
    if (scope) this.write(scope, small, MARGIN, y + 4);
    this.y = height + 26;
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
      this.rule(this.y);
      this.y += 6;
      this.row(row, BODY);
      this.y += 7;
    }
    this.y += 22;
  }

  private cycle(cycle: StatementCycle) {
    const { label, sections } = cycle;
    const first = sections[0];
    // No extrato de um ciclo só, o nome dele já está no topo.
    const title = this.content.scope === null ? lineHeight(CYCLE) + 8 : 0;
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
      this.rule(this.y);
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
    const pages = this.pdf.getNumberOfPages();
    if (pages === 1) return;
    const y = this.pdf.internal.pageSize.getHeight() - 26;
    const style: TextStyle = { size: 8, color: MUTED };
    for (let page = 1; page <= pages; page += 1) {
      this.pdf.setPage(page);
      const number = t('people.statement.pdf.page', { page, pages });
      const width = this.right - MARGIN - this.widthOf(number, style) - AMOUNT_GAP;
      this.write(this.wrap(this.content.title, style, width)[0] ?? '', style, MARGIN, y);
      this.write(number, style, this.right, y, 'right');
    }
  }
}

export const drawStatement = (content: StatementDocument): Blob =>
  new StatementRenderer(content).render();
