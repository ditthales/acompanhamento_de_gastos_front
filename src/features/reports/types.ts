/** Tipos gerados do `openapi.json` do backend (`npm run api:types`, #43). */
import type { components } from '@/api/types';

/** `GET {ws}/reports/cycles` (BE-161). */
export type CycleComparison = components['schemas']['CycleComparison'];
export type ComparedCycle = CycleComparison['cycles'][number];
export type ComparedCategory = CycleComparison['categories'][number];
