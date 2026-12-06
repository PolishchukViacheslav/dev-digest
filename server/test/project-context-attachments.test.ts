import { describe, expect, it } from 'vitest';
import { AttachmentService } from '../src/modules/project-context/service.js';
import type { AgentAttachmentContext, AttachmentStore } from '../src/modules/project-context/ports.js';
import { NotFoundError, ValidationError } from '../src/platform/errors.js';

const WS = 'ws1';

function fakeStore(ctx: AgentAttachmentContext) {
  const state = { agent: [...ctx.paths], sets: 0 };
  const store: AttachmentStore = {
    getAgentPaths: async (ws, id) => (ws === WS && id === 'a1' ? [...state.agent] : undefined),
    setAgentPaths: async (_ws, _id, paths) => {
      state.sets++;
      state.agent = [...paths];
      return true;
    },
    getSkillPaths: async () => undefined,
    setSkillPaths: async () => false,
    agentContext: async (ws, id) => (ws === WS && id === 'a1' ? { paths: [...state.agent], skills: ctx.skills } : undefined),
    usageSnapshot: async () => ({ agents: [], skills: [], links: [] }),
  };
  return { store, state };
}

describe('AttachmentService', () => {
  it('rejects the whole list when one path fails the rules', async () => {
    const { store, state } = fakeStore({ paths: ['docs/keep.md'], skills: [] });
    const service = new AttachmentService({
      attachments: store,
      validator: {
        validatePaths: async (_w, _r, paths) =>
          paths.filter((p) => p === 'docs/link.md').map((path) => ({ path, reason: 'unreadable' })),
      },
    });
    const err = await service
      .setAgentAttachments(WS, 'a1', 'r1', ['docs/ok.md', 'docs/link.md'])
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ValidationError);
    expect((err as ValidationError).statusCode).toBe(422);
    expect((err as ValidationError).message).toContain('docs/link.md');
    expect(state).toEqual({ agent: ['docs/keep.md'], sets: 0 });

    await expect(service.setAgentAttachments(WS, 'a1', 'r1', ['docs/ok.md'])).resolves.toEqual({
      paths: ['docs/ok.md'],
    });
    await expect(service.setAgentAttachments('other', 'a1', 'r1', [])).rejects.toBeInstanceOf(NotFoundError);
  });

  it('inherited: enabled skills only, agent order, deduped against direct paths', async () => {
    const { store } = fakeStore({
      paths: ['docs/a.md'],
      skills: [
        { id: 's1', name: 'First', enabled: true, paths: ['docs/a.md', 'docs/b.md'] },
        { id: 's2', name: 'Off', enabled: false, paths: ['docs/c.md'] },
        { id: 's3', name: 'Third', enabled: true, paths: ['docs/b.md', 'docs/d.md'] },
      ],
    });
    const service = new AttachmentService({ attachments: store, validator: { validatePaths: async () => [] } });
    expect(await service.getInherited(WS, 'a1')).toEqual([
      { path: 'docs/b.md', skill_id: 's1', skill_name: 'First' },
      { path: 'docs/d.md', skill_id: 's3', skill_name: 'Third' },
    ]);
    await expect(service.getInherited(WS, 'nope')).rejects.toBeInstanceOf(NotFoundError);
  });
});
