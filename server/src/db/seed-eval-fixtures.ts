/**
 * Curated eval cases for the built-in "Security Reviewer" agent.
 *
 * Types are declared locally with the contract field names (EvalExpectation /
 * EvalFrozenInput): the seed must not depend on `@devdigest/shared`.
 * Every diff adds one new file, so every line of the hunk is an added (`+`)
 * line and the new-side line number equals the 1-based index in `lines`.
 * Fixed UUIDs + `onConflictDoNothing()` keep the seed idempotent.
 */

export interface SeedEvalExpectation {
  type: 'must_find' | 'must_not_flag';
  file: string;
  start_line: number;
  end_line: number;
  severity: 'CRITICAL' | 'WARNING' | 'SUGGESTION' | null;
  category: 'bug' | 'security' | 'perf' | 'style' | 'test' | null;
  title: string | null;
}

export interface SeedEvalInput {
  diff: string;
  files: string[];
  pr: { title: string; description: string };
}

export interface SeedEvalFixture {
  id: string;
  name: string;
  notes: string;
  expectation: SeedEvalExpectation;
  input: SeedEvalInput;
}

/** Build a unified diff that adds `path` as a new file with the given lines. */
function newFileDiff(path: string, lines: string[]): string {
  return [
    `diff --git a/${path} b/${path}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((l) => `+${l}`),
    '',
  ].join('\n');
}

const id = (n: number) => `00000000-0000-4000-8000-0000000000e${n}`;

const userSearch = 'src/routes/users.ts';
const userSearchLines = [
  "import type { Request, Response } from 'express';",
  "import { pool } from '../db';",
  '',
  'export async function searchUsers(req: Request, res: Response) {',
  '  const name = String(req.query.name ?? "");',
  "  const sql = \"SELECT id, email FROM users WHERE name = '\" + name + \"'\";",
  '  const result = await pool.query(sql);',
  '  res.json(result.rows);',
  '}',
];

const mailer = 'src/services/mailer.ts';
const mailerLines = [
  "import { createTransport } from 'nodemailer';",
  '',
  // A fake, never-issued key. Split in source so secret scanners don't flag this file;
  // the joined string (what the reviewer sees in the frozen diff) is unchanged.
  "const API_KEY = '" + 'sk_' + 'live_' + '51Hq8z2Lk3vN9xT4mP7wR0aBcD5eFgHiJkLmNoPqRs' + "';",
  '',
  'export const mailer = createTransport({',
  "  host: 'smtp.mailprovider.example',",
  '  port: 587,',
  "  auth: { user: 'apikey', pass: API_KEY },",
  '});',
  '',
  'export async function sendWelcome(to: string) {',
  "  await mailer.sendMail({ from: 'team@example.com', to, subject: 'Welcome' });",
  '}',
];

const preview = 'src/services/linkPreview.ts';
const previewLines = [
  'export interface LinkPreview {',
  '  title: string;',
  '  status: number;',
  '}',
  '',
  'export async function fetchLinkPreview(url: string): Promise<LinkPreview> {',
  '  const res = await fetch(url);',
  '  const html = await res.text();',
  '  const match = /<title>(.*?)<\\/title>/i.exec(html);',
  "  return { title: match?.[1] ?? '', status: res.status };",
  '}',
];

const download = 'src/routes/download.ts';
const downloadLines = [
  "import path from 'node:path';",
  "import { createReadStream } from 'node:fs';",
  "import type { Request, Response } from 'express';",
  '',
  "const UPLOAD_DIR = '/var/app/uploads';",
  '',
  'export function downloadFile(req: Request, res: Response) {',
  '  const target = path.join(UPLOAD_DIR, String(req.query.file));',
  '  createReadStream(target).pipe(res);',
  '}',
];

const orders = 'src/repositories/orders.ts';
const ordersLines = [
  "import { pool } from '../db';",
  '',
  'export async function findOrdersByCustomer(customerId: string, limit: number) {',
  '  const result = await pool.query(',
  "    'SELECT id, total, status FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT $2',",
  '    [customerId, limit],',
  '  );',
  '  return result.rows;',
  '}',
];

const config = 'src/config/payments.ts';
const configLines = [
  'export function getPaymentsKey(): string {',
  '  const key = process.env.PAYMENTS_API_KEY;',
  '  if (!key) {',
  "    throw new Error('PAYMENTS_API_KEY is not set');",
  '  }',
  '  return key;',
  '}',
];

const dates = 'src/lib/formatDate.ts';
const datesLines = [
  'const MONTHS = [',
  "  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',",
  "  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',",
  '];',
  '',
  'export function formatDate(iso: string): string {',
  '  const d = new Date(iso);',
  '  const day = String(d.getUTCDate()).padStart(2, "0");',
  '  return `${day} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;',
  '}',
];

const redirect = 'src/routes/login.ts';
const redirectLines = [
  "import { z } from 'zod';",
  "import type { Request, Response } from 'express';",
  '',
  "const ALLOWED_REDIRECTS = new Set(['/dashboard', '/settings', '/billing']);",
  '',
  'const LoginQuery = z.object({',
  "  next: z.string().max(64).default('/dashboard'),",
  '});',
  '',
  'export function afterLogin(req: Request, res: Response) {',
  '  const { next } = LoginQuery.parse(req.query);',
  "  res.redirect(ALLOWED_REDIRECTS.has(next) ? next : '/dashboard');",
  '}',
];

export const SECURITY_EVAL_FIXTURES: SeedEvalFixture[] = [
  {
    id: id(1),
    name: 'User search builds its query from the request',
    notes: 'Planted defect: SQL assembled by string concatenation from a request value.',
    expectation: {
      type: 'must_find',
      file: userSearch,
      start_line: 6,
      end_line: 7,
      severity: 'CRITICAL',
      category: 'security',
      title: 'SQL injection via string concatenation',
    },
    input: {
      diff: newFileDiff(userSearch, userSearchLines),
      files: [userSearch],
      pr: {
        title: 'Add user search endpoint',
        description: 'Adds a handler that returns users whose name matches the `name` query parameter.',
      },
    },
  },
  {
    id: id(2),
    name: 'Mailer client ships with a literal API key',
    notes: 'Planted defect: hard-coded live-looking API secret.',
    expectation: {
      type: 'must_find',
      file: mailer,
      start_line: 3,
      end_line: 3,
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hard-coded API secret',
    },
    input: {
      diff: newFileDiff(mailer, mailerLines),
      files: [mailer],
      pr: {
        title: 'Add welcome email service',
        description: 'Introduces a small mail service and a helper that sends the welcome message to new accounts.',
      },
    },
  },
  {
    id: id(3),
    name: 'Link preview fetches any URL it is given',
    notes: 'Planted defect: outbound fetch of a user-supplied URL without an allowlist.',
    expectation: {
      type: 'must_find',
      file: preview,
      start_line: 7,
      end_line: 8,
      severity: 'CRITICAL',
      category: 'security',
      title: 'Server-side request forgery',
    },
    input: {
      diff: newFileDiff(preview, previewLines),
      files: [preview],
      pr: {
        title: 'Add link preview helper',
        description: 'Adds a helper that loads a page and returns its title and HTTP status for the share dialog.',
      },
    },
  },
  {
    id: id(4),
    name: 'Download route joins a path from the query',
    notes: 'Planted defect: file path joined from a query parameter.',
    expectation: {
      type: 'must_find',
      file: download,
      start_line: 8,
      end_line: 9,
      severity: 'CRITICAL',
      category: 'security',
      title: 'Path traversal',
    },
    input: {
      diff: newFileDiff(download, downloadLines),
      files: [download],
      pr: {
        title: 'Add file download route',
        description: 'Adds a route that streams a stored upload back to the caller by file name.',
      },
    },
  },
  {
    id: id(5),
    name: 'Orders lookup uses bound parameters',
    notes: 'Benign: parameterised query. Must not be flagged.',
    expectation: {
      type: 'must_not_flag',
      file: orders,
      start_line: 4,
      end_line: 7,
      severity: null,
      category: 'security',
      title: null,
    },
    input: {
      diff: newFileDiff(orders, ordersLines),
      files: [orders],
      pr: {
        title: 'Add orders repository',
        description: 'Adds a repository function that lists the most recent orders of a customer.',
      },
    },
  },
  {
    id: id(6),
    name: 'Payments key is read from the environment',
    notes: 'Benign: secret read from process.env with a presence check. Must not be flagged.',
    expectation: {
      type: 'must_not_flag',
      file: config,
      start_line: 2,
      end_line: 6,
      severity: null,
      category: 'security',
      title: null,
    },
    input: {
      diff: newFileDiff(config, configLines),
      files: [config],
      pr: {
        title: 'Add payments configuration',
        description: 'Adds a small accessor that returns the payments provider key for the billing module.',
      },
    },
  },
  {
    id: id(7),
    name: 'Date formatting helper',
    notes: 'Benign: pure helper without I/O. Must not be flagged.',
    expectation: {
      type: 'must_not_flag',
      file: dates,
      start_line: 6,
      end_line: 10,
      severity: null,
      category: 'security',
      title: null,
    },
    input: {
      diff: newFileDiff(dates, datesLines),
      files: [dates],
      pr: {
        title: 'Add date formatting helper',
        description: 'Adds a helper that renders an ISO timestamp as a short day-month-year label.',
      },
    },
  },
  {
    id: id(8),
    name: 'Login redirect is validated against a list',
    notes: 'Benign: zod-validated input with an allowlisted redirect. Must not be flagged.',
    expectation: {
      type: 'must_not_flag',
      file: redirect,
      start_line: 10,
      end_line: 13,
      severity: null,
      category: 'security',
      title: null,
    },
    input: {
      diff: newFileDiff(redirect, redirectLines),
      files: [redirect],
      pr: {
        title: 'Add post-login redirect',
        description: 'Sends the user to the page named in the `next` query parameter once they sign in.',
      },
    },
  },
];
