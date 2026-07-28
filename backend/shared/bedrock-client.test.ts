import { describe, expect, it } from 'vitest';

import {
  BEDROCK_BACKOFF_BASE_MS,
  BEDROCK_BACKOFF_MAX_MS,
  BEDROCK_TIMEOUT_MS,
  BedrockInvocationError,
  BedrockTimeoutError,
  type BedrockDeps,
  invokeBedrock,
} from './bedrock-client';

/** Respuesta buferizada tipica del modelo (Anthropic Messages en Bedrock). */
function modelBody(text: string): string {
  return JSON.stringify({ content: [{ type: 'text', text }] });
}

interface Harness {
  deps: Partial<BedrockDeps>;
  payloads: string[];
  timeouts: number[];
  sleeps: number[];
  aborted: boolean[];
}

/**
 * Transporte falso: `outcomes` describe el resultado de cada intento. Ningun test
 * toca AWS ni temporizadores reales; el reloj de expiracion tambien es inyectado.
 */
function harness(outcomes: readonly (string | Error)[], random = 1): Harness {
  const payloads: string[] = [];
  const timeouts: number[] = [];
  const sleeps: number[] = [];
  const aborted: boolean[] = [];

  const deps: Partial<BedrockDeps> = {
    send: (payload, signal) => {
      const index = payloads.length;
      payloads.push(payload);
      const outcome = outcomes[index];

      if (outcome instanceof BedrockTimeoutError) {
        // El intento nunca responde: gana el reloj y el cliente debe abortarlo.
        return new Promise<string>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            aborted.push(true);
            reject(outcome);
          });
        });
      }
      if (outcome instanceof Error) return Promise.reject(outcome);

      return Promise.resolve(outcome ?? '');
    },
    startTimeout: (ms) => {
      timeouts.push(ms);
      const expires = outcomes[timeouts.length - 1] instanceof BedrockTimeoutError;

      return {
        expired: expires
          ? Promise.reject(new BedrockTimeoutError(ms))
          : new Promise<never>(() => undefined),
        cancel: () => undefined,
      };
    },
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    random: () => random,
  };

  return { deps, payloads, timeouts, sleeps, aborted };
}

function throttling(): Error {
  return Object.assign(new Error('Rate exceeded'), { name: 'ThrottlingException' });
}

describe('invokeBedrock', () => {
  it('devuelve el texto crudo del modelo en el primer intento', async () => {
    const h = harness([modelBody('{"dialogue":"Hola"}')]);

    await expect(invokeBedrock('prompt', 512, 0.4, h.deps)).resolves.toBe('{"dialogue":"Hola"}');
    expect(h.payloads).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
    expect(h.timeouts).toEqual([BEDROCK_TIMEOUT_MS]);
  });

  it('envia el payload buferizado con maxTokens y temperature por defecto', async () => {
    const h = harness([modelBody('ok')]);

    await invokeBedrock('mi prompt', undefined, undefined, h.deps);

    expect(JSON.parse(h.payloads[0] ?? '')).toEqual({
      anthropic_version: 'bedrock-2023-05-31',
      max_tokens: 512,
      temperature: 0.4,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'mi prompt' }] }],
    });
  });

  it('devuelve el body crudo cuando la respuesta no tiene bloques de texto', async () => {
    const h = harness(['no soy json']);

    await expect(invokeBedrock('prompt', 512, 0.4, h.deps)).resolves.toBe('no soy json');
  });

  it('reintenta una vez con el mismo payload tras expirar a los 10 s', async () => {
    const h = harness([new BedrockTimeoutError(BEDROCK_TIMEOUT_MS), modelBody('segunda')]);

    await expect(invokeBedrock('prompt', 512, 0.4, h.deps)).resolves.toBe('segunda');
    expect(h.payloads).toHaveLength(2);
    expect(h.payloads[0]).toBe(h.payloads[1]);
    expect(h.timeouts).toEqual([BEDROCK_TIMEOUT_MS, BEDROCK_TIMEOUT_MS]);
    expect(h.aborted).toEqual([true]);
    expect(h.sleeps).toEqual([]); // la expiracion no anade backoff
  });

  it('falla con reason timeout cuando el segundo intento tambien expira', async () => {
    const h = harness([
      new BedrockTimeoutError(BEDROCK_TIMEOUT_MS),
      new BedrockTimeoutError(BEDROCK_TIMEOUT_MS),
    ]);

    const error = await invokeBedrock('prompt', 512, 0.4, h.deps).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BedrockInvocationError);
    expect((error as BedrockInvocationError).reason).toBe('timeout');
    expect((error as BedrockInvocationError).attempts).toBe(2);
    expect(h.payloads).toHaveLength(2);
  });

  it('reintenta el throttling con backoff exponencial y full jitter', async () => {
    const full = harness([throttling(), modelBody('tras backoff')]);

    await expect(invokeBedrock('prompt', 512, 0.4, full.deps)).resolves.toBe('tras backoff');
    expect(full.sleeps).toEqual([BEDROCK_BACKOFF_BASE_MS]);

    // Full jitter: la espera es uniforme en [0, base] y nunca excede el techo.
    const jittered = harness([throttling(), modelBody('ok')], 0.25);
    await invokeBedrock('prompt', 512, 0.4, jittered.deps);
    expect(jittered.sleeps).toEqual([BEDROCK_BACKOFF_BASE_MS * 0.25]);
    expect(jittered.sleeps[0]).toBeLessThanOrEqual(BEDROCK_BACKOFF_MAX_MS);
  });

  it('reintenta un 429 sin ThrottlingException y falla con reason throttling al segundo', async () => {
    const status429 = Object.assign(new Error('Too many requests'), {
      $metadata: { httpStatusCode: 429 },
    });
    const h = harness([status429, throttling()]);

    const error = await invokeBedrock('prompt', 512, 0.4, h.deps).catch((e: unknown) => e);

    expect((error as BedrockInvocationError).reason).toBe('throttling');
    expect(h.payloads).toHaveLength(2);
    expect(h.sleeps).toEqual([BEDROCK_BACKOFF_BASE_MS]);
  });

  it('no reintenta un error que no es throttling ni expiracion', async () => {
    const denied = Object.assign(new Error('not authorized'), { name: 'AccessDeniedException' });
    const h = harness([denied, modelBody('nunca se pide')]);

    const error = await invokeBedrock('prompt', 512, 0.4, h.deps).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BedrockInvocationError);
    expect((error as BedrockInvocationError).reason).toBe('invocation_error');
    expect((error as BedrockInvocationError).attempts).toBe(1);
    expect((error as BedrockInvocationError).originalError).toBe(denied);
    expect(h.payloads).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });
});
