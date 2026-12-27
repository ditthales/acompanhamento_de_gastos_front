/** Altura do cabeçalho mais o recorte da tela, em cima (`safe-area.css`, FE-151). */
export const withSafeTop = (px: number) => `calc(${px / 16}rem + var(--safe-top))`;
