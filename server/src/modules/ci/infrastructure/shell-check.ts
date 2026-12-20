import { execFile } from 'node:child_process';
import { ShellSyntaxCheck } from '../ports.js';

/**
 * Validate bash/sh script syntax using the bash interpreter.
 * Runs `bash -n` with the script on stdin.
 * Returns { valid: true } or { valid: false, reason: string }.
 */
export class BashSyntaxCheck implements ShellSyntaxCheck {
  async check(script: string): Promise<{ valid: true } | { valid: false; reason: string }> {
    try {
      // Use stdin by passing the script as input through a child process
      const result = await new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
        const proc = execFile('bash', ['-n'], { timeout: 5000 }, (err, stdout, stderr) => {
          if (err && (err as { code?: number | string }).code !== 0) {
            reject({ stderr, message: err.message });
          } else {
            resolve({ stdout, stderr });
          }
        });
        proc.stdin?.write(script);
        proc.stdin?.end();
      });
      return { valid: true };
    } catch (err: unknown) {
      const failure = err as { stderr?: string; message?: string };
      // Extract the first line of stderr as the error reason
      const stderr = failure.stderr || failure.message || String(err);
      const lines = stderr.split('\n');
      const reason = lines[0] || 'Unknown syntax error';
      return { valid: false, reason };
    }
  }
}
