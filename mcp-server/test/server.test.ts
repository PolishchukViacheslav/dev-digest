import { describe, expect, it } from 'vitest';
import { SERVER_INSTRUCTIONS } from '../src/server.js';
import { connect, fakeApi } from './helpers.js';

describe('devdigest MCP server', () => {
  it('advertises its instructions for Tool Search', async () => {
    const { client } = await connect(fakeApi());
    expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
    expect(SERVER_INSTRUCTIONS.split('. ').length).toBeLessThanOrEqual(2);
  });
});
