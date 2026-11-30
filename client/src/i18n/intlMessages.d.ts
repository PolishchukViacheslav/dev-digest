/* intlMessages.d.ts — types next-intl message keys: useTranslations("ns") and t("key") only compile for
   namespaces and keys that exist in messages/en/*.json (merged per namespace, as request.ts does). */
import type agentPerformanceMessages from "@messages/en/agentPerformance.json";
import type agentsMessages from "@messages/en/agents.json";
import type blastMessages from "@messages/en/blast.json";
import type briefMessages from "@messages/en/brief.json";
import type ciMessages from "@messages/en/ci.json";
import type commonMessages from "@messages/en/common.json";
import type composeMessages from "@messages/en/compose.json";
import type conformanceMessages from "@messages/en/conformance.json";
import type contextMessages from "@messages/en/context.json";
import type conventionsMessages from "@messages/en/conventions.json";
import type evalMessages from "@messages/en/eval.json";
import type intentMessages from "@messages/en/intent.json";
import type memoryMessages from "@messages/en/memory.json";
import type onboardingMessages from "@messages/en/onboarding.json";
import type prReviewMessages from "@messages/en/prReview.json";
import type runsMessages from "@messages/en/runs.json";
import type settingsMessages from "@messages/en/settings.json";
import type shellMessages from "@messages/en/shell.json";
import type skillsMessages from "@messages/en/skills.json";

type Messages = {
  agentPerformance: typeof agentPerformanceMessages;
  agents: typeof agentsMessages;
  blast: typeof blastMessages;
  brief: typeof briefMessages;
  ci: typeof ciMessages;
  common: typeof commonMessages;
  compose: typeof composeMessages;
  conformance: typeof conformanceMessages;
  context: typeof contextMessages;
  conventions: typeof conventionsMessages;
  eval: typeof evalMessages;
  intent: typeof intentMessages;
  memory: typeof memoryMessages;
  onboarding: typeof onboardingMessages;
  prReview: typeof prReviewMessages;
  runs: typeof runsMessages;
  settings: typeof settingsMessages;
  shell: typeof shellMessages;
  skills: typeof skillsMessages;
};

declare global {
  // Declaration merging with next-intl's global interface needs an interface, not a type alias.
  interface IntlMessages extends Messages {}
}
