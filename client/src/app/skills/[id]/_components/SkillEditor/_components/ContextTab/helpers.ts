/** The block the attached paths add to a prompt (preview only): a heading, then one line per path, in order. */
export function serializeAttached(paths: string[]): string {
  return ["## Project specifications", ...paths.map((p) => `- ${p}`)].join("\n");
}
