import { Avatar } from '@mantine/core';

/** "Finanças da família" é FF, e não FD: as iniciais pulam "de", "da", "e"… */
const significant = (name: string) => {
  const words = name.split(/\s+/).filter((word) => !/^(d[aeo]s?|e|[ao]s?)$/i.test(word));
  return words.length > 0 ? words.join(' ') : name;
};

/**
 * As iniciais do espaço num quadrado (FE-140). Pessoa é redonda no app inteiro; espaço tem cantos, para
 * os dois não se confundirem lado a lado no cabeçalho.
 */
export function WorkspaceMark({ name, size = 28 }: { name: string; size?: number }) {
  return (
    <Avatar
      name={significant(name)}
      color="initials"
      radius="sm"
      size={size}
      variant="filled"
      autoContrast
      alt=""
      aria-hidden="true"
    />
  );
}
