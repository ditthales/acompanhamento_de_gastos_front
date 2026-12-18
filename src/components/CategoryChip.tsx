import type { ComponentPropsWithoutRef } from 'react';
import type { Category } from '@/features/categories/types';
import { colorOrNeutral, readableTextColor } from '@/lib/color';
import classes from './CategoryChip.module.css';

export interface CategoryChipProps extends Omit<
  ComponentPropsWithoutRef<'span'>,
  'children' | 'style' | 'className'
> {
  category: Pick<Category, 'code' | 'name' | 'color'>;
  /** Só o código (`CF`), com o nome no `title`. Padrão: código e nome. */
  codeOnly?: boolean;
}

/**
 * Código e nome com a cor da categoria. O texto é preto ou branco pela luminância (contraste de no
 * mínimo 4,5:1); sem cor ("Sem categoria"), usa o cinza neutro. A herança de cor da subcategoria
 * já vem resolvida da API (BE-036). Sem código (é opcional), mostra o nome.
 */
export function CategoryChip({ category, codeOnly = false, ...props }: CategoryChipProps) {
  const background = colorOrNeutral(category.color);
  return (
    <span
      {...props}
      className={classes.chip}
      style={{ backgroundColor: background, color: readableTextColor(background) }}
      title={codeOnly && category.code ? category.name : undefined}
    >
      {category.code && <span>{category.code}</span>}
      {(!codeOnly || !category.code) && <span className={classes.name}>{category.name}</span>}
    </span>
  );
}
