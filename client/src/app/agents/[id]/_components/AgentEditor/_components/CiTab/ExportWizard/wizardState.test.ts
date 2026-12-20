import { describe, expect, it } from "vitest";
import { initialWizardState, wizardReducer } from "./wizardState";

describe("wizardReducer", () => {
  it("starts at Target with GitHub Actions and the default triggers, or on the re-exported installation", () => {
    expect(initialWizardState(null)).toMatchObject({
      step: 0,
      repo: null,
      target: "gha",
      triggers: ["opened", "synchronize"],
      postAs: "github_review",
      method: "open_pr",
    });
    expect(initialWizardState({ repo: "acme/x", target: "jenkins" })).toMatchObject({
      repo: "acme/x",
      target: "jenkins",
    });
  });

  it("drops a manual CI-file edit only when a generation input really changes (Q16)", () => {
    const edited = wizardReducer(initialWizardState(null), { type: "editCiFile", contents: "mine" });
    expect(edited).toMatchObject({ ciFileEdit: "mine", editsReplaced: false });

    // Choosing the current value is not a change.
    expect(wizardReducer(edited, { type: "choose", postAs: "github_review" })).toBe(edited);

    const regenerated = wizardReducer(edited, { type: "choose", postAs: "pr_comment" });
    expect(regenerated).toMatchObject({ postAs: "pr_comment", ciFileEdit: null, editsReplaced: true });

    // Editing again clears the notice; a change without an edit sets no notice.
    const reEdited = wizardReducer(regenerated, { type: "editCiFile", contents: "again" });
    expect(reEdited.editsReplaced).toBe(false);
    expect(wizardReducer(initialWizardState(null), { type: "choose", target: "cli" }).editsReplaced).toBe(
      false,
    );
  });

  it("keeps triggers in a fixed order and at least one on (Q15)", () => {
    let state = wizardReducer(initialWizardState(null), { type: "toggleTrigger", trigger: "reopened" });
    expect(state.triggers).toEqual(["opened", "synchronize", "reopened"]);
    state = wizardReducer(state, { type: "toggleTrigger", trigger: "opened" });
    state = wizardReducer(state, { type: "toggleTrigger", trigger: "synchronize" });
    expect(state.triggers).toEqual(["reopened"]);
    expect(wizardReducer(state, { type: "toggleTrigger", trigger: "reopened" })).toBe(state);
  });

  it("clamps steps to Target…Install", () => {
    expect(wizardReducer(initialWizardState(null), { type: "goTo", step: -1 }).step).toBe(0);
    expect(wizardReducer(initialWizardState(null), { type: "goTo", step: 9 }).step).toBe(3);
  });
});
