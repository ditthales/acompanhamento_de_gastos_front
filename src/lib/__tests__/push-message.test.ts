import { describe, expect, it } from 'vitest';
import { isOpenMessage, ownUrl, readBadge, readPush } from '../push-message';

const ORIGIN = 'https://app.tudoacertado.com.br';

describe('Notificação recebida (FE-158)', () => {
  it('lê o formato do servidor', () => {
    const { title, options } = readPush(
      JSON.stringify({
        web_push: 8030,
        notification: {
          title: 'Condomínio vence hoje',
          body: 'E mais 2 contas.',
          lang: 'pt-BR',
          navigate: `${ORIGIN}/ciclos/c1?espaco=w1`,
          tag: 'vencimentos',
        },
        app_badge: '3',
      }),
      ORIGIN,
    );
    expect(title).toBe('Condomínio vence hoje');
    expect(options).toMatchObject({
      body: 'E mais 2 contas.',
      tag: 'vencimentos',
      lang: 'pt-BR',
      badge: '/icons/badge-96.png',
      data: { url: `${ORIGIN}/ciclos/c1?espaco=w1` },
    });
  });

  it.each([
    ['sem conteúdo', undefined],
    ['que não é JSON', 'oi'],
    ['nula', 'null'],
    ['sem título', '{"notification":{"body":"x"}}'],
    ['com título de outro tipo', '{"notification":{"title":3}}'],
  ])('%s, mostra um aviso genérico: receber sem mostrar custa a permissão', (_, payload) => {
    const { title, options } = readPush(payload, ORIGIN);
    expect(title).toBe('Tudo Acertado');
    expect(options.body).toBe('Abra o app para ver o que vence.');
    expect(options.data).toEqual({ url: `${ORIGIN}/` });
  });

  it.each([
    ['https://outro.com/ciclos/1', `${ORIGIN}/`],
    ['//outro.com', `${ORIGIN}/`],
    ['javascript:alert(1)', `${ORIGIN}/`],
    ['http://[', `${ORIGIN}/`],
    [42, `${ORIGIN}/`],
    ['/ciclos/1', `${ORIGIN}/ciclos/1`],
  ])('só abre endereço do próprio app: %s', (url, expected) => {
    expect(ownUrl(url, ORIGIN)).toBe(expected);
  });

  it('reconhece só a própria mensagem', () => {
    expect(isOpenMessage({ type: 'OPEN_URL', url: '/x' })).toBe(true);
    for (const other of [null, 'OPEN_URL', { type: 'OPEN_URL' }, { type: 'x', url: '/x' }]) {
      expect(isOpenMessage(other)).toBe(false);
    }
  });
});

describe('O número que vem com o lembrete (FE-159)', () => {
  it.each([
    ['{"app_badge":"3"}', 3],
    ['{"app_badge":"0"}', 0],
    ['{"app_badge":"muitos"}', null],
    ['{"notification":{}}', null],
    ['não é JSON', null],
    [undefined, null],
  ])('%s', (payload, expected) => {
    expect(readBadge(payload)).toBe(expected);
  });
});
