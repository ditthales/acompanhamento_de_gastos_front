import { highlight } from '@/lib/highlight';
import classes from './Search.module.css';

/** O texto com o trecho da busca marcado (FE-120). */
export function HighlightedText({ text, query }: { text: string; query: string }) {
  return highlight(text, query).map((part, index) =>
    part.match ? (
      <mark key={index} className={classes.mark}>
        {part.text}
      </mark>
    ) : (
      part.text
    ),
  );
}
