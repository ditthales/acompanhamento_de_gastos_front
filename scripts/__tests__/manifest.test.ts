/// <reference lib="dom" />
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

interface Image {
  src: string;
  sizes: string;
  type: string;
  purpose?: string;
  form_factor?: string;
  label?: string;
}
interface Manifest extends Record<string, unknown> {
  icons: Image[];
  screenshots: Image[];
  shortcuts: { name: string; url: string; icons: Image[] }[];
}

const file = (path: string) => `public${path}`;
const manifest = JSON.parse(readFileSync(file('/manifest.webmanifest'), 'utf8')) as Manifest;
const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
const meta = (name: string) =>
  page.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.getAttribute('content');
const links = (rel: string) => [...page.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`)];

/** Largura e altura escritas no próprio PNG. */
function readPng(path: string) {
  const data = readFileSync(file(path));
  expect(data.subarray(1, 4).toString('latin1'), path).toBe('PNG');
  return {
    size: `${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`,
    width: data.readUInt32BE(16),
    height: data.readUInt32BE(20),
  };
}

describe('app na tela inicial (FE-150)', () => {
  it('o manifesto diz o que o navegador precisa para instalar', () => {
    expect(manifest).toMatchObject({
      id: '/', // nunca muda
      name: 'Tudo Acertado',
      short_name: 'Tudo Acertado',
      lang: 'pt-BR',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      background_color: '#ffffff',
    });
    expect(manifest.icons.map((i) => [i.sizes, i.purpose])).toEqual([
      ['192x192', 'any'],
      ['512x512', 'any'],
      ['512x512', 'maskable'],
    ]);
  });

  it('cada imagem do manifesto existe, com o tamanho que ele diz', () => {
    for (const { src, sizes, type } of [
      ...manifest.icons,
      ...manifest.screenshots,
      ...manifest.shortcuts.flatMap((s) => s.icons),
    ]) {
      expect(type).toBe('image/png');
      expect(readPng(src).size, src).toBe(sizes);
    }
  });

  it('no Android, o ícone tem atalhos e o app recebe texto de outros (FE-155)', () => {
    expect(manifest.shortcuts.map((s) => s.icons.map((i) => i.sizes))).toEqual(
      Array(4).fill(['96x96']),
    );
    expect(manifest).toMatchObject({
      launch_handler: { client_mode: 'navigate-existing' },
      share_target: {
        action: '/compartilhar',
        method: 'GET',
        // Sem ele, o Chrome acusa erro no manifesto.
        enctype: 'application/x-www-form-urlencoded',
        params: { title: 'title', text: 'text', url: 'url' },
      },
    });
  });

  it('as imagens da instalação seguem as regras do Chrome', () => {
    for (const form of ['narrow', 'wide']) {
      const images = manifest.screenshots.filter((s) => s.form_factor === form);
      expect(images.length).toBeGreaterThan(0);
      expect(new Set(images.map((s) => s.sizes)).size, form).toBe(1);
      for (const { src, label } of images) {
        const { width, height } = readPng(src);
        expect(Math.min(width, height)).toBeGreaterThanOrEqual(320);
        expect(Math.max(width, height)).toBeLessThanOrEqual(3840);
        expect(Math.max(width, height) / Math.min(width, height)).toBeLessThanOrEqual(2.3);
        expect(label).toBeTruthy();
      }
    }
  });

  it('a página aponta para o manifesto e para os ícones, com as mesmas cores e textos', () => {
    expect(links('manifest')[0]?.getAttribute('href')).toBe('/manifest.webmanifest');
    expect(existsSync(file(links('icon')[0]!.getAttribute('href')!))).toBe(true);
    expect(readPng(links('apple-touch-icon')[0]!.getAttribute('href')!).size).toBe('180x180');
    expect(readPng('/icons/badge-96.png').size).toBe('96x96');
    expect(meta('theme-color')).toBe(manifest.theme_color);
    expect(meta('description')).toBe(manifest.description);
    expect(meta('apple-mobile-web-app-title')).toBe(manifest.short_name);
    expect(meta('apple-mobile-web-app-capable')).toBe('yes');
  });

  it('cada tela de abertura tem o tamanho da tela a que se destina, e nenhuma sobra', () => {
    const splash = links('apple-touch-startup-image').map((link) => {
      const media = link.getAttribute('media')!;
      const [, width, height, ratio] =
        /device-width: (\d+)px\) and \(device-height: (\d+)px\) and \(-webkit-device-pixel-ratio: (\d)\)/.exec(
          media,
        )!;
      const href = link.getAttribute('href')!;
      const size = `${Number(width) * Number(ratio)}x${Number(height) * Number(ratio)}`;
      expect(readPng(href).size, media).toBe(size);
      return href.replace('/splash/', '');
    });
    expect(splash.sort()).toEqual(readdirSync(file('/splash')).sort());
  });
});
