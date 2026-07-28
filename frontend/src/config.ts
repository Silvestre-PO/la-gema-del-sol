export interface ClientConfig {
  /** URL base de la API REST, sin barra final. */
  readonly apiBaseUrl: string;
}

/**
 * Lee la unica variable de configuracion que se empaqueta en el cliente.
 * No existe ninguna credencial ni identificador secreto en el bundle
 * (Requisito 22.11): el backend es el unico que habla con AWS.
 */
export function getClientConfig(): ClientConfig {
  const raw: string = import.meta.env.VITE_API_BASE_URL ?? '';
  const apiBaseUrl = raw.trim().replace(/\/+$/, '');

  if (apiBaseUrl.length === 0) {
    throw new Error(
      'VITE_API_BASE_URL no esta definida. Copia frontend/.env.example a frontend/.env y define la URL de la API.',
    );
  }

  return { apiBaseUrl };
}
