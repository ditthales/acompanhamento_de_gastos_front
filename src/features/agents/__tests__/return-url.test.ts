import { describe, expect, it } from 'vitest';
import { safeReturnUrl } from '../lib/return-url';

describe('safeReturnUrl', () => {
  it.each([
    'https://claude.ai/api/mcp/auth_callback?code=a&state=b',
    'http://127.0.0.1:33418/callback?code=a',
    'http://localhost:8080/?error=access_denied',
    'http://[::1]:8080/',
  ])('aceita %s', (url) => expect(safeReturnUrl(url)).toBe(url));

  it.each([
    'javascript:alert(1)',
    'JavaScript:alert(1)//https://claude.ai',
    'data:text/html,oi',
    'http://claude.ai/callback',
    'http://localhost.exemplo.com/',
    'file:///etc/passwd',
    'claude://callback',
    '//claude.ai',
    '/configuracoes',
    '',
  ])('recusa %s', (url) => expect(safeReturnUrl(url)).toBeNull());

  it('com o domínio mostrado na tela, só vale ele', () => {
    const url = 'https://claude.ai/callback';
    expect(safeReturnUrl(url, 'claude.ai')).toBe(url);
    expect(safeReturnUrl(url, 'outro.com')).toBeNull();
    expect(safeReturnUrl('https://claude.ai@outro.com/', 'claude.ai')).toBeNull();
  });
});
