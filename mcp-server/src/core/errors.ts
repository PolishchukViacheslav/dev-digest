/** A caller mistake the agent can fix (unknown repo, agent, PR…). The message carries the hint. */
export class ToolInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolInputError';
  }
}
