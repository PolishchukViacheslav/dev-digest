import { zipSync, unzipSync, strFromU8 } from 'fflate';
import { ARTIFACT_ZIP_MAX, ARTIFACT_JSON_MAX, RESULT_FILE } from '../constants.js';

export interface ZipFile {
  path: string;
  contents: string | Buffer;
}

/**
 * Create a zip file from a list of files.
 * Returns a Buffer containing the compressed data.
 */
export function createZip(files: ZipFile[]): Buffer {
  const fileData: Record<string, Uint8Array> = {};

  for (const file of files) {
    const data = typeof file.contents === 'string' ? new TextEncoder().encode(file.contents) : new Uint8Array(file.contents);
    fileData[file.path] = data;
  }

  return Buffer.from(zipSync(fileData));
}

/**
 * Extract the devdigest-result.json file from a zip buffer.
 * - Throws if the buffer size exceeds maxBytes
 * - Throws if the file is missing or malformed
 * - Returns the parsed JSON object
 */
export function extractArtifactFromZip(zipBuffer: Buffer, maxBytes: number = ARTIFACT_ZIP_MAX): {
  raw: string;
  parsed: unknown;
} {
  if (zipBuffer.length > maxBytes) {
    throw new Error(`Artifact zip exceeds ${maxBytes} bytes: ${zipBuffer.length}`);
  }

  let extracted: Record<string, Uint8Array>;
  try {
    extracted = unzipSync(zipBuffer);
  } catch (err) {
    throw new Error(`Failed to unzip artifact: ${err instanceof Error ? err.message : String(err)}`);
  }

  if (!(RESULT_FILE in extracted)) {
    throw new Error(`${RESULT_FILE} not found in artifact zip`);
  }

  const data = extracted[RESULT_FILE];
  const raw = strFromU8(data);

  // Check the declared size
  if (raw.length > ARTIFACT_JSON_MAX) {
    throw new Error(`${RESULT_FILE} exceeds ${ARTIFACT_JSON_MAX} bytes: ${raw.length}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Failed to parse ${RESULT_FILE}: ${err instanceof Error ? err.message : String(err)}`);
  }

  return { raw, parsed };
}
