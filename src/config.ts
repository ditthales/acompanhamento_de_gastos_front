import { z } from '@/lib/zod';

const apiUrl = z
  .string()
  .trim()
  .refine((value) => value.startsWith('/') || URL.canParse(value), {
    message: 'precisa ser uma URL absoluta (https://api.exemplo.com) ou um caminho (/)',
  });

const envSchema = z
  .object({
    VITE_API_URL: apiUrl.optional(),
    VITE_USE_MOCKS: z.enum(['true', 'false']).optional(),
  })
  .refine((env) => env.VITE_USE_MOCKS === 'true' || env.VITE_API_URL, {
    message: 'é obrigatória quando VITE_USE_MOCKS não é "true"',
    path: ['VITE_API_URL'],
  });

export interface AppConfig {
  /** Base da API sem barra no final. `''` = mesma origem do app. */
  apiUrl: string;
  /** MSW ligado no navegador (desenvolvimento sem backend). */
  useMocks: boolean;
}

export class ConfigError extends Error {
  override name = 'ConfigError';
}

/** Valida as variáveis `VITE_*` e falha com uma mensagem que lista todos os problemas. */
export function parseConfig(env: Record<string, unknown>): AppConfig {
  const raw = {
    VITE_API_URL: emptyToUndefined(env.VITE_API_URL),
    VITE_USE_MOCKS: emptyToUndefined(env.VITE_USE_MOCKS),
  };
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `- ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    throw new ConfigError(`Configuração inválida (veja o .env.example):\n${problems}`);
  }
  return {
    apiUrl: (result.data.VITE_API_URL ?? '').replace(/\/+$/, ''),
    useMocks: result.data.VITE_USE_MOCKS === 'true',
  };
}

function emptyToUndefined(value: unknown): unknown {
  return value === '' ? undefined : value;
}

export const config: AppConfig = parseConfig(import.meta.env);
