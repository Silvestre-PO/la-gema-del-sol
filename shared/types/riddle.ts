export interface Riddle {
  riddleText: string;
  expectedAnswer: string;
  /** Empieza en false; debe ser true antes de permitir `give_gem`. */
  resolved: boolean;
  /** Empieza en 0; al llegar a 3 Kaelen fuerza `refuse`. Unico contador de fallos. */
  failedAttempts: number;
}
