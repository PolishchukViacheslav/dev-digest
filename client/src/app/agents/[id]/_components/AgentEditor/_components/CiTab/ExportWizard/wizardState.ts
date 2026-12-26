import type { CiPostAs, CiTarget, CiTrigger } from "@devdigest/shared";
import { CI_TRIGGERS, DEFAULT_TRIGGERS, LAST_STEP } from "./constants";

export type InstallMethod = "open_pr" | "zip";

export interface WizardState {
  /** 0 Target · 1 Preview · 2 Configure · 3 Install. */
  step: number;
  /** The repository the user picked; null keeps the default (preset, else the active imported repo). */
  repo: string | null;
  target: CiTarget;
  triggers: CiTrigger[];
  postAs: CiPostAs;
  /** The user's edit of the CI file, sent as the override; null = the generated file. */
  ciFileEdit: string | null;
  /** A settings change dropped the user's CI-file edit (decision Q16). */
  editsReplaced: boolean;
  /** File shown in Preview; null = the CI file. */
  selectedPath: string | null;
  method: InstallMethod;
}

export type WizardAction =
  | { type: "goTo"; step: number }
  | { type: "choose"; repo?: string; target?: CiTarget; postAs?: CiPostAs }
  | { type: "toggleTrigger"; trigger: CiTrigger }
  | { type: "editCiFile"; contents: string }
  | { type: "selectFile"; path: string }
  | { type: "method"; method: InstallMethod };

/** A fresh wizard: at Target with GitHub Actions (or the re-exported installation's target). */
export function initialWizardState(preset: { repo: string; target: CiTarget } | null): WizardState {
  return {
    step: 0,
    repo: preset?.repo ?? null,
    target: preset?.target ?? "gha",
    triggers: DEFAULT_TRIGGERS,
    postAs: "github_review",
    ciFileEdit: null,
    editsReplaced: false,
    selectedPath: null,
    method: "open_pr",
  };
}

/** The CI file is generated from repo, target, triggers and posting mode: changing one regenerates it,
 *  so a manual edit is dropped and the wizard says so. */
function regenerated(prev: WizardState, next: WizardState): WizardState {
  return prev.ciFileEdit === null ? next : { ...next, ciFileEdit: null, editsReplaced: true };
}

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case "goTo":
      return { ...state, step: Math.min(Math.max(action.step, 0), LAST_STEP) };
    case "choose": {
      const next: WizardState = {
        ...state,
        repo: action.repo ?? state.repo,
        target: action.target ?? state.target,
        postAs: action.postAs ?? state.postAs,
      };
      const changed =
        next.repo !== state.repo || next.target !== state.target || next.postAs !== state.postAs;
      return changed ? regenerated(state, next) : state;
    }
    case "toggleTrigger": {
      const on = state.triggers.includes(action.trigger);
      // At least one trigger stays on (decision Q15).
      if (on && state.triggers.length === 1) return state;
      const triggers = CI_TRIGGERS.filter((t) => (t === action.trigger ? !on : state.triggers.includes(t)));
      return regenerated(state, { ...state, triggers });
    }
    case "editCiFile":
      return { ...state, ciFileEdit: action.contents, editsReplaced: false };
    case "selectFile":
      return { ...state, selectedPath: action.path };
    case "method":
      return { ...state, method: action.method };
  }
}
