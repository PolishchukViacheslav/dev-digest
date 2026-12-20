import type { CiPostAs, CiTarget, CiTrigger } from "@devdigest/shared";
import type { IconName } from "@devdigest/ui";

/** Wizard steps, in order; the index is the stepper position. */
export const STEP_KEYS = ["target", "preview", "configure", "install"] as const;
export const LAST_STEP = STEP_KEYS.length - 1;

/** Target cards in design order (2×2 grid); GitHub Actions is the recommended default. */
export const CI_TARGETS = [
  { id: "gha", icon: "Workflow", recommended: true },
  { id: "circle", icon: "RefreshCw", recommended: false },
  { id: "jenkins", icon: "Settings", recommended: false },
  { id: "cli", icon: "Command", recommended: false },
] as const satisfies readonly { id: CiTarget; icon: IconName; recommended: boolean }[];

/** `pull_request` activity types offered as trigger chips; opened and synchronize are on by default. */
export const CI_TRIGGERS = ["opened", "synchronize", "reopened"] as const satisfies readonly CiTrigger[];
export const DEFAULT_TRIGGERS: CiTrigger[] = ["opened", "synchronize"];

/** "Post results as" radios; GitHub review is the recommended default. */
export const POST_AS_OPTIONS = ["github_review", "pr_comment", "none"] as const satisfies readonly CiPostAs[];

/** The secret the CI system must hold before the first review. */
export const SECRET_KEY = "OPENROUTER_API_KEY";

/** "GitHub Action setup docs →": the Setup section of the agent-runner README (decision Q17). */
export const CI_SETUP_DOCS_URL =
  "https://github.com/PolishchukViacheslav/dev-digest/blob/main/agent-runner/README.md#setup";

/** Only GitHub links (the setup PR) are rendered as links. */
export const GITHUB_URL_PREFIX = "https://github.com/";
