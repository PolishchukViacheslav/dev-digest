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

w client/src/lib/api.ts <<'EOF'
const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3001';

export const api = {
  get: async <T>(path: string): Promise<T> => {
    const res = await fetch(`${BASE}${path}`);
    if (!res.ok) throw new Error(`GET ${path} failed: ${res.status}`);
    return (await res.json()) as T;
  },
};
EOF
w client/src/vendor/shared/contracts/reports.ts <<'EOF'
export type Report = { id: string; title: string; createdAt: string };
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

w client/src/lib/queries/reportQueries.ts <<'EOF'
import { queryOptions } from '@tanstack/react-query';
import type { Report } from '@/vendor/shared/contracts/reports';
import { api } from '@/lib/api';

export const reportQueries = {
  all: () => ['reports'] as const,
  lists: () => [...reportQueries.all(), 'list'] as const,
  list: () =>
    queryOptions({
      queryKey: reportQueries.lists(),
      queryFn: () => api.get<Report[]>('/reports'),
    }),
};
EOF
w client/src/lib/hooks/useGetReports.ts <<'EOF'
import { useQuery } from '@tanstack/react-query';
import { reportQueries } from '@/lib/queries/reportQueries';

export const useGetReports = () => useQuery(reportQueries.list());
EOF
w client/src/lib/report-dates.ts <<'EOF'
export const formatReportDate = (iso: string) => new Date(iso).toISOString().slice(0, 10);
EOF
w client/src/app/reports/_components/ReportsList.tsx <<'EOF'
'use client';

import { useGetReports } from '@/lib/hooks/useGetReports';
import { formatReportDate } from '@/lib/report-dates';

export function ReportsList() {
  const { data: reports, isPending, isError } = useGetReports();
  if (isPending) return <p aria-busy="true" />;
  if (isError) return <p role="alert" />;
  return (
    <ul>
      {reports.map((report) => (
        <li key={report.id}>
          {report.title} · {formatReportDate(report.createdAt)}
        </li>
      ))}
    </ul>
  );
}
EOF
w client/src/app/reports/page.tsx <<'EOF'
import { ReportsList } from './_components/ReportsList';

export default function ReportsPage() {
  return <ReportsList />;
}
EOF
git add -A
