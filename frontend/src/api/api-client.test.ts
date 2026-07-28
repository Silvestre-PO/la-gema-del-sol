import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getState, initSession, resetSeqCounters, sendMessage } from './api-client';

// Mock config to avoid import.meta.env issues in test environment.
vi.mock('../config', () => ({
  getClientConfig: () => ({ apiBaseUrl: 'https://api.test.local' }),
}));

// Minimal response factories.
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorResponse(status: number): Response {
  return new Response(null, { status });
}

describe('api-client', () => {
  beforeEach(() => {
    resetSeqCounters();
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('initSession', () => {
    it('calls POST /session/init and returns parsed response', async () => {
      const mockResponse = { sessionId: 'abc-123', state: { playerGold: 10 } };
      vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(mockResponse));

      const result = await initSession();

      expect(fetch).toHaveBeenCalledWith('https://api.test.local/session/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      expect(result).toEqual(mockResponse);
    });

    it('resets seq counters on successful init', async () => {
      // Increment a counter first.
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse({ dialogue: '', action: 'none', params: {}, mood: 'neutral', trustChange: 0, newState: {} }),
      );
      await sendMessage({ sessionId: 's1', npcId: 'marin', message: 'hola' });

      // Now init should reset.
      vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ sessionId: 'new', state: {} }));
      await initSession();

      // Next send to marin should have seq = 1 again.
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse({ dialogue: '', action: 'none', params: {}, mood: 'neutral', trustChange: 0, newState: {} }),
      );
      await sendMessage({ sessionId: 'new', npcId: 'marin', message: 'hola' });

      const lastCall = vi.mocked(fetch).mock.calls.at(-1)!;
      const body = JSON.parse(lastCall[1]!.body as string);
      expect(body.clientMessageSeq).toBe(1);
    });

    it('throws ApiError on non-OK response', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(errorResponse(500));

      await expect(initSession()).rejects.toEqual({
        code: 'unknown',
        message: 'Error inesperado (500).',
      });
    });
  });

  describe('sendMessage', () => {
    it('includes monotonically increasing clientMessageSeq per NPC', async () => {
      const okBody = { dialogue: 'Hola', action: 'none', params: {}, mood: 'neutral', trustChange: 0, newState: {} };
      vi.mocked(fetch)
        .mockResolvedValueOnce(jsonResponse(okBody))
        .mockResolvedValueOnce(jsonResponse(okBody))
        .mockResolvedValueOnce(jsonResponse(okBody));

      await sendMessage({ sessionId: 's1', npcId: 'marin', message: 'msg1' });
      await sendMessage({ sessionId: 's1', npcId: 'marin', message: 'msg2' });
      await sendMessage({ sessionId: 's1', npcId: 'aldor', message: 'msg3' });

      const calls = vi.mocked(fetch).mock.calls;
      const body1 = JSON.parse(calls[0][1]!.body as string);
      const body2 = JSON.parse(calls[1][1]!.body as string);
      const body3 = JSON.parse(calls[2][1]!.body as string);

      expect(body1.clientMessageSeq).toBe(1);
      expect(body2.clientMessageSeq).toBe(2);
      // Aldor has its own counter starting at 1.
      expect(body3.clientMessageSeq).toBe(1);
    });

    it('reverts seq counter on HTTP error so retry uses the same seq', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(errorResponse(400));

      await expect(
        sendMessage({ sessionId: 's1', npcId: 'marin', message: 'bad' }),
      ).rejects.toEqual({ code: 'invalid_message', message: 'Mensaje inválido.' });

      // Next successful attempt should reuse seq 1.
      vi.mocked(fetch).mockResolvedValueOnce(
        jsonResponse({ dialogue: '', action: 'none', params: {}, mood: 'neutral', trustChange: 0, newState: {} }),
      );
      await sendMessage({ sessionId: 's1', npcId: 'marin', message: 'good' });

      const lastBody = JSON.parse(vi.mocked(fetch).mock.calls[1][1]!.body as string);
      expect(lastBody.clientMessageSeq).toBe(1);
    });

    it('maps 400 to invalid_message error', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(errorResponse(400));

      await expect(
        sendMessage({ sessionId: 's1', npcId: 'marin', message: 'x' }),
      ).rejects.toMatchObject({ code: 'invalid_message' });
    });

    it('maps 429 to rate_limited error', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(errorResponse(429));

      await expect(
        sendMessage({ sessionId: 's1', npcId: 'aldor', message: 'x' }),
      ).rejects.toMatchObject({
        code: 'rate_limited',
        message: 'Los habitantes ya no tienen más que decirte.',
      });
    });
  });

  describe('getState', () => {
    it('calls GET /session/state with sessionId query param', async () => {
      const mockState = { sessionId: 'abc', state: {}, history: {}, isNewSession: false };
      vi.mocked(fetch).mockResolvedValueOnce(jsonResponse(mockState));

      const result = await getState('abc');

      expect(fetch).toHaveBeenCalledWith(
        'https://api.test.local/session/state?sessionId=abc',
        { method: 'GET' },
      );
      expect(result).toEqual(mockState);
    });

    it('encodes special characters in sessionId', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(jsonResponse({ sessionId: 'a&b', state: {}, history: {}, isNewSession: true }));

      await getState('a&b');

      expect(fetch).toHaveBeenCalledWith(
        'https://api.test.local/session/state?sessionId=a%26b',
        { method: 'GET' },
      );
    });

    it('throws on non-OK response', async () => {
      vi.mocked(fetch).mockResolvedValueOnce(errorResponse(404));

      await expect(getState('missing')).rejects.toMatchObject({ code: 'unknown' });
    });
  });

  describe('resetSeqCounters', () => {
    it('clears all NPC counters so next send starts at 1', async () => {
      const okBody = { dialogue: '', action: 'none', params: {}, mood: 'neutral', trustChange: 0, newState: {} };
      vi.mocked(fetch)
        .mockResolvedValueOnce(jsonResponse(okBody))
        .mockResolvedValueOnce(jsonResponse(okBody))
        .mockResolvedValueOnce(jsonResponse(okBody));

      await sendMessage({ sessionId: 's1', npcId: 'marin', message: 'a' });
      await sendMessage({ sessionId: 's1', npcId: 'marin', message: 'b' });

      resetSeqCounters();

      await sendMessage({ sessionId: 's2', npcId: 'marin', message: 'c' });
      const lastBody = JSON.parse(vi.mocked(fetch).mock.calls[2][1]!.body as string);
      expect(lastBody.clientMessageSeq).toBe(1);
    });
  });
});
