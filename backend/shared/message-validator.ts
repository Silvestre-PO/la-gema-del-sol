/**
 * Frontera de seguridad del servidor para el input del jugador.
 *
 * El limite de 280 caracteres del frontend es solo una ayuda de UX: una peticion
 * forjada con curl puede enviar cualquier cosa. Por eso toda entrada se revalida
 * aqui antes de cualquier invocacion a Bedrock (Requisitos 4.7, 22.2).
 *
 * Medicion de longitud: se cuentan unidades de codigo UTF-16 (`String.prototype.length`),
 * no code points Unicode. Es la misma unidad que aplica el atributo `maxlength` del
 * campo de texto del frontend y la que mostrara su contador, de modo que servidor y
 * cliente coinciden exactamente. Un emoji fuera del BMP cuenta como 2 y un caracter
 * con marca combinante cuenta como 2; contar code points daria numeros distintos a los
 * que ve el jugador.
 */

/** Longitud maxima del mensaje tras el trim, en unidades de codigo UTF-16. */
export const MAX_MESSAGE_LENGTH = 280;

/** Longitud minima del mensaje tras el trim. */
export const MIN_MESSAGE_LENGTH = 1;

/** Tamano maximo del body crudo de la peticion, en bytes UTF-8 (4 KB). */
export const MAX_BODY_BYTES = 4096;

/**
 * Motivos de rechazo: cadenas cortas y estables, pensadas para logging y para
 * mapear a un HTTP 400. El texto que ve el jugador es responsabilidad del frontend.
 */
export type MessageRejectionReason =
  | 'not_a_string'
  | 'empty_message'
  | 'message_too_long';

export type BodyRejectionReason = 'body_missing' | 'body_too_large';

export type MessageValidation =
  | { ok: true; message: string }
  | { ok: false; reason: MessageRejectionReason };

export type BodyValidation = { ok: true } | { ok: false; reason: BodyRejectionReason };

/**
 * Guarda de tamano del body crudo. DEBE ejecutarse ANTES de `JSON.parse`: parsear
 * un body enorme es precisamente el coste (CPU y memoria del Lambda) que se evita.
 * Se mide en bytes UTF-8 porque es lo que realmente viaja por la red, no en caracteres.
 */
export function validateBodySize(rawBody: string | null | undefined): BodyValidation {
  if (typeof rawBody !== 'string' || rawBody.length === 0) {
    return { ok: false, reason: 'body_missing' };
  }

  const bytes = Buffer.byteLength(rawBody, 'utf8');
  if (bytes > MAX_BODY_BYTES) {
    return { ok: false, reason: 'body_too_large' };
  }

  return { ok: true };
}

/**
 * Valida el mensaje del jugador. El parametro es `unknown` a proposito: llega de un
 * body HTTP ya parseado y puede ser de cualquier tipo (null, numero, objeto, array).
 *
 * Se recorta primero y luego se mide: acepta si y solo si la longitud tras el trim
 * esta entre 1 y 280 inclusive. El mensaje devuelto es la version recortada, que es
 * la unica que debe llegar al constructor de prompts.
 */
export function validateMessage(raw: unknown): MessageValidation {
  if (typeof raw !== 'string') {
    return { ok: false, reason: 'not_a_string' };
  }

  const message = raw.trim();

  if (message.length < MIN_MESSAGE_LENGTH) {
    return { ok: false, reason: 'empty_message' };
  }

  if (message.length > MAX_MESSAGE_LENGTH) {
    return { ok: false, reason: 'message_too_long' };
  }

  return { ok: true, message };
}
