import regular from '@expo-google-fonts/hanken-grotesk/400Regular/HankenGrotesk_400Regular.ttf?inline';
import semibold from '@expo-google-fonts/hanken-grotesk/600SemiBold/HankenGrotesk_600SemiBold.ttf?inline';
import { jsPDF } from 'jspdf';
import { t } from '@/i18n/pt-BR';

/**
 * A base dos PDFs do app: fonte, texto, linha e quebra de página, com o papel por parâmetro. Só entra por
 * `import()`: a biblioteca e a fonte pesam mais que uma tela inteira. A fonte vai embutida, com algarismos
 * da mesma largura, para os centavos se alinharem.
 */
export interface TextStyle {
  size: number;
  bold?: boolean;
  color: string;
}

export interface PageSetup {
  format: 'a4' | 'a5';
  /** Margem dos lados, em pontos. */
  side: number;
  /** Onde o conteúdo começa. */
  top: number;
  /** O que fica livre no pé, com o rodapé. */
  foot: number;
  title: string;
}

const FONT = 'HankenGrotesk';
/** Altura da linha em relação ao corpo. */
const LEADING = 1.32;

const base64 = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(',') + 1);
export const lineHeight = (style: TextStyle) => style.size * LEADING;

export class PdfPage {
  protected readonly pdf: jsPDF;
  protected readonly width: number;
  protected readonly height: number;
  protected readonly left: number;
  protected readonly right: number;
  protected readonly top: number;
  protected readonly bottom: number;
  protected y: number;

  constructor({ format, side, top, foot, title }: PageSetup) {
    this.pdf = new jsPDF({ unit: 'pt', format, compress: true });
    this.width = this.pdf.internal.pageSize.getWidth();
    this.height = this.pdf.internal.pageSize.getHeight();
    this.left = side;
    this.right = this.width - side;
    this.top = top;
    this.bottom = this.height - foot;
    this.y = top;
    for (const [weight, data] of [
      ['normal', regular],
      ['bold', semibold],
    ] as const) {
      this.pdf.addFileToVFS(`${FONT}-${weight}.ttf`, base64(data));
      this.pdf.addFont(`${FONT}-${weight}.ttf`, FONT, weight);
    }
    this.pdf.setProperties({ title, author: t('app.name'), creator: t('app.name') });
    this.pdf.setLanguage('pt-BR');
  }

  protected use({ size, bold, color }: TextStyle) {
    this.pdf.setFont(FONT, bold ? 'bold' : 'normal');
    this.pdf.setFontSize(size);
    this.pdf.setTextColor(color);
  }

  protected wrap(text: string, style: TextStyle, width: number): string[] {
    this.use(style);
    return this.pdf.splitTextToSize(text, width) as string[];
  }

  protected widthOf(text: string, style: TextStyle): number {
    this.use(style);
    return this.pdf.getTextWidth(text);
  }

  /** Escreve as linhas a partir do topo `y` e devolve a altura usada. */
  protected write(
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

  protected rule(y: number, color: string, weight = 0.6, from = this.left) {
    this.pdf.setDrawColor(color);
    this.pdf.setLineWidth(weight);
    this.pdf.line(from, y, this.right, y);
  }

  protected newPage() {
    this.pdf.addPage();
    this.y = this.top;
  }

  /** Passa para a página seguinte se `height` não couber. Devolve se passou. */
  protected reserve(height: number): boolean {
    if (this.y + height <= this.bottom || this.y === this.top) return false;
    this.newPage();
    return true;
  }

  /** O que vai em todas as páginas, quando já se sabe quantas são. */
  protected eachPage(draw: (page: number, pages: number) => void) {
    const pages = this.pdf.getNumberOfPages();
    for (let page = 1; page <= pages; page += 1) {
      this.pdf.setPage(page);
      draw(page, pages);
    }
  }
}
