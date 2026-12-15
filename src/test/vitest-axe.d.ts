import 'vitest';
import type { AxeMatchers } from 'vitest-axe/matchers';

// O vitest-axe 0.1 declara os matchers no namespace antigo `Vi`; aqui eles vão para o `vitest`.
declare module 'vitest' {
  /* eslint-disable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars */
  interface Assertion<T> extends AxeMatchers {}
  interface AsymmetricMatchersContaining extends AxeMatchers {}
  /* eslint-enable @typescript-eslint/no-empty-object-type, @typescript-eslint/no-unused-vars */
}
