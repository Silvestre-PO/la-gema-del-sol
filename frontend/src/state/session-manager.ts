/**
 * Session manager: reads/writes sessionId in localStorage and orchestrates
 * session bootstrap (restore or create) on app boot.
 *
 * No Phaser dependency — pure state/API coordination.
 *
 * Requirements: 9.5, 12.1, 12.4, 12.5
 */
import { getState, initSession, resetSeqCounters } from '../api/api-client';
import { createInitialState, gameStore } from './game-state';

const STORAGE_KEY = 'lgds_session_id';

// --- localStorage helpers ---

function readSessionId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeSessionId(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Silent fail — game still works for the current tab session.
  }
}

// --- Public API ---

/**
 * Called once at app startup.
 * - If a sessionId exists in localStorage, calls get-state to restore it.
 *   - If the backend returns a new session (expired/missing), stores the new id.
 * - If no sessionId exists, calls init-session to create a fresh one.
 *
 * After this resolves, `gameStore` holds the active state ready for scene use.
 */
export async function bootSession(): Promise<void> {
  try {
    const existingId = readSessionId();

    if (existingId) {
      const response = await getState(existingId);
      writeSessionId(response.sessionId);
      resetSeqCounters();
      gameStore.setState(response.state);
    } else {
      const response = await initSession();
      writeSessionId(response.sessionId);
      gameStore.setState(response.state);
    }
  } catch {
    // Backend unreachable — start with local state so the game is playable offline.
    const offlineId = `offline-${Date.now()}`;
    writeSessionId(offlineId);
    gameStore.resetState(offlineId);
  }
}

/**
 * Starts a brand-new session, discarding any current progress.
 * Calls init-session on the backend, stores the new id, and resets local state.
 */
export async function startNewSession(): Promise<void> {
  const response = await initSession();
  writeSessionId(response.sessionId);
  gameStore.resetState(response.sessionId);
}
