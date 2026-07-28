import type { NpcId, NpcMood } from '@shared/types/npc-action';

/**
 * Textos EN PERSONAJE que el Backend usa cuando no hay respuesta del Motor_IA
 * (Requisitos 10.3, 19.1) y cuando la Accion_Terminal se fuerza sin inferencia
 * (Requisitos 11.1, 11.2, 11.3).
 *
 * Son texto estatico, igual que los bloques 1-6 de los prompts: nada aqui se deriva del
 * input del jugador ni de la salida del modelo. El jugador nunca ve un error tecnico, un
 * "timeout" ni un stack: ve al habitante hablando con su propia voz.
 */

/**
 * Doble fallo del Motor_IA (expiracion o throttling tras los 2 intentos). La frase debe
 * sonar a "no te he entendido" dicho por ese personaje, sin insinuar fallo de sistema.
 * Acompana siempre action "none", trust_change 0 y ninguna mutacion del Estado_Juego.
 */
export const FALLBACK_RESPONSES: Record<NpcId, string> = Object.freeze({
  marin: 'Hmm... no logré entender eso. ¿Quieres comprar algo o solo paseas?',
  aldor: '¡Habla claro, forastero! No tengo tiempo para acertijos.',
  kaelen: 'Tus palabras se pierden en las sombras... Intenta de nuevo, buscador.',
});

/**
 * Limite del NPC alcanzado: la Accion_Terminal se ejecuta SIN invocar al Motor_IA
 * (Requisitos 22.6, 22.7), asi que el dialogo tambien tiene que salir de aqui.
 * Marin cierra la tienda, Aldor ataca y Kaelen niega la Gema.
 */
export const LIMIT_RESPONSES: Record<NpcId, string> = Object.freeze({
  marin: 'Se me acabó la paciencia contigo, aventurero. Sal de mi tienda y no vuelvas.',
  aldor: '¡Basta! Has agotado mi última brizna de paciencia, y ahora pruebas mi acero.',
  kaelen: 'Tres veces erraste ante el enigma. No eres digno de la Gema del Sol.',
});

/**
 * Humor que acompana a la Accion_Terminal forzada. Es dato estatico porque no hay
 * inferencia de la que sacarlo: el limite se resuelve sin llamar al Motor_IA.
 */
export const LIMIT_MOODS: Record<NpcId, NpcMood> = Object.freeze({
  marin: 'annoyed',
  aldor: 'angry',
  kaelen: 'annoyed',
});

/**
 * Razon de derrota que acompana a la Accion_Terminal forzada, guardada en
 * `loseReason` del Estado_Juego para la Pantalla_Derrota (Requisitos 9.2, 9.3).
 * Marin no aparece: su `refuse_sale` por limite deja `gameStatus` en "playing".
 */
export const LIMIT_LOSE_REASONS: Record<'aldor' | 'kaelen', string> = Object.freeze({
  aldor: 'El Guardia Aldor agotó su paciencia y te expulsó del pueblo por la fuerza.',
  kaelen: 'El Sabio Kaelen te consideró indigno tras tres respuestas erradas.',
});
