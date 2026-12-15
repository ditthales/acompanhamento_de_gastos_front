import { http, HttpResponse, type RequestHandler } from 'msw';
import { config } from '@/config';

/** URL completa de um caminho da API, como o cliente (FE-002) monta. */
export const apiUrl = (path: string) => `${config.apiUrl}${path}`;

/** Token que o refresh mockado devolve. */
export const MOCK_ACCESS_TOKEN = 'mock-access-token';

/** `POST /v1/auth/refresh` (BE-013): exige `X-Requested-With: fetch`, como o backend. */
export const authHandlers: RequestHandler[] = [
  http.post(apiUrl('/v1/auth/refresh'), ({ request }) => {
    if (request.headers.get('X-Requested-With') !== 'fetch') {
      return HttpResponse.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Alguns campos são inválidos.',
            details: [{ issue: 'missing X-Requested-With' }],
            request_id: 'mock',
          },
        },
        { status: 400 },
      );
    }
    return HttpResponse.json({
      access_token: MOCK_ACCESS_TOKEN,
      token_type: 'Bearer',
      expires_in: 900,
    });
  }),
];

/** Handlers da API mockada, compartilhados pelo navegador e pelos testes. O FE-007 completa. */
export const handlers: RequestHandler[] = [...authHandlers];
