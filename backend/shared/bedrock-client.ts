import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';

/**
 * Envoltura de invocacion del Motor_IA (Requisitos 10.2, 10.3, 21.6).
 *
 * Inferencia BUFERIZADA con `InvokeModel`: la respuesta completa se necesita antes de
 * validar accion, params y trust_change, asi que aqui no hay streaming. La latencia
 * percibida se mitiga en el frontend (Efecto_Typewriter + "AI THINKING...").
 *
 * Devuelve el TEXTO CRUDO del modelo. El parseo, el saneado y los fallbacks de JSON
 * viven en `response-parser.ts`; el fallback en personaje ante un fallo total lo aplica
 * la Lambda `handle-message`, que es tambien quien loguea con `sessionId`/`npcId`.
 */

/** Expiracion por intento (Requisito 10.2). */
export const BEDROCK_TIMEOUT_MS = 10_000;

/** Un solo reintento: 2 intentos como maximo en total (Requisitos 10.2, 10.3). */
export const BEDROCK_MAX_ATTEMPTS = 2;

/** Base del backoff exponencial con full jitter para throttling. */
export const BEDROCK_BACKOFF_BASE_MS = 200;

/** Techo del backoff: 2 x 10 s + 0,4 s cabe de sobra en el timeout del Lambda. */
export const BEDROCK_BACKOFF_MAX_MS = 400;

const DEFAULT_MODEL_ID = 'anthropic.claude-3-5-sonnet-20241022-v2:0';
const DEFAULT_REGION = 'us-east-1';
const ANTHROPIC_VERSION = 'bedrock-2023-05-31';

/** Motivo de fallo tras agotar los intentos, para el log estructurado del llamador. */
export type BedrockFailureReason = 'timeout' | 'throttling' | 'invocation_error';

export class BedrockInvocationError extends Error {
  constructor(
    readonly reason: BedrockFailureReason,
    readonly attempts: number,
    readonly originalError: unknown,
  ) {
    super(`Bedrock invocation failed (${reason}) after ${attempts} attempt(s)`);
    this.name = 'BedrockInvocationError';
  }
}

/** Expiracion de un intento. Se exporta para poder simular el reloj en los tests. */
export class BedrockTimeoutError extends Error {
  constructor(ms: number) {
    super(`Bedrock invocation exceeded ${ms} ms`);
    this.name = 'BedrockTimeoutError';
  }
}

/** Dependencias inyectables: reloj, backoff y transporte se sustituyen en los tests. */
export interface BedrockDeps {
  /** Envia el payload JSON y devuelve el body crudo de la respuesta. */
  send: (payload: string, signal: AbortSignal) => Promise<string>;
  /** Arranca el reloj de expiracion; `cancel` libera el temporizador. */
  startTimeout: (ms: number) => { expired: Promise<never>; cancel: () => void };
  sleep: (ms: number) => Promise<void>;
  random: () => number;
}

export async function invokeBedrock(
  prompt: string,
  maxTokens = 512,
  temperature = 0.4,
  overrides: Partial<BedrockDeps> = {},
): Promise<string> {
  const deps: BedrockDeps = { ...defaultDeps, ...overrides };
  const payload = buildPayload(prompt, maxTokens, temperature);

  for (let attempt = 1; ; attempt += 1) {
    try {
      return extractText(await sendOnce(payload, deps));
    } catch (error) {
      const throttled = isThrottling(error);
      const timedOut = error instanceof BedrockTimeoutError;

      // Solo expiracion y throttling se reintentan; el resto falla al primer intento.
      if (attempt >= BEDROCK_MAX_ATTEMPTS || !(throttled || timedOut)) {
        throw new BedrockInvocationError(
          timedOut ? 'timeout' : throttled ? 'throttling' : 'invocation_error',
          attempt,
          error,
        );
      }

      // Mismo payload en el reintento. La expiracion ya consumio 10 s: no se espera mas.
      if (throttled) await deps.sleep(backoffDelay(attempt, deps.random()));
    }
  }
}

/** Un intento: la peticion compite contra el reloj y se aborta si este gana. */
async function sendOnce(payload: string, deps: BedrockDeps): Promise<string> {
  const controller = new AbortController();
  const timeout = deps.startTimeout(BEDROCK_TIMEOUT_MS);

  try {
    return await Promise.race([deps.send(payload, controller.signal), timeout.expired]);
  } catch (error) {
    if (error instanceof BedrockTimeoutError) controller.abort();
    throw error;
  } finally {
    timeout.cancel();
  }
}

/** Full jitter: espera uniforme en [0, min(base x 2^n, techo)]. */
function backoffDelay(attempt: number, random: number): number {
  const ceiling = Math.min(BEDROCK_BACKOFF_BASE_MS * 2 ** (attempt - 1), BEDROCK_BACKOFF_MAX_MS);
  const factor = Number.isFinite(random) ? Math.min(Math.max(random, 0), 1) : 1;

  return Math.round(ceiling * factor);
}

/** El prompt viaja como unico turno de usuario; las reglas ya son texto estatico. */
function buildPayload(prompt: string, maxTokens: number, temperature: number): string {
  return JSON.stringify({
    anthropic_version: ANTHROPIC_VERSION,
    max_tokens: maxTokens,
    temperature,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
  });
}

/**
 * Concatena los bloques de texto de la respuesta. Un body inesperado se devuelve tal
 * cual: `response-parser` ya trata el texto no parseable como dialogue de fallback.
 */
function extractText(rawBody: string): string {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return rawBody;
  }

  const content = (parsed as { content?: unknown }).content;
  if (!Array.isArray(content)) return rawBody;

  const text = content
    .map((block) => (block as { text?: unknown }).text)
    .filter((value): value is string => typeof value === 'string')
    .join('');

  return text.length > 0 ? text : rawBody;
}

function isThrottling(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;

  const name = (error as { name?: unknown }).name;
  const status = (error as { $metadata?: { httpStatusCode?: unknown } }).$metadata?.httpStatusCode;

  return (
    status === 429 ||
    name === 'ThrottlingException' ||
    name === 'TooManyRequestsException' ||
    name === 'ServiceQuotaExceededException'
  );
}

let client: BedrockRuntimeClient | undefined;

/** Cliente perezoso y reutilizado entre invocaciones del mismo contenedor Lambda. */
function bedrockClient(): BedrockRuntimeClient {
  client ??= new BedrockRuntimeClient({
    region: process.env['BEDROCK_REGION'] ?? process.env['AWS_REGION'] ?? DEFAULT_REGION,
  });

  return client;
}

const defaultDeps: BedrockDeps = {
  send: async (payload, signal) => {
    const response = await bedrockClient().send(
      new InvokeModelCommand({
        modelId: process.env['BEDROCK_MODEL_ID'] ?? DEFAULT_MODEL_ID,
        contentType: 'application/json',
        accept: 'application/json',
        body: payload,
      }),
      { abortSignal: signal },
    );

    return new TextDecoder().decode(response.body);
  },
  startTimeout: (ms) => {
    let handle: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<never>((_resolve, reject) => {
      handle = setTimeout(() => reject(new BedrockTimeoutError(ms)), ms);
    });

    return { expired, cancel: () => clearTimeout(handle) };
  },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: Math.random,
};
