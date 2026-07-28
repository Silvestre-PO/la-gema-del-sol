/**
 * Aplicacion de la Confianza de un NPC (Requisito 7.2).
 *
 * Este modulo tiene UN solo invariante: la Confianza resultante queda siempre
 * dentro de [0, 100].
 *
 * El delta llega YA SANEADO: `response-parser.ts` es el unico lugar donde
 * `trust_change` se convierte a entero y se acota a [-15, +15] (Property 5).
 * NO se vuelve a acotar aqui: un segundo clamp del delta duplicaria el mismo
 * invariante en dos modulos y haria imposible saber quien lo garantiza.
 * Si hace falta cambiar el rango del delta, se cambia en el parser.
 *
 * Funcion pura, sin I/O.
 */

/** Cota inferior de la Confianza de un NPC. */
export const MIN_TRUST = 0;

/** Cota superior de la Confianza de un NPC. */
export const MAX_TRUST = 100;

/**
 * Devuelve `clamp(currentTrust + sanitizedDelta, 0, 100)`.
 *
 * Garantia: el resultado es siempre un numero finito dentro de [0, 100], nunca
 * `NaN` ni `-0`, incluso si `currentTrust` llega fuera de rango o no finito
 * (por ejemplo, un item de DynamoDB corrupto). Un `currentTrust` no finito se
 * trata como 0 y un delta no finito como 0, de modo que la Confianza degrada a
 * un valor valido en vez de propagar `NaN` al Estado_Juego.
 *
 * El contrato del llamador es pasar `currentTrust` en [0, 100] y un delta ya
 * saneado en [-15, +15]; el clamp del resultado cubre el resto por defensa.
 */
export function applyTrustChange(currentTrust: number, sanitizedDelta: number): number {
  const base = Number.isFinite(currentTrust) ? currentTrust : MIN_TRUST;
  const delta = Number.isFinite(sanitizedDelta) ? sanitizedDelta : 0;

  const next = base + delta;

  // Las comparaciones con <= / >= normalizan tambien -0 a 0 y cualquier valor
  // fuera de rango heredado de un estado inconsistente.
  if (next <= MIN_TRUST) return MIN_TRUST;
  if (next >= MAX_TRUST) return MAX_TRUST;
  return next;
}
