import { z } from 'zod';

/**
 * Structured output schema of the tour call (schemaName `OnboardingAnswer`). Lenient on counts and
 * lengths; every field is required and optional values are `.nullable()` so the strict JSON
 * schema of the OpenAI-compatible providers accepts it. Payload caps live in `../constants.ts`
 * and are applied by `validateAnswer`, never by re-asking.
 */
export const OnboardingAnswer = z.object({
  architecture: z.object({
    body: z
      .string()
      .min(1)
      .describe('Markdown only, no HTML: what the project is and how its parts connect. Only facts from the input.'),
    diagram: z
      .string()
      .nullable()
      .describe('Mermaid flowchart syntax without ``` fences, or null when there is no useful diagram.'),
  }),
  critical_paths: z
    .array(
      z.object({
        path: z.string().describe('A file path copied exactly from the critical-path chains.'),
        why: z.string().describe('One short sentence: why this file matters.'),
      }),
    )
    .describe('Why-lines for critical-path files; [] if none can be explained.'),
  reading_path: z
    .array(
      z.object({
        path: z.string().describe('A file path copied exactly from the ranked files.'),
        why: z.string().describe('One short sentence: what to learn from reading it.'),
      }),
    )
    .describe('Why-lines for ranked files; [] if none can be explained.'),
  run_locally: z
    .array(
      z.object({
        command: z.string().describe('One line, copied from the run facts (no shell operators).'),
        cwd: z.string().describe('"." or a package directory listed in the run facts.'),
        note: z.string().nullable().describe('One short sentence shown next to the command, or null.'),
      }),
    )
    .describe('Steps to run the project locally, in order.'),
  first_tasks: z
    .array(
      z.object({
        title: z.string().describe('One short line.'),
        detail: z.string().describe('One short paragraph: what to do and why it is a good first task.'),
        files: z.array(z.string()).describe('Listed file paths the task touches.'),
      }),
    )
    .describe('Up to 5 first tasks.'),
});
export type OnboardingAnswer = z.infer<typeof OnboardingAnswer>;
