import type { NpcActionType, NpcId } from '@shared/types/npc-action';

/**
 * Logging estructurado sin contenido del jugador (Requisito 22.13).
 *
 * El endpoint es no autenticado: registrar el texto libre del jugador equivaldria a
 * almacenar contenido arbitrario de terceros en CloudWatch. Por eso el texto del mensaje
 * NO tiene representacion posible en este modulo: ninguna firma publica acepta el
 * mensaje, solo su longitud (`messageLength`) y solo al diagnosticar un rechazo.
 * La redaccion es estructural, no una lista de campos a filtrar.
 *
 * Un registro por linea en JSON, apto para CloudWatch Logs Insights.
 *
 * El sink y el reloj se inyectan para que los tests observen la salida exacta sin
 * espiar `console` ni congelar `Date.now()`.
 */

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

const LEVEL_SEVERITY: Record<LogLevel, number> = { DEBUG: 10, INFO: 20, WARN: 30, ERROR: 40 };

export const DEFAULT_LOG_LEVEL: LogLevel = 'INFO';

export interface InteractionLogInput {
  sessionId: string;
  npcId: NpcId;
  resolvedAction: NpcActionType;
  trustChange: number;
  latencyMs: number;
}

export interface RejectionLogInput {
  sessionId: string;
  npcId?: NpcId;
  reason: string;
  /** Longitud del mensaje rechazado. Nunca el texto. */
  messageLength?: number;
}

export interface ErrorLogInput {
  sessionId: string;
  npcId?: NpcId;
  /** Payload sin tipar del catch. Se estrecha antes de serializar. */
  error: unknown;
}

export interface LoggerOptions {
  /** Nivel por stage. Por defecto se resuelve desde `LOG_LEVEL` y cae a INFO. */
  level?: LogLevel;
  /** Destino de cada linea JSON. Por defecto `console.log`. */
  sink?: (line: string) => void;
  /** Fuente de tiempo en epoch ms. Por defecto `Date.now`. */
  clock?: () => number;
}

export interface Logger {
  /** Un registro INFO por interaccion completada. */
  interaction(input: InteractionLogInput): void;
  /** Rechazo de validacion: motivo y longitud, jamas el texto. */
  rejection(input: RejectionLogInput): void;
  /** Error tecnico. El jugador recibe un fallback en personaje, nunca esto. */
  error(input: ErrorLogInput): void;
  /**
   * Diagnostico voluminoso (volcados de prompt incluidos). Solo se emite en DEBUG,
   * de modo que produccion en INFO nunca vuelca prompts.
   */
  debug(event: string, details: Record<string, string | number | boolean>): void;
  readonly level: LogLevel;
}

/** Valida el nivel recibido del entorno; cualquier valor desconocido cae a INFO. */
export function resolveLogLevel(raw: unknown): LogLevel {
  if (typeof raw !== 'string') return DEFAULT_LOG_LEVEL;
  const candidate = raw.trim().toUpperCase();
  return candidate in LEVEL_SEVERITY ? (candidate as LogLevel) : DEFAULT_LOG_LEVEL;
}

/**
 * Estrecha el payload de `catch`. De un `Error` se conservan nombre y mensaje; de
 * cualquier otro valor solo su tipo, para no serializar contenido arbitrario.
 */
function describeError(error: unknown): string {
  if (error instanceof Error) return `${error.name}: ${error.message}`;
  if (typeof error === 'string') return error;
  return `non_error_value:${typeof error}`;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? resolveLogLevel(process.env['LOG_LEVEL']);
  const sink = options.sink ?? ((line: string) => console.log(line));
  const clock = options.clock ?? Date.now;
  const threshold = LEVEL_SEVERITY[level];

  const emit = (recordLevel: LogLevel, record: Record<string, unknown>): void => {
    if (LEVEL_SEVERITY[recordLevel] < threshold) return;
    sink(
      JSON.stringify({
        level: recordLevel,
        ...record,
        timestamp: new Date(clock()).toISOString(),
      }),
    );
  };

  return {
    level,
    interaction: (input) => emit('INFO', { event: 'interaction', ...input }),
    rejection: (input) => emit('WARN', { event: 'rejection', ...input }),
    error: ({ error, ...rest }) =>
      emit('ERROR', { event: 'error', ...rest, error: describeError(error) }),
    debug: (event, details) => emit('DEBUG', { event, ...details }),
  };
}
