import type { APIGatewayProxyResult } from 'aws-lambda';

/**
 * Respuestas HTTP de las Lambdas con CORS restringido (Requisito 22.8).
 *
 * El origen permitido viene SOLO de la variable de entorno `ALLOWED_ORIGIN` (el dominio
 * de la distribucion CloudFront). No existe comodin `*` en el codigo: si la variable no
 * esta definida, la cabecera `Access-Control-Allow-Origin` simplemente no se emite y el
 * navegador bloquea la respuesta cross-origin, que es el fallo seguro.
 */

const ALLOWED_ORIGIN_ENV = 'ALLOWED_ORIGIN';

function corsHeaders(env: NodeJS.ProcessEnv): Record<string, string> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const origin = env[ALLOWED_ORIGIN_ENV]?.trim();
  if (origin !== undefined && origin !== '') {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  return headers;
}

export function jsonResponse(
  statusCode: number,
  payload: unknown,
  env: NodeJS.ProcessEnv = process.env,
): APIGatewayProxyResult {
  return {
    statusCode,
    headers: corsHeaders(env),
    body: JSON.stringify(payload),
  };
}
