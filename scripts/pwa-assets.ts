/// <reference lib="dom" />
/**
 * Gera as imagens do app instalado (FE-150) a partir de `public/icons/icon.svg`, com o Chromium do
 * Playwright. Roda à mão quando o ícone muda, e o resultado vai no commit: não faz parte do build.
 *
 *   npm run pwa:assets                            # ícones e telas de abertura
 *   npm run pwa:assets http://localhost:5173      # e as imagens da instalação, do app com os mocks
 */
import { readFile, writeFile } from 'node:fs/promises';
import { chromium, type Browser, type Page } from '@playwright/test';
import { IconPlus, IconReceipt, IconSearch, IconUsers } from '@tabler/icons-react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const PUBLIC = new URL('../public/', import.meta.url);
const BACKGROUND = '#ffffff';

/** Telas de iPhone em pé: largura e altura em pontos e densidade. Cada uma tem um `<link>` no `index.html`. */
const SPLASH = [
  [375, 667, 2], // SE
  [414, 896, 2], // XR, 11
  [375, 812, 3], // X, XS, 11 Pro, 12 e 13 mini
  [390, 844, 3], // 12, 13, 14, 16e, 17e
  [393, 852, 3], // 14 Pro, 15, 16
  [402, 874, 3], // 16 Pro, 17, 17 Pro, 18 Pro
  [414, 896, 3], // XS Max, 11 Pro Max
  [420, 912, 3], // Air
  [428, 926, 3], // 12 e 13 Pro Max, 14 Plus
  [430, 932, 3], // 14 e 15 Pro Max, 15 e 16 Plus
  [440, 956, 3], // 16, 17 e 18 Pro Max
] as const;

const icon = await readFile(new URL('icons/icon.svg', PUBLIC), 'utf8');
/** Sem os cantos arredondados: o iPhone e o Android recortam sozinhos. */
const square = icon.replace(/ rx="104"/, '');
/** O desenho cabe no círculo central de 80%, que nenhum recorte do Android corta. */
const maskable = square.replace('scale(.88)', 'scale(.78)');
if (square === icon || maskable === square) throw new Error('o icon.svg mudou de estrutura');

/** Só branco e transparente: o Android usa a silhueta, então o dardo fica solto do alvo por um vão. */
const DART =
  '<path d="M0 0 78-9v18z"/><rect x="66" y="-19" width="104" height="38" rx="15"/>' +
  '<rect x="160" y="-8" width="60" height="16"/><path d="M196 0l44-62h90L292 0l38 62h-90z"/>';
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <mask id="gap"><rect width="512" height="512" fill="#fff"/>
    <g transform="translate(210 302) rotate(-45)" stroke="#000" stroke-width="52" stroke-linejoin="round">${DART}</g>
  </mask>
  <g mask="url(#gap)" fill="none" stroke="#fff" stroke-width="44">
    <circle cx="210" cy="302" r="172"/><circle cx="210" cy="302" r="88"/>
  </g>
  <g transform="translate(210 302) rotate(-45)" fill="#fff">${DART}</g>
</svg>`;

/**
 * Só o alvo e o dardo, para o cabeçalho verde do extrato em PDF (FE-163): sem o quadrado, que sumiria nele,
 * e com o contorno do dardo no verde do fundo. O jsPDF não desenha SVG.
 */
const symbol = icon
  .replace(/<rect width="512"[^>]*\/>/, '')
  .replaceAll('#087f5b', '#075e45')
  .replace('viewBox="0 0 512 512"', 'viewBox="60 60 392 392"');
if (/<rect width="512"/.test(symbol)) throw new Error('o icon.svg mudou de estrutura');

/** O mesmo desenho em verde sobre branco, para a folha do ciclo em PDF (FE-178), que não tem fundo. */
const printed = badge
  .replace('fill="none" stroke="#fff"', 'fill="none" stroke="#075e45"')
  .replace(/fill="#fff">(?=<path)/, 'fill="#075e45">')
  .replace('viewBox="0 0 512 512"', 'viewBox="14 24 464 464"');

/** Os atalhos do ícone, no Android (FE-155): os desenhos do menu, no verde do app. */
const SHORTCUTS = {
  lancamento: IconPlus,
  lancamentos: IconReceipt,
  pessoas: IconUsers,
  buscar: IconSearch,
};
const shortcut = (glyph: typeof IconPlus) =>
  `<style>main{width:96px;height:96px;border-radius:50%;background:#087f5b;display:grid;place-items:center}</style>
  <main>${renderToStaticMarkup(createElement(glyph, { size: 52, color: '#fff', stroke: 2 }))}</main>`;

async function render(
  browser: Browser,
  file: string,
  [width, height, scale]: readonly [number, number, number],
  html: string,
) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
  await page.setContent(
    `<style>html,body{margin:0;height:100%}body{display:grid;place-items:center}svg{display:block}</style>${html}`,
  );
  await writeFile(new URL(file, PUBLIC), await page.screenshot({ omitBackground: true }));
  await page.close();
  console.log(file);
}

const sized = (svg: string, size: number) =>
  svg.replace('<svg ', `<svg width="${size}" height="${size}" `);

async function screenshots(browser: Browser, url: string) {
  const shoot = async (page: Page, path: string, ready: string, file: string) => {
    await page.goto(url + path);
    await page.getByRole('main').getByText(ready).first().waitFor();
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(800); // os gráficos crescem ao aparecer
    await writeFile(new URL(`screenshots/${file}`, PUBLIC), await page.screenshot());
    console.log(file);
  };
  for (const [name, viewport, scale] of [
    ['celular', { width: 390, height: 844 }, 2],
    ['computador', { width: 1280, height: 800 }, 1],
  ] as const) {
    const context = await browser.newContext({
      viewport,
      deviceScaleFactor: scale,
      locale: 'pt-BR',
      timezoneId: 'America/Sao_Paulo',
      hasTouch: name === 'celular',
      isMobile: name === 'celular',
    });
    const page = await context.newPage();
    await shoot(page, '/', 'Resumo do mês', `${name}-ciclo.png`);
    await shoot(page, '/comparar', 'Comparar', `${name}-comparar.png`);
    await context.close();
  }
}

const browser = await chromium.launch();
await render(browser, 'icons/icon-192.png', [192, 192, 1], sized(icon, 192));
await render(browser, 'icons/icon-512.png', [512, 512, 1], sized(icon, 512));
await render(browser, 'icons/maskable-512.png', [512, 512, 1], sized(maskable, 512));
await render(browser, 'icons/apple-touch-icon-180.png', [180, 180, 1], sized(square, 180));
await render(browser, 'icons/badge-96.png', [96, 96, 1], sized(badge, 96));
await render(browser, '../src/assets/simbolo-pdf.png', [240, 240, 1], sized(symbol, 240));
await render(browser, '../src/assets/simbolo-pdf-verde.png', [240, 240, 1], sized(printed, 240));
for (const [name, glyph] of Object.entries(SHORTCUTS)) {
  await render(browser, `icons/atalho-${name}-96.png`, [96, 96, 1], shortcut(glyph));
}
for (const size of SPLASH) {
  const [width, height, scale] = size;
  await render(
    browser,
    `splash/${width}x${height}@${scale}x.png`,
    size,
    `<style>body{background:${BACKGROUND}}</style>${sized(icon, 112)}`,
  );
}
const appUrl = process.argv[2];
if (appUrl) await screenshots(browser, appUrl);
await browser.close();
