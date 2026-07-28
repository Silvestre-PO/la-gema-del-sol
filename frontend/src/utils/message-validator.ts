/**
 * Validador de mensajes del jugador — lado cliente.
 *
 * Replica la verificación de longitud 1..280 tras trim del servidor como ayuda
 * de UX (contador de caracteres en vivo, botón de envío deshabilitado, etc.).
 *
 * ⚠️  ESTO NO ES UNA FRONTERA DE SEGURIDAD. El servidor re-valida todo input
 * en `backend/shared/message-validator.ts` antes de invocar Bedrock. Un atacante
 * con curl puede saltarse esta función sin consecuencias para el estado del juego.
 *
 * La longitud se mide en unidades de código UTF-16 (`String.prototype.length`),
 * igual que el atributo `maxlength` del input y que el validador del servidor,
 * garantizando que el contador visual coincide con el límite real.
 *
 * @module message-validator
 * @requirements 4.2, 4.7
 */

/** Longitud máxima del mensaje tras el trim, en unidades de código UTF-16. */
export const MAX_MESSAGE_LENGTH = 280;

/** Longitud mínima del mensaje tras el trim. */
export const MIN_MESSAGE_LENGTH = 1;

export interface ClientMessageValidation {
  /** Si el mensaje es válido para envío (1..280 caracteres tras trim). */
  valid: boolean;
  /** Texto recortado (trim aplicado). */
  trimmed: string;
  /** Cantidad de caracteres del texto recortado (UTF-16 code units). */
  charCount: number;
}

/**
 * Valida el mensaje del jugador para la interfaz de diálogo.
 *
 * Retorna siempre un resultado (nunca lanza). El campo `charCount` permite
 * alimentar un contador de caracteres en vivo sin re-calcular por separado.
 *
 * **No es frontera de seguridad** — el servidor re-valida todo en
 * `backend/shared/message-validator.ts`.
 */
export function validateClientMessage(raw: string): ClientMessageValidation {
  const trimmed = raw.trim();
  const charCount = trimmed.length;
  const valid = charCount >= MIN_MESSAGE_LENGTH && charCount <= MAX_MESSAGE_LENGTH;

  return { valid, trimmed, charCount };
}
