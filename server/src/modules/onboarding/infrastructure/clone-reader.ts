import { stat } from 'node:fs/promises';
import { containedFileExists, readContainedFile } from '../../../platform/contained-read.js';
import { MAX_CLONE_READ_BYTES } from '../constants.js';
import type { OnboardingCloneReader } from '../ports.js';

/** Filesystem implementation of the clone-reader port (containment + size cap from platform). */
export class FsCloneReader implements OnboardingCloneReader {
  async exists(clonePath: string): Promise<boolean> {
    try {
      return (await stat(clonePath)).isDirectory();
    } catch {
      return false;
    }
  }

  read(clonePath: string, rel: string): Promise<string | null> {
    return readContainedFile(clonePath, rel, { maxBytes: MAX_CLONE_READ_BYTES });
  }

  isFile(clonePath: string, rel: string): Promise<boolean> {
    return containedFileExists(clonePath, rel);
  }
}
