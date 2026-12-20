"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { Agent, CiTarget, CiTrigger, CiPostAs, CiExportInputBody } from "@devdigest/shared";
import { Modal, Button, Tabs, TextInput, Checkbox, Dropdown } from "@devdigest/ui";
import { ExportWizardSteps } from "@devdigest/ui";
import { useToast } from "@/lib/toast";
import { useGetCiExportPreview } from "@/lib/hooks/useGetCiExportPreview";
import { useInstallCi } from "@/lib/hooks/useInstallCi";
import { useDownloadCiZip } from "@/lib/hooks/useDownloadCiZip";
import { TargetStep } from "./TargetStep";
import { PreviewStep } from "./PreviewStep";
import { ConfigureStep } from "./ConfigureStep";
import { InstallStep } from "./InstallStep";
import { s } from "./styles";

const STEPS = ["target", "preview", "configure", "install"] as const;

/** Export wizard — multi-step flow for exporting agent to CI. */
export function ExportWizard({ agent, onClose }: { agent: Agent; onClose: () => void }) {
  const t = useTranslations("ci.exportWizard");
  const toast = useToast();

  const [step, setStep] = React.useState<"target" | "preview" | "configure" | "install">("target");
  const [repo, setRepo] = React.useState("");
  const [target, setTarget] = React.useState<CiTarget>("gha");
  const [triggers, setTriggers] = React.useState<CiTrigger[]>(["opened", "synchronize"]);
  const [postAs, setPostAs] = React.useState<CiPostAs>("github_review");
  const [ciFileOverride, setCiFileOverride] = React.useState<string | null>(null);
  const [action, setAction] = React.useState<"open_pr" | "zip">("open_pr");

  const input: CiExportInputBody = {
    repo,
    target,
    triggers,
    post_as: postAs,
    ci_file_override: ciFileOverride,
  };

  const preview = useGetCiExportPreview(agent.id, input, step !== "target" && repo.trim() !== "");
  const install = useInstallCi();
  const downloadZip = useDownloadCiZip();

  const handleInstall = async () => {
    if (action === "open_pr") {
      install.mutate(
        { agentId: agent.id, input: { ...input, action: "open_pr" } },
        {
          onSuccess: () => {
            toast.success("PR opened successfully");
            onClose();
          },
          onError: (err: unknown) => {
            toast.error(err instanceof Error ? err.message : "Installation failed");
          },
        },
      );
    } else {
      downloadZip.mutate(
        { agentId: agent.id, input: { ...input, action: "zip" } },
        {
          onSuccess: (blob: Blob) => {
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `devdigest-ci-${agent.name}.zip`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);
            toast.success("ZIP downloaded");
          },
          onError: (err: unknown) => {
            toast.error(err instanceof Error ? err.message : "Download failed");
          },
        },
      );
    }
  };

  return (
    <Modal
      title={t("title")}
      subtitle={t("subtitle", { agentName: agent.name })}
      onClose={onClose}
      width={720}
    >
      <div style={s.content}>
        <ExportWizardSteps
          step={STEPS.indexOf(step)}
          labels={STEPS.map((id) => t(`steps.${id}`))}
        />

        {step === "target" && (
          <TargetStep
            repo={repo}
            setRepo={setRepo}
            target={target}
            setTarget={setTarget}
            onNext={() => setStep("preview")}
          />
        )}

        {step === "preview" && (
          <PreviewStep
            files={preview.data?.files ?? null}
            error={preview.error}
            onBack={() => setStep("target")}
            onNext={() => setStep("configure")}
          />
        )}

        {step === "configure" && (
          <ConfigureStep
            triggers={triggers}
            setTriggers={setTriggers}
            postAs={postAs}
            setPostAs={setPostAs}
            onBack={() => setStep("preview")}
            onNext={() => setStep("install")}
          />
        )}

        {step === "install" && (
          <InstallStep
            action={action}
            setAction={setAction}
            onInstall={handleInstall}
            onBack={() => setStep("configure")}
            isLoading={install.isPending || downloadZip.isPending}
            error={install.error || downloadZip.error}
          />
        )}
      </div>
    </Modal>
  );
}
