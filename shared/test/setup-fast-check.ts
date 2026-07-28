import fc from 'fast-check';

/**
 * Minimo global de iteraciones por propiedad. Cada test de propiedad hereda este
 * valor sin repetirlo; puede subirlo localmente, nunca bajarlo (Requisito 13.5).
 */
export const MIN_PROPERTY_RUNS = 100;

fc.configureGlobal({ numRuns: MIN_PROPERTY_RUNS });
