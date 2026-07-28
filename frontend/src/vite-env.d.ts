/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** URL base de la API REST (API Gateway). Unico valor de config del cliente. */
  readonly VITE_API_BASE_URL: string;
}
