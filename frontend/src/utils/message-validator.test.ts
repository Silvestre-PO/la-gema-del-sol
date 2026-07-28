import { describe, expect, it } from 'vitest';

import {
  MAX_MESSAGE_LENGTH,
  MIN_MESSAGE_LENGTH,
  validateClientMessage,
} from './message-validator';

describe('validateClientMessage', () => {
  it('accepts a normal message', () => {
    const result = validateClientMessage('Hola, Marin');
    expect(result.valid).toBe(true);
    expect(result.trimmed).toBe('Hola, Marin');
    expect(result.charCount).toBe(11);
  });

  it('trims whitespace and counts the trimmed length', () => {
    const result = validateClientMessage('  hello  ');
    expect(result.valid).toBe(true);
    expect(result.trimmed).toBe('hello');
    expect(result.charCount).toBe(5);
  });

  it('rejects an empty string', () => {
    const result = validateClientMessage('');
    expect(result.valid).toBe(false);
    expect(result.trimmed).toBe('');
    expect(result.charCount).toBe(0);
  });

  it('rejects whitespace-only input', () => {
    const result = validateClientMessage('   \t\n  ');
    expect(result.valid).toBe(false);
    expect(result.trimmed).toBe('');
    expect(result.charCount).toBe(0);
  });

  it('accepts exactly 1 character (minimum)', () => {
    const result = validateClientMessage('a');
    expect(result.valid).toBe(true);
    expect(result.charCount).toBe(MIN_MESSAGE_LENGTH);
  });

  it('accepts exactly 280 characters (maximum)', () => {
    const msg = 'x'.repeat(MAX_MESSAGE_LENGTH);
    const result = validateClientMessage(msg);
    expect(result.valid).toBe(true);
    expect(result.charCount).toBe(280);
  });

  it('rejects 281 characters after trim', () => {
    const msg = 'x'.repeat(281);
    const result = validateClientMessage(msg);
    expect(result.valid).toBe(false);
    expect(result.charCount).toBe(281);
  });

  it('counts surrogate pairs as 2 code units (matches server behavior)', () => {
    // 🔥 is a surrogate pair: 2 UTF-16 code units
    const result = validateClientMessage('🔥');
    expect(result.valid).toBe(true);
    expect(result.charCount).toBe(2);
  });
});
