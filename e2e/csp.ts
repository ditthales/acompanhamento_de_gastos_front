/// <reference lib="dom" />
import type { BrowserContext, Page } from '@playwright/test';

/**
 * Anota o que a Content-Security-Policy bloquear em qualquer página do contexto (FE-110). Só há
 * política quando o app está atrás do proxy de produção, como no CI.
 */
export async function watchCsp(context: BrowserContext): Promise<string[]> {
  const violations: string[] = [];
  await context.exposeFunction('reportCsp', (text: string) => violations.push(text));
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const { reportCsp } = window as unknown as { reportCsp: (text: string) => void };
      reportCsp(
        `${location.pathname}: ${event.effectiveDirective} bloqueou ${event.blockedURI} (${event.sourceFile}:${event.lineNumber})`,
      );
    });
  });
  return violations;
}

/** Cria dados pela API, de dentro da página, com a sessão que o app já abriu. */
export function apiClient(page: Page) {
  let base = '';
  let token = '';
  page.on('request', (request) => {
    const match = /^.*\/v1\/workspaces\/[^/]+/.exec(request.url());
    const authorization = request.headers().authorization;
    if (match && authorization) [base, token] = [match[0], authorization];
  });
  return async <T>(path: string, body?: object) => {
    const result: unknown = await page.evaluate(
      async ({ url, authorization, json }) => {
        const response = await fetch(url, {
          method: json ? 'POST' : 'GET',
          headers: { authorization, ...(json && { 'content-type': 'application/json' }) },
          body: json,
        });
        if (!response.ok) throw new Error(`${url}: ${response.status} ${await response.text()}`);
        return response.json() as Promise<unknown>;
      },
      { url: base + path, authorization: token, json: body ? JSON.stringify(body) : undefined },
    );
    return result as T;
  };
}
