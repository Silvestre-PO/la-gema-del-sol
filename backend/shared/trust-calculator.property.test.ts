import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { arbSanitizedTrustDelta, arbTrust, arbTrustChange, arbValidTrust } from '@shared/test/arbitraries';

import { MAX_TRUST, MIN_TRUST, applyTrustChange } from './trust-calculator';

/** Valor contratado, calculado sin imitar el control de flujo de la implementacion. */
function clampToTrustRange(value: number): number {
  return Math.min(MAX_TRUST, Math.max(MIN_TRUST, value));
}

/** Invariante estructural del resultado: finito, dentro de rango y nunca -0. */
function expectValidTrust(result: number): void {
  expect(Number.isFinite(result)).toBe(true);
  expect(result).toBeGreaterThanOrEqual(MIN_TRUST);
  expect(result).toBeLessThanOrEqual(MAX_TRUST);
  expect(Object.is(result, -0)).toBe(false);
}

/**
 * Deltas fuera del rango saneado [-15, +15]. Con `currentTrust` en [20, 60] y
 * |delta| >= 16, el resultado correcto SIEMPRE difiere del que produciria un
 * segundo clamp del delta, asi que el test distingue ambas implementaciones.
 */
const arbUnsanitizedDelta: fc.Arbitrary<number> = fc.oneof(
  fc.integer({ min: 16, max: 40 }),
  fc.integer({ min: -40, max: -16 }),
);

/** Delta re-acotado a [-15, +15]: lo que NO debe hacer el trust-calculator. */
function reClampedDelta(delta: number): number {
  return Math.min(15, Math.max(-15, delta));
}

// Feature: la-gema-del-sol, Property 4: Trust Application — Result Clamped to [0, 100]
// **Validates: Requirements 7.2**
describe('Property 4: Trust Application — Result Clamped to [0, 100]', () => {
  it('produce exactamente clamp(currentTrust + delta, 0, 100) sin re-acotar el delta', () => {
    // Dominio disenado: Confianza valida x delta ya saneado.
    fc.assert(
      fc.property(arbValidTrust, arbSanitizedTrustDelta, (currentTrust, delta) => {
        const result = applyTrustChange(currentTrust, delta);

        expectValidTrust(result);
        expect(result).toBe(clampToTrustRange(currentTrust + delta));

        // Cobertura determinista de los bordes: en los extremos el delta satura
        // en vez de desbordar, para cualquier magnitud generada.
        const magnitude = Math.abs(delta);
        expect(applyTrustChange(MIN_TRUST, -magnitude)).toBe(MIN_TRUST);
        expect(applyTrustChange(MAX_TRUST, magnitude)).toBe(MAX_TRUST);
        expect(applyTrustChange(MIN_TRUST, magnitude)).toBe(clampToTrustRange(MIN_TRUST + magnitude));
        expect(applyTrustChange(MAX_TRUST, -magnitude)).toBe(clampToTrustRange(MAX_TRUST - magnitude));
      }),
    );

    // El delta NO se re-acota a [-15, +15]: ese clamp es exclusivo de
    // response-parser.ts. Con deltas fuera de ese rango el resultado refleja el
    // delta completo, sujeto solo al clamp del resultado.
    fc.assert(
      fc.property(fc.integer({ min: 20, max: 60 }), arbUnsanitizedDelta, (currentTrust, delta) => {
        const result = applyTrustChange(currentTrust, delta);
        const truncated = clampToTrustRange(currentTrust + reClampedDelta(delta));

        expectValidTrust(result);
        expect(result).toBe(clampToTrustRange(currentTrust + delta));
        expect(result).not.toBe(truncated);
      }),
    );

    // Caso concreto de la especificacion: 50 + 40 = 90, nunca 65.
    expect(applyTrustChange(50, 40)).toBe(90);

    // Robustez: Confianza fuera de rango o no finita y delta adversario (NaN,
    // +-Infinity, -0) degradan a un valor valido, nunca a NaN ni a -0.
    fc.assert(
      fc.property(fc.oneof(arbTrust, arbTrustChange), arbTrustChange, (currentTrust, delta) => {
        expectValidTrust(applyTrustChange(currentTrust, delta));
      }),
    );
  });
});
