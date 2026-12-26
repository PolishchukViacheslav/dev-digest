import type { CiArtifactLogLine } from '@devdigest/shared';

/**
 * Log collector for the CI runner. Collects timestamped log lines during the run
 * and formats them for the artifact. Used to track progress and capture errors.
 */

export interface LogCollectorDeps {
  now?: () => number;
}

export class LogCollector {
  private lines: CiArtifactLogLine[] = [];
  private startTime: number;
  private now: () => number;

  constructor(deps?: LogCollectorDeps) {
    this.now = deps?.now ?? Date.now;
    this.startTime = this.now();
  }

  info(msg: string): void {
    this.add('info', msg);
  }

  tool(msg: string): void {
    this.add('tool', msg);
  }

  result(msg: string): void {
    this.add('result', msg);
  }

  error(msg: string): void {
    this.add('error', msg);
  }

  private add(kind: 'info' | 'tool' | 'result' | 'error', msg: string): void {
    // Clamp message to 500 chars
    const truncated = msg.length > 500 ? msg.slice(0, 500) : msg;
    const elapsed = this.now() - this.startTime;
    const seconds = (elapsed / 1000).toFixed(2);
    this.lines.push({
      t: seconds,
      kind,
      msg: truncated,
    });
  }

  getLogs(): CiArtifactLogLine[] {
    return this.lines;
  }

  /**
   * Shrink the log to stay under a byte size limit by truncating messages
   * and dropping from the beginning if needed.
   */
  shrink(maxBytes: number): CiArtifactLogLine[] {
    const result = [...this.lines];
    let totalBytes = JSON.stringify(result).length;

    // First, try truncating messages to 250 chars (from 500)
    if (totalBytes > maxBytes) {
      for (const line of result) {
        if (line.msg.length > 250) {
          line.msg = line.msg.slice(0, 250);
        }
      }
      totalBytes = JSON.stringify(result).length;
    }

    // Then drop from the beginning until we fit
    while (result.length > 0 && totalBytes > maxBytes) {
      result.shift();
      totalBytes = JSON.stringify(result).length;
    }

    return result;
  }
}
