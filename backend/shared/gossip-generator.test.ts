import { describe, expect, it } from 'vitest';

import { GOSSIP_TEMPLATES } from '@shared/types/agent-message';

import { generateGossip } from './gossip-generator';

const TS = 1_700_000_000_000;

describe('generateGossip', () => {
  it('emite un mensaje de Marin a Aldor con la plantilla determinista', () => {
    expect(generateGossip('marin', 'sell_item', TS)).toEqual([
      {
        sourceNpc: 'marin',
        targetNpc: 'aldor',
        content: GOSSIP_TEMPLATES.sell_item,
        action: 'sell_item',
        timestamp: TS,
        delivered: false,
      },
    ]);
  });

  it('emite un mensaje de Aldor a Marin', () => {
    const [message] = generateGossip('aldor', 'accept_bribe', TS);
    expect(message).toMatchObject({ sourceNpc: 'aldor', targetNpc: 'marin', delivered: false });
  });

  it('cubre los seis disparadores de gossip con exactamente un mensaje', () => {
    const marinTriggers = ['sell_item', 'give_free', 'discount', 'refuse_sale'] as const;
    const aldorTriggers = ['open_gate', 'accept_bribe'] as const;

    for (const action of marinTriggers) {
      expect(generateGossip('marin', action, TS)).toHaveLength(1);
    }
    for (const action of aldorTriggers) {
      expect(generateGossip('aldor', action, TS)).toHaveLength(1);
    }
  });

  it('devuelve un array vacio cuando la plantilla es null', () => {
    for (const action of ['attack_player', 'refuse', 'give_gem', 'none'] as const) {
      expect(generateGossip('aldor', action, TS)).toEqual([]);
    }
  });

  it('Kaelen nunca envia gossip y nunca es destino', () => {
    for (const action of ['ask_riddle', 'give_hint', 'give_gem', 'refuse', 'none'] as const) {
      expect(generateGossip('kaelen', action, TS)).toEqual([]);
    }

    const allTargets = [
      ...generateGossip('marin', 'sell_item', TS),
      ...generateGossip('aldor', 'open_gate', TS),
    ].map((message) => message.targetNpc);
    expect(allTargets).not.toContain('kaelen');
  });

  it('usa el timestamp inyectado en lugar de un reloj interno', () => {
    const [first] = generateGossip('marin', 'discount', 1);
    const [second] = generateGossip('marin', 'discount', 2);
    expect(first?.timestamp).toBe(1);
    expect(second?.timestamp).toBe(2);
  });
});
