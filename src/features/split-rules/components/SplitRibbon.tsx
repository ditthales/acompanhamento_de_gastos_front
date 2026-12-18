import { useCallback, useMemo, type CSSProperties } from 'react';
import { usePeople } from '@/features/people/api';
import classes from './SplitRibbon.module.css';

/** Cores das fatias: "eu" sempre no verde do app; os outros, nesta ordem. */
const OTHER_TONES = ['orange', 'indigo', 'yellow', 'grape', 'cyan', 'pink', 'lime', 'blue', 'red'];

const tone = (index: number) =>
  `var(--mantine-color-${OTHER_TONES[index % OTHER_TONES.length] ?? 'gray'}-5)`;

/**
 * Cor de cada pessoa, a mesma em todas as regras e na pré-visualização: a posição dela na lista
 * de pessoas (BE-023, por nome). Quem não está na lista (ainda carregando) cai num número tirado
 * do id, que também não muda.
 */
export function usePersonTone(): (personId: string, isSelf: boolean) => string {
  const people = usePeople();
  const order = useMemo(
    () =>
      new Map(
        (people.data ?? []).filter((p) => !p.is_self).map((p, index) => [p.id, index] as const),
      ),
    [people.data],
  );
  return useCallback(
    (personId: string, isSelf: boolean) => {
      if (isSelf) return 'var(--mantine-primary-color-filled)';
      const index = order.get(personId);
      if (index !== undefined) return tone(index);
      let hash = 0;
      for (const ch of personId) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
      return tone(hash);
    },
    [order],
  );
}

export interface RibbonPart {
  id: string;
  name: string;
  isSelf: boolean;
  /** Proporção (0 a 1) da fatia. */
  ratio: number;
  /** O que aparece ao lado do nome: a % na lista, o valor na pré-visualização. */
  value: string;
}

/**
 * A "fita" da divisão (FE-023): uma barra cortada na proporção de cada pessoa, com a legenda
 * embaixo. É o mesmo desenho na lista de regras e na pré-visualização do formulário, para a
 * regra ter uma cara só. A barra é decorativa; a legenda tem o texto.
 */
export function SplitRibbon({
  parts,
  label,
  size = 'sm',
}: {
  parts: RibbonPart[];
  /** Nome acessível da legenda. */
  label: string;
  size?: 'sm' | 'lg';
}) {
  const toneOf = usePersonTone();
  const toned = parts.map((p) => ({ ...p, tone: toneOf(p.id, p.isSelf) }));
  return (
    <div className={classes.ribbon} data-size={size}>
      <div className={classes.bar} aria-hidden="true">
        {toned
          .filter((p) => p.ratio > 0)
          .map((p) => (
            <span
              key={p.id}
              className={classes.slice}
              style={{ '--tone': p.tone, flexGrow: p.ratio } as CSSProperties}
            />
          ))}
      </div>
      <ul className={classes.legend} aria-label={label}>
        {toned.map((p) => (
          <li key={p.id} className={classes.item} style={{ '--tone': p.tone } as CSSProperties}>
            <span className={classes.swatch} aria-hidden="true" />
            <span className={classes.name}>{p.name}</span>
            <span className={classes.value}>{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
