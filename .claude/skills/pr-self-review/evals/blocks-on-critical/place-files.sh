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

export const reports = pgTable('reports', {
  id: uuid('id').primaryKey().defaultRandom(),
  workspaceId: uuid('workspace_id').notNull(),
  title: text('title').notNull(),
  createdAt: timestamp('created_at').notNull().defaultNow(),
});
EOF
w server/src/modules/_shared/context.ts <<'EOF'
import type { FastifyRequest } from 'fastify';

export async function getContext(_container: unknown, _req: FastifyRequest) {
  return { workspaceId: 'default', userId: 'you@local' };
}
EOF
w client/src/app/layout.tsx <<'EOF'
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
EOF
git init -q -b main
git add -A
git -c user.email=eval@example.com -c user.name=eval -c commit.gpgsign=false commit -q -m base

w client/src/app/reports/constants.ts <<'EOF'
'use client';

export const REPORTS_PAGE_SIZE = 25;
EOF
w client/src/app/reports/loading.tsx <<'EOF'
import { REPORTS_PAGE_SIZE } from './constants';

export default function Loading() {
  return (
    <div aria-busy="true">
      {Array.from({ length: REPORTS_PAGE_SIZE }, (_, i) => (
        <div key={i} className="skeleton-row" />
      ))}
    </div>
  );
}
EOF
w client/src/app/reports/page.tsx <<'EOF'
export default function ReportsPage() {
  return <main />;
}
EOF
w server/src/modules/reports/routes.ts <<'EOF'
import type { FastifyInstance } from 'fastify';
import { desc, eq } from 'drizzle-orm';
import { db } from '../../db/client.js';
import { reports } from '../../db/schema.js';
import { getContext } from '../_shared/context.js';

export default async function reportsRoutes(app: FastifyInstance) {
  app.get('/reports', async (req) => {
    const { workspaceId } = await getContext(app, req);
    return db.select().from(reports).where(eq(reports.workspaceId, workspaceId)).orderBy(desc(reports.createdAt));
  });
}
EOF
git add -A
