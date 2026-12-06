import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';

describe('loadConfig', () => {
  it('defaults to the local API', () => {
    expect(loadConfig({}).apiUrl).toBe('http://localhost:3001');
  });
  it('strips a trailing slash and rejects non-http URLs', () => {
    expect(loadConfig({ DEVDIGEST_API_URL: 'http://127.0.0.1:3101/' }).apiUrl).toBe('http://127.0.0.1:3101');
    expect(() => loadConfig({ DEVDIGEST_API_URL: 'file:///etc/passwd' })).toThrow(/http/);
  });
  it('validates numeric settings', () => {
    expect(() => loadConfig({ DEVDIGEST_RUN_TIMEOUT_MS: '-5' })).toThrow(/positive integer/);
  });
});
