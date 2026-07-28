import type { NpcActionType, NpcId } from '@shared/types/npc-action';

import { LIMIT_LOSE_REASONS } from '../prompts/fallback-responses';
import type { ValidatedParams } from './param-validator';

/**
 * Params de la Accion_Terminal forzada por el limite del NPC (Requisitos 11.1, 11.2, 11.3).
 *
 * Estos params NO vienen del Motor_IA: la accion se fuerza sin inferencia, asi que no hay
 * nada que validar y se construyen aqui como `ValidatedParams` ya estrechados. La razon
 * de derrota es texto estatico de `prompts/fallback-responses`, que es lo que acaba en
 * `loseReason` del Estado_Juego para la Pantalla_Derrota.
 *
 * Cualquier accion distinta de las tres forzables degrada a `none`, de modo que un
 * limitador mal configurado no puede colar una accion arbitraria sin validar.
 */
export function forcedParams(npcId: NpcId, action: NpcActionType): ValidatedParams {
  switch (action) {
    case 'refuse_sale':
      return { action: 'refuse_sale' };

    case 'attack_player':
      return { action: 'attack_player', reason: LIMIT_LOSE_REASONS.aldor };

    case 'refuse':
      return npcId === 'kaelen'
        ? { action: 'refuse', reason: LIMIT_LOSE_REASONS.kaelen }
        : { action: 'refuse' };

    default:
      return { action: 'none' };
  }
}
