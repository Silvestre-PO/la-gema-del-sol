// El estado canonico inicial vive en produccion (`@shared/game/initial-state`) porque lo
// consumen las Lambdas y el frontend, no solo los tests. Este modulo solo lo reexporta
// para los tests que ya lo importaban desde aqui.

export {
  INITIAL_GOLD,
  INITIAL_TRUST,
  MARIN_INITIAL_PRICE,
  SESSION_TTL_SECONDS,
  createInitialGameState,
  createInitialNpcState,
} from '../game/initial-state';
