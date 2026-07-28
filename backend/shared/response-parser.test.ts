import { describe, expect, it } from 'vitest';

import { parseNpcResponse } from './response-parser';

const wellFormed = JSON.stringify({
  dialogue: 'Buen trato, aventurero.',
  action: 'sell_item',
  params: { cost: 8 },
  mood: 'pleased',
  trust_change: 5,
  memory: 'Compro la antorcha',
});

describe('parseNpcResponse', () => {
  it('parsea una respuesta bien formada sin alterar los campos validos', () => {
    expect(parseNpcResponse(wellFormed)).toEqual({
      dialogue: 'Buen trato, aventurero.',
      action: 'sell_item',
      params: { cost: 8 },
      mood: 'pleased',
      trust_change: 5,
      memory: 'Compro la antorcha',
    });
  });

  it('extrae el JSON cuando el modelo lo envuelve en prosa o vallas markdown', () => {
    const fenced = '```json\n' + wellFormed + '\n```';
    expect(parseNpcResponse(fenced).action).toBe('sell_item');
    expect(parseNpcResponse(`Claro: ${wellFormed} espero que sirva`).action).toBe('sell_item');
  });

  it('devuelve el fallback con el raw como dialogue cuando el JSON es irrecuperable', () => {
    for (const raw of ['', '   ', 'null', '[]', '{"dialogue":"trunc","action":"none",']) {
      expect(parseNpcResponse(raw)).toEqual({
        dialogue: raw,
        action: 'none',
        params: {},
        mood: 'neutral',
        trust_change: 0,
        memory: '',
      });
    }
  });

  it('recorta el dialogue a 280 caracteres, tambien en el fallback', () => {
    const long = 'y'.repeat(600);
    expect(parseNpcResponse(long).dialogue).toBe('y'.repeat(280));
    expect(parseNpcResponse(JSON.stringify({ dialogue: long })).dialogue).toBe('y'.repeat(280));
  });

  it('rellena defaults por campo sin descartar los campos validos', () => {
    const partial = JSON.stringify({
      action: 'hackear_todo',
      mood: 'furious',
      params: [1, 2],
      memory: 42,
      trust_change: 3,
    });
    const parsed = parseNpcResponse(partial);

    expect(parsed.action).toBe('none');
    expect(parsed.mood).toBe('neutral');
    expect(parsed.params).toEqual({});
    expect(parsed.memory).toBe('');
    expect(parsed.trust_change).toBe(3);
    expect(parsed.dialogue).toBe(partial);
  });

  it('normaliza trust_change a un entero en [-15, +15]', () => {
    const trust = (value: unknown): number =>
      parseNpcResponse(JSON.stringify({ trust_change: value })).trust_change;

    expect(trust(999)).toBe(15);
    expect(trust(-999)).toBe(-15);
    expect(trust('7.9')).toBe(7); // truncado hacia cero
    expect(trust(-7.9)).toBe(-7);
    expect(trust('abc')).toBe(0);
    expect(trust(null)).toBe(0);
    expect(trust(1e999)).toBe(0); // Infinity tras JSON.stringify
  });
});
