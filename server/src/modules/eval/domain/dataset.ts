import { createHash } from 'node:crypto';
import type { ExpectationLike, FrozenInputLike } from './types.js';

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export function inputFingerprint(input: FrozenInputLike): string {
  return sha256(JSON.stringify([input.diff, input.files, input.pr.title, input.pr.description]));
}

/** Sha256 over the cases sorted by id (byte order). Name, notes and tags are not part of it. */
export function datasetVersion(cases: { id: string; expectation: ExpectationLike; fingerprint: string }[]): {
  version: string;
  short: string;
  cases: number;
} {
  const sorted = [...cases].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const version = sha256(
    JSON.stringify(
      sorted.map((c) => [
        c.id,
        c.expectation.type,
        c.expectation.file,
        c.expectation.start_line,
        c.expectation.end_line,
        c.fingerprint,
      ]),
    ),
  );
  return { version, short: version.slice(0, 8), cases: cases.length };
}
