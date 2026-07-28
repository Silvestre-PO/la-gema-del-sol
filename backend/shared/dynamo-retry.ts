import type { NpcId } from '@shared/types/npc-action';

/**
 * Reintento con backoff exponencial y full jitter para las escrituras/lecturas de
 * DynamoDB (Requisito 12.7: reintentar una vez y, si el segundo intento falla,
 * propagar el error).
 *
 * El reloj se inyecta (`sleep`, `random`) para que el jitter sea testeable sin esperas
 * reales ni resultados aleatorios.
 */

/** Base del backoff en ms; el retardo real es `random() * base * 2^intento`. */
export const BASE_DELAY_MS = 200;

/** Un intento inicial + un reintento (Requisito 12.7). */
export const MAX_ATTEMPTS = 2;

export interface RetryOptions {
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  baseDelayMs?: number;
}

export interface OperationContext {
  operation: string;
  sessionId: string;
  npcId?: NpcId;
}

interface AwsErrorShape {
  name?: string;
  $metadata?: { httpStatusCode?: number };
  CancellationReasons?: Array<{ Code?: string }>;
}

const THROTTLING_NAMES = new Set([
  'ThrottlingException',
  'ThrottledException',
  'ProvisionedThroughputExceededException',
  'RequestLimitExceeded',
  'TransactionConflictException',
  'InternalServerError',
  'ServiceUnavailable',
]);

const THROTTLING_REASONS = new Set([
  'ThrottlingError',
  'ProvisionedThroughputExceeded',
  'TransactionConflict',
]);

function asAwsError(error: unknown): AwsErrorShape {
  return typeof error === 'object' && error !== null ? (error as AwsErrorShape) : {};
}

/**
 * Fallo de la condition expression. En `TransactWriteItems` no llega como
 * `ConditionalCheckFailedException` sino como `TransactionCanceledException` con el
 * motivo `ConditionalCheckFailed` en `CancellationReasons`.
 */
export function isConditionalCheckFailed(error: unknown): boolean {
  const awsError = asAwsError(error);
  if (awsError.name === 'ConditionalCheckFailedException') return true;
  return (awsError.CancellationReasons ?? []).some(
    (reason) => reason.Code === 'ConditionalCheckFailed',
  );
}

export function isThrottlingError(error: unknown): boolean {
  const awsError = asAwsError(error);
  if (awsError.name !== undefined && THROTTLING_NAMES.has(awsError.name)) return true;
  if (awsError.$metadata?.httpStatusCode === 429) return true;
  return (awsError.CancellationReasons ?? []).some(
    (reason) => reason.Code !== undefined && THROTTLING_REASONS.has(reason.Code),
  );
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Ejecuta `operation` y, si falla, la reintenta UNA vez tras un retardo con full jitter.
 * Un fallo de condition expression nunca se reintenta: repetir la escritura no la haria
 * pasar y ademas significa entrega duplicada.
 */
export async function withRetry<T>(
  operation: () => Promise<T>,
  context: OperationContext,
  options: RetryOptions = {},
): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  const baseDelayMs = options.baseDelayMs ?? BASE_DELAY_MS;

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      const lastAttempt = attempt >= MAX_ATTEMPTS - 1;
      logFailure(error, context, attempt, lastAttempt);
      if (isConditionalCheckFailed(error) || lastAttempt) throw error;
      // Full jitter: cualquier valor en [0, base * 2^intento).
      await sleep(random() * baseDelayMs * 2 ** attempt);
    }
  }
}

function logFailure(
  error: unknown,
  context: OperationContext,
  attempt: number,
  lastAttempt: boolean,
): void {
  console.error(
    JSON.stringify({
      level: 'ERROR',
      operation: context.operation,
      sessionId: context.sessionId,
      npcId: context.npcId,
      attempt: attempt + 1,
      willRetry: !lastAttempt && !isConditionalCheckFailed(error),
      throttled: isThrottlingError(error),
      error: asAwsError(error).name ?? String(error),
    }),
  );
}
