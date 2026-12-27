import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';

const DIST = new URL('../dist/', import.meta.url).pathname;
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
};

/**
 * O build do app numa porta só deste teste, com uma versão nova a cada `publish()` (FE-153). Como em dois
 * builds, mudam o `index.html` e a revisão dele no `sw.js`; os arquivos com hash são os mesmos.
 */
export async function serveVersions() {
  let version = 1;
  const server = createServer((request, response) => {
    void (async () => {
      const path = normalize(new URL(request.url!, 'http://localhost').pathname);
      const file = extname(path) ? path : '/index.html';
      const body = await readFile(join(DIST, file)).catch(() => null);
      response.writeHead(body ? 200 : 404, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': 'no-cache',
      });
      if (file === '/index.html') {
        response.end(body!.toString().replace('<html', `<html data-version="${version}"`));
      } else if (file === '/sw.js') {
        response.end(
          body!.toString().replace(/("revision":")\w+(","url":"index\.html")/, `$1v${version}$2`),
        );
      } else {
        response.end(body);
      }
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}`,
    publish: () => (version += 1),
    close: () => new Promise((resolve) => (server.closeAllConnections(), server.close(resolve))),
  };
}
