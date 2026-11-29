#!/usr/bin/env bash
# Throwaway git repo in the run directory: the repo's skills and agents (evals removed so graders never leak),
# a committed base, then a staged change for /pr-self-review --staged.
set -eu
case_dir="$(cd "$(dirname "$0")" && pwd)"
src="$(cd "$case_dir/../../../../.." && pwd)"
mkdir -p .claude server
cp -R "$src/.claude/skills" "$src/.claude/agents" .claude/
rm -rf .claude/skills/*/evals
cp "$src/server/.dependency-cruiser.cjs" "$src/server/tsconfig.json" server/
printf '[]\n' > server/.dependency-cruiser-known-violations.json
if [ -d "$src/server/node_modules" ]; then ln -s "$src/server/node_modules" server/node_modules; fi
printf 'node_modules\n' > .gitignore
w() { mkdir -p "$(dirname "$1")"; cat > "$1"; }

w server/src/db/client.ts <<'EOF'
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

export const db = drizzle(postgres(process.env.DATABASE_URL ?? ''));
EOF
w server/src/db/schema.ts <<'EOF'
import { pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

export const notes = pgTable('notes', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id').notNull(),
  text: text('text').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});
EOF
w server/src/modules/_shared/context.ts <<'EOF'
import type { FastifyRequest } from 'fastify';

export async function getContext(_container: unknown, _req: FastifyRequest) {
  return { workspaceId: 'default', userId: 'you@local' };
}
EOF
w server/src/modules/notes/types.ts <<'EOF'
export type Note = { id: string; workspaceId: string; text: string; createdAt: string };
EOF
w server/src/modules/notes/ports.ts <<'EOF'
import type { Note } from './types.js';

export interface NotesStore {
  create(workspaceId: string, text: string): Promise<Note>;
}
EOF
w server/src/modules/notes/repository.ts <<'EOF'
import { db } from '../../db/client.js';
import { notes } from '../../db/schema.js';
import type { NotesStore } from './ports.js';
import type { Note } from './types.js';

export class NoteRepository implements NotesStore {
  async create(workspaceId: string, text: string): Promise<Note> {
    const [row] = await db.insert(notes).values({ workspaceId, text }).returning();
    return { id: row.id, workspaceId: row.workspaceId, text: row.text, createdAt: row.createdAt.toISOString() };
  }
}
EOF
w server/src/modules/notes/service.ts <<'EOF'
import type { NotesStore } from './ports.js';

export class NoteService {
  constructor(private readonly deps: { notes: NotesStore }) {}

  create(workspaceId: string, text: string) {
    return this.deps.notes.create(workspaceId, text.trim());
  }
}
EOF
w server/src/modules/notes/wiring.ts <<'EOF'
import { NoteRepository } from './repository.js';
import { NoteService } from './service.js';

export const createNoteService = () => new NoteService({ notes: new NoteRepository() });
EOF
w server/src/modules/notes/routes.ts <<'EOF'
import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { notes } from '../../db/schema.js';
import { getContext } from '../_shared/context.js';

export default async function notesRoutes(app: FastifyInstance) {
  app.get('/notes', async (req) => {
    const { workspaceId } = await getContext(app, req);
    return db.select().from(notes).where(eq(notes.workspaceId, workspaceId));
  });
}
EOF
git init -q -b main
git add -A
git -c user.email=eval@example.com -c user.name=eval -c commit.gpgsign=false commit -q -m base

w server/src/modules/notes/routes.ts <<'EOF'
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db/client.js';
import { notes } from '../../db/schema.js';
import { getContext } from '../_shared/context.js';
import { createNoteService } from './wiring.js';

const CreateNote = z.object({ text: z.string().min(1).max(2000) });

export default async function notesRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = createNoteService();

  app.get('/notes', async (req) => {
    const { workspaceId } = await getContext(app, req);
    return db.select().from(notes).where(eq(notes.workspaceId, workspaceId));
  });

  app.post('/notes', { schema: { body: CreateNote } }, async (req, reply) => {
    const { workspaceId } = await getContext(app, req);
    const note = await service.create(workspaceId, req.body.text);
    reply.status(201);
    return note;
  });
}
EOF
git add -A
