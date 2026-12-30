/** Larguras das colunas de uma tabela em PDF, antes de desenhar: quem quebra a página precisa medir antes. */
export interface MeasuredColumn {
  /** Estica e quebra linha; as outras ocupam só o que precisam. */
  flexible: boolean;
  /** Largura do maior conteúdo, sem quebrar. */
  content: number;
  /** Largura do cabeçalho, sem quebrar. */
  label: number;
}

/** Um cabeçalho comprido quebra linha, em vez de alargar uma coluna de números. */
const LABEL_MAX = 62;
/** Quanto do espaço livre uma coluna de texto depois da primeira pode tomar. */
const EXTRA_TEXT = 0.36;

/**
 * As colunas fixas ficam do tamanho do conteúdo. Do que sobra, a primeira de texto leva tudo o que as
 * outras de texto não usam: é nela que estão os nomes compridos.
 */
export function columnWidths(columns: MeasuredColumn[], total: number, gap: number): number[] {
  const fixed = (c: MeasuredColumn) => Math.max(c.content, Math.min(c.label, LABEL_MAX));
  const free =
    total -
    gap * (columns.length - 1) -
    columns.reduce((sum, c) => sum + (c.flexible ? 0 : fixed(c)), 0);
  const first = columns.findIndex((c) => c.flexible);
  const widths = columns.map((c, i) => {
    if (!c.flexible) return fixed(c);
    return i === first ? 0 : Math.min(Math.max(c.content, c.label), free * EXTRA_TEXT);
  });
  if (first !== -1) {
    widths[first] = free - columns.reduce((s, c, i) => s + (c.flexible ? widths[i]! : 0), 0);
  }
  return widths;
}
