"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Agent, CiTarget } from "@devdigest/shared";
import { Button, ExportWizardSteps, Modal } from "@devdigest/ui";
import { useDownloadCiZip } from "@/lib/hooks/useDownloadCiZip";
import { useGetCiExportPreview } from "@/lib/hooks/useGetCiExportPreview";
import { useInstallCi } from "@/lib/hooks/useInstallCi";
import { useActiveRepo } from "@/lib/repo-context";
import { ConfigureStep } from "./ConfigureStep";
import { InstallResult } from "./InstallResult";
import { InstallStep } from "./InstallStep";
import { PreviewStep } from "./PreviewStep";
import { TargetStep } from "./TargetStep";
import { LAST_STEP, STEP_KEYS } from "./constants";
import { saveBlob, zipFileName } from "./helpers";
import { initialWizardState, wizardReducer } from "./wizardState";
import { s } from "./styles";

type ExportWizardProps = {
  agent: Agent;
  /** "Update CI config": the installation to re-export (its repository and target). */
  preset: { repo: string; target: CiTarget } | null;
  onClose: () => void;
};

/** "Export to CI": Target → Preview → Configure → Install, then the PR link or the zip note.
 *  A failed Install keeps the wizard open with every choice and edit (CI-AC1…CI-AC7, CI-AC24). */
export function ExportWizard({ agent, preset, onClose }: ExportWizardProps) {
  const t = useTranslations("ci.exportWizard");
  const { activeRepo, repos } = useActiveRepo();
  const [state, dispatch] = React.useReducer(wizardReducer, preset, initialWizardState);

  const repo = state.repo ?? activeRepo?.full_name ?? repos[0]?.full_name ?? "";
  const choices = { repo, target: state.target, triggers: state.triggers, post_as: state.postAs };
  const preview = useGetCiExportPreview(agent.id, choices, state.step >= 1 && repo !== "");
  const install = useInstallCi();
  const downloadZip = useDownloadCiZip();

  const files = preview.data?.files ?? null;
  const selected =
    files?.find((f) => f.path === state.selectedPath) ??
    files?.find((f) => f.kind === "ci_file") ??
    files?.[0] ??
    null;
  const pending = install.isPending || downloadZip.isPending;
  const installError = state.method === "open_pr" ? install.error : downloadZip.error;
  const done = install.isSuccess || downloadZip.isSuccess;

  const canContinue = state.step === 0 ? repo !== "" : state.step === 1 ? files !== null : true;

  const goTo = (step: number) => {
    // Leaving Install drops a stale failure: the next Install shows its own outcome.
    if (state.step === LAST_STEP) {
      install.reset();
      downloadZip.reset();
    }
    dispatch({ type: "goTo", step });
  };

  const onInstall = () => {
    const vars = { agentId: agent.id, input: { ...choices, ci_file_override: state.ciFileEdit } };
    if (state.method === "open_pr") install.mutate(vars);
    else downloadZip.mutate(vars, { onSuccess: (blob) => saveBlob(blob, zipFileName(agent.name)) });
  };

  const footer = (
    <div style={s.footer}>
      {!done && state.step > 0 && (
        <Button kind="ghost" icon="ChevronLeft" disabled={pending} onClick={() => goTo(state.step - 1)}>
          {t("back")}
        </Button>
      )}
      <div style={s.footerRight}>
        {done ? (
          <Button kind="primary" onClick={onClose}>
            {t("done")}
          </Button>
        ) : state.step < LAST_STEP ? (
          <Button
            kind="primary"
            iconRight="ArrowRight"
            disabled={!canContinue}
            onClick={() => goTo(state.step + 1)}
          >
            {t("continue")}
          </Button>
        ) : (
          <Button kind="primary" icon="Check" loading={pending} onClick={onInstall}>
            {t("install")}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <Modal
      width={720}
      title={t("title")}
      subtitle={t("subtitle", { agentName: agent.name })}
      onClose={onClose}
      footer={footer}
    >
      <div style={s.stepper}>
        <ExportWizardSteps
          step={done ? STEP_KEYS.length : state.step}
          labels={STEP_KEYS.map((key) => t(`steps.${key}`))}
        />
      </div>
      <div style={s.body}>
        {done ? (
          install.isSuccess ? (
            <InstallResult method="open_pr" prUrl={install.data.pr_url} repo={repo} target={state.target} />
          ) : (
            <InstallResult method="zip" repo={repo} target={state.target} />
          )
        ) : state.step === 0 ? (
          <TargetStep
            target={state.target}
            repo={repo}
            repos={repos.map((r) => r.full_name)}
            onTarget={(target) => dispatch({ type: "choose", target })}
            onRepo={(next) => dispatch({ type: "choose", repo: next })}
          />
        ) : state.step === 1 ? (
          <PreviewStep
            files={files}
            error={preview.error}
            selected={selected}
            ciFileEdit={state.ciFileEdit}
            editsReplaced={state.editsReplaced}
            onSelect={(path) => dispatch({ type: "selectFile", path })}
            onEditCiFile={(contents) => dispatch({ type: "editCiFile", contents })}
          />
        ) : state.step === 2 ? (
          <ConfigureStep
            target={state.target}
            triggers={state.triggers}
            postAs={state.postAs}
            editsReplaced={state.editsReplaced}
            onToggleTrigger={(trigger) => dispatch({ type: "toggleTrigger", trigger })}
            onPostAs={(postAs) => dispatch({ type: "choose", postAs })}
          />
        ) : (
          <InstallStep
            repo={repo}
            fileCount={files?.length ?? 0}
            method={state.method}
            error={installError}
            onMethod={(method) => dispatch({ type: "method", method })}
          />
        )}
      </div>
    </Modal>
  );
}
