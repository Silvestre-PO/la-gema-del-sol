import type { NpcActionType, NpcId } from './npc-action';

export interface AgentMessage {
  sourceNpc: NpcId;
  targetNpc: NpcId;
  content: string;
  action: NpcActionType;
  timestamp: number;
  delivered: boolean;
}

/**
 * Evento de comunicacion inter-agente que viaja al frontend para el
 * `[AGENT COMM: origen -> destino]` (Requisito 20.5). Vive aqui, junto a la matriz, para
 * que el contrato HTTP y el estado persistido usen la misma forma.
 */
export interface GossipSentEvent {
  source: NpcId;
  target: NpcId;
}

/** Matriz de comunicacion entre agentes: quien puede enviar gossip a quien. */
export const GOSSIP_MATRIX = {
  marin: ['aldor'], // Marin le cuenta a Aldor
  aldor: ['marin'], // Aldor le cuenta a Marin
  kaelen: [], // Kaelen esta aislado en la mazmorra
} satisfies Record<NpcId, NpcId[]>;

// Plantillas de gossip deterministas (no requieren llamada al Motor_IA).
// Las entradas no nulas son exactamente los seis disparadores del Requisito 20.1:
// sell_item, give_free, discount, refuse_sale, open_gate, accept_bribe.
export const GOSSIP_TEMPLATES = {
  sell_item: 'El aventurero compró la antorcha. Tiene monedas y parece decidido.',
  give_free: 'Le regalé la antorcha al aventurero. Me contó algo que vale más que oro.',
  discount: 'Le hice descuento al aventurero. Es buen negociador, ten cuidado.',
  refuse_sale: 'Eché al aventurero de mi tienda. No es de fiar.',
  open_gate: 'Dejé pasar al aventurero. Parece que tiene un propósito legítimo.',
  accept_bribe: 'El aventurero me sobornó para pasar. Tiene recursos.',
  // attack_player queda en null a proposito: fija gameStatus="lost", la sesion termina
  // y el jugador ya no puede abrir un dialogo, asi que el mensaje nunca podria entregarse.
  attack_player: null,
  refuse: null, // Rechazo no terminal (Aldor): nada que valga la pena reportar
  ask_riddle: null, // Kaelen esta aislado: no emite gossip
  give_hint: null,
  give_gem: null, // Termina la sesion con victoria: no hay ventana de entrega
  none: null, // Sin accion, sin gossip
} as const satisfies Record<NpcActionType, string | null>;
