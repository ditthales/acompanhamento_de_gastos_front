import type { Block, CycleDocument, Section } from '../cycle-pdf/document';

const MARKS = { paid: '[x] ', partial: '[/] ', open: '[ ] ' };

function lines(block: Block): string[] {
  switch (block.kind) {
    case 'text':
      return [block.text];
    case 'pairs':
      return block.rows.map((r) => `${r.label}: ${r.value}`);
    case 'table':
      return [
        ...(block.title ? [block.title] : []),
        block.columns.map((c) => c.label).join(' | '),
        ...block.rows.map(
          (r) =>
            `${r.child ? '> ' : ''}${r.mark ? MARKS[r.mark] : ''}${r.cells.join(' | ')}` +
            (r.notes?.length ? ` // ${r.notes.join(' · ')}` : ''),
        ),
        ...block.totals.map((cells) => `= ${cells.join(' | ')}`),
      ];
    case 'reckoning':
      return [
        ...(block.title ? [block.title] : []),
        ...block.rows.map((r) => `${r.label}${r.note ? ` (${r.note})` : ''}: ${r.amount}`),
        `=> ${block.highlight ? '*' : ''}${block.result.label}${block.result.note ? ` (${block.result.note})` : ''}: ${block.result.amount}`,
      ];
  }
}

/** O `R$` vem com espaço fixo. */
const plain = (text: string) => text.replace(/\u00a0/g, ' ');

/** Uma seção em linhas de texto, com `### grupo`, para os testes lerem como quem lê o papel. */
export const sectionText = (section: Section) =>
  plain(
    section.groups
      .flatMap((g) => [...(g.title ? [`### ${g.title}`] : []), ...g.blocks.flatMap(lines)])
      .join('\n'),
  );

export const documentText = (document: CycleDocument) =>
  document.sections.map((s) => `## ${s.title}\n${sectionText(s)}`).join('\n');
