import { PLAYER_INPUT_END, PLAYER_INPUT_START } from '../prompts/base-prompt';

/**
 * Saneado del texto no confiable que entra en el prompt (Requisitos 22.3, 22.4).
 *
 * Se aplica a TODO lo que no es plantilla: el mensaje actual del jugador, el historial
 * (que contiene mensajes suyos de turnos anteriores), el gossip y los textos guardados
 * en el estado. Asi ninguna cadena de origen no confiable puede cerrar la region
 * delimitada antes de tiempo ni abrir una falsa.
 */

const DELIMITER_TOKENS: readonly string[] = [PLAYER_INPUT_START, PLAYER_INPUT_END];

/**
 * Elimina todas las apariciones de los dos delimitadores.
 *
 * Se repite hasta punto fijo a proposito: borrar un token puede unir sus vecinos y
 * formar uno nuevo (`<<<PLAYER_<<<PLAYER_INPUT>>>INPUT>>>` colapsaria en un delimitador
 * valido con una sola pasada). El bucle termina porque cada iteracion acorta la cadena.
 */
export function stripDelimiters(text: string): string {
  let current = text;

  for (;;) {
    const next = DELIMITER_TOKENS.reduce((acc, token) => acc.split(token).join(''), current);
    if (next === current) return current;
    current = next;
  }
}

/**
 * Colapsa cualquier espacio en blanco (saltos de linea incluidos) en un solo espacio.
 *
 * Los bloques de historial y gossip son una linea por entrada: sin esto, un mensaje del
 * jugador con saltos de linea podria simular lineas o encabezados propios del prompt.
 */
export function toSingleLine(text: string): string {
  return stripDelimiters(text).replace(/\s+/gu, ' ').trim();
}
