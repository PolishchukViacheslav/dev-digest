import { request as httpsRequest } from 'node:https';
import type { IncomingMessage } from 'node:http';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP, type LookupFunction } from 'node:net';
import type { WebFetchClient, WebFetchFailure, WebFetchResult } from '@devdigest/shared';
import { isPublicAddress } from './ip-policy.js';

export interface SafeWebFetchOptions {
  /** One overall deadline per `fetchText` call (all hops + body). */
  timeoutMs?: number;
  /** Body cap; the text is cut here and flagged `truncated`. */
  maxBytes?: number;
  maxRedirects?: number;
}

const ALLOWED_CONTENT_TYPES = new Set(['application/json', 'application/xml', 'application/markdown']);

type Failure = { ok: false; reason: WebFetchFailure; detail: string };
type Pinned = { host: string; address: string; family: 4 | 6 };

const fail = (reason: WebFetchFailure, detail: string): Failure => ({ ok: false, reason, detail });

/**
 * SSRF-guarded GET of public https URLs (OWASP A10). Every hop is parsed and
 * validated (https, port 443, no credentials), the host is resolved and EVERY
 * address must be public, and the socket is pinned to the validated address
 * via a custom `lookup` — so DNS rebinding between check and connect can't
 * redirect it. Redirects restart the whole check. Sends no cookies or auth.
 * Never throws: every failure is an `ok:false` result.
 */
export class SafeWebFetchClient implements WebFetchClient {
  private readonly timeoutMs: number;
  private readonly maxBytes: number;
  private readonly maxRedirects: number;

  constructor(opts: SafeWebFetchOptions = {}) {
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.maxBytes = opts.maxBytes ?? 512 * 1024;
    this.maxRedirects = opts.maxRedirects ?? 3;
  }

  async fetchText(url: string): Promise<WebFetchResult> {
    const signal = AbortSignal.timeout(this.timeoutMs);
    try {
      let current = url;
      for (let redirects = 0; ; ) {
        const target = parseTarget(current);
        if (!(target instanceof URL)) return target;
        const pinned = await this.resolvePublic(target, signal);
        if (!('address' in pinned)) return pinned;

        const res = await this.get(target, pinned, signal);
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400 && res.headers.location) {
          res.destroy();
          if (redirects >= this.maxRedirects) {
            return fail('too_many_redirects', `more than ${this.maxRedirects} redirects`);
          }
          redirects += 1;
          try {
            current = new URL(res.headers.location, target).toString();
          } catch {
            return fail('invalid_url', 'invalid redirect location');
          }
          continue;
        }
        if (status < 200 || status >= 300) {
          res.destroy();
          return fail('http_status', `HTTP ${status}`);
        }
        const contentType = (res.headers['content-type'] ?? '').split(';')[0]!.trim().toLowerCase();
        if (!contentType.startsWith('text/') && !ALLOWED_CONTENT_TYPES.has(contentType)) {
          res.destroy();
          return fail('unsupported_content_type', contentType || 'missing content type');
        }
        const body = await this.readBody(res);
        return { ok: true, finalUrl: target.toString(), contentType, ...body };
      }
    } catch (err) {
      return mapError(err, signal, this.timeoutMs);
    }
  }

  private async resolvePublic(target: URL, signal: AbortSignal): Promise<Pinned | Failure> {
    const host = target.hostname.replace(/^\[|\]$/g, '');
    const literal = isIP(host);
    if (literal) {
      return isPublicAddress(host)
        ? { host, address: host, family: literal === 6 ? 6 : 4 }
        : fail('blocked_address', 'blocked: private or local network address');
    }
    let records: { address: string; family: number }[];
    try {
      records = await withAbort(dnsLookup(host, { all: true, verbatim: true }), signal);
    } catch (err) {
      if (signal.aborted) throw err;
      return fail('dns_failed', `could not resolve host (${errorCode(err) ?? 'lookup failed'})`);
    }
    if (records.length === 0) return fail('dns_failed', 'host has no addresses');
    if (!records.every((r) => isPublicAddress(r.address))) {
      return fail('blocked_address', 'blocked: private or local network address');
    }
    const first = records[0]!;
    return { host, address: first.address, family: first.family === 6 ? 6 : 4 };
  }

  private get(target: URL, pinned: Pinned, signal: AbortSignal): Promise<IncomingMessage> {
    return new Promise((resolve, reject) => {
      const req = httpsRequest({
        protocol: 'https:',
        hostname: pinned.host,
        port: 443,
        path: `${target.pathname}${target.search}`,
        method: 'GET',
        // TLS still verifies the certificate against the hostname, not the IP.
        ...(isIP(pinned.host) ? {} : { servername: pinned.host }),
        lookup: pinnedLookup(pinned),
        agent: false,
        signal,
        headers: {
          'user-agent': 'devdigest-intent/1',
          accept: 'text/*, application/json;q=0.9',
          'accept-encoding': 'identity',
        },
      });
      req.once('response', resolve);
      req.once('error', reject);
      req.end();
    });
  }

  private async readBody(res: IncomingMessage): Promise<{ text: string; bytes: number; truncated: boolean }> {
    const chunks: Buffer[] = [];
    let bytes = 0;
    let truncated = false;
    for await (const chunk of res) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
      const room = this.maxBytes - bytes;
      if (buf.length >= room) {
        chunks.push(buf.subarray(0, room));
        bytes += room;
        truncated = buf.length > room || !res.complete;
        break;
      }
      chunks.push(buf);
      bytes += buf.length;
    }
    res.destroy();
    return { text: new TextDecoder('utf-8').decode(Buffer.concat(chunks)), bytes, truncated };
  }
}

function parseTarget(raw: string): URL | Failure {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return fail('invalid_url', 'not a valid URL');
  }
  if (url.protocol !== 'https:') return fail('blocked_scheme', 'only https URLs are fetched');
  if (url.port !== '' && url.port !== '443') return fail('blocked_port', 'only port 443 is allowed');
  if (url.username || url.password) return fail('invalid_url', 'credentials in URL are not allowed');
  if (!url.hostname) return fail('invalid_url', 'missing host');
  return url;
}

/** A `lookup` that always answers with the pre-validated address (both callback shapes). */
function pinnedLookup(pinned: Pinned): LookupFunction {
  return ((_hostname: string, options: unknown, callback: (...args: unknown[]) => void) => {
    const cb = typeof options === 'function' ? (options as typeof callback) : callback;
    const all = typeof options === 'object' && options !== null && (options as { all?: boolean }).all;
    if (all) cb(null, [{ address: pinned.address, family: pinned.family }]);
    else cb(null, pinned.address, pinned.family);
  }) as unknown as LookupFunction;
}

function withAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        resolve(v);
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      },
    );
  });
}

function errorCode(err: unknown): string | undefined {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** Error → result. Details carry only an error code — never the URL or body. */
function mapError(err: unknown, signal: AbortSignal, timeoutMs: number): Failure {
  if (signal.aborted) return fail('timeout', `timed out after ${Math.round(timeoutMs / 1000)}s`);
  const code = errorCode(err);
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return fail('dns_failed', `could not resolve host (${code})`);
  return fail('network_error', code ? `request failed (${code})` : 'request failed');
}
