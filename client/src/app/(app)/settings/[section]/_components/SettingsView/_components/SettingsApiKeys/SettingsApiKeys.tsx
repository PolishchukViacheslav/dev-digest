"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Icon, FormField, TextInput } from "@devdigest/ui";
import { useGetSecretsStatus } from "@/lib/hooks/useGetSecretsStatus";
import { useTestConnection } from "@/lib/hooks/useTestConnection";
import { ApiError } from "@/lib/api";
import type { ConnTestProvider } from "@devdigest/shared";
import { SectionTitle } from "../SectionTitle/SectionTitle";
import { KEY_ROWS } from "./constants";
import { s } from "./styles";

/** "Configured / Not set" pill driven by GET /settings/secrets-status. */
function StatusBadge({ configured }: { configured: boolean | undefined }) {
  const t = useTranslations("settings");
  if (configured === undefined) return null; // status still loading
  return (
    <span style={s.badge(configured)}>
      <span style={s.badgeDot(configured)} />
      {configured ? t("apiKeys.configured") : t("apiKeys.notSet")}
    </span>
  );
}

function KeyRow({
  label,
  provider,
  hint,
  configured,
}: {
  label: string;
  provider: ConnTestProvider;
  hint: string;
  configured: boolean | undefined;
}) {
  const t = useTranslations("settings");
  const [val, setVal] = React.useState("");
  const [reveal, setReveal] = React.useState(false);
  const test = useTestConnection();
  const [res, setRes] = React.useState<{ ok: boolean; message: string } | null>(null);
  const resultId = React.useId();
  const failed = res !== null && !res.ok;

  const run = async () => {
    setRes(null);
    try {
      const candidate = val.trim() || undefined;
      const r = await test.mutateAsync({ provider, key: candidate });
      setRes({ ok: r.ok, message: r.message });
      // The server saves a typed key only once it passes the check (S11). On
      // success it is stored — drop it from the input so the secret doesn't
      // linger in the DOM; on failure keep it so the user can fix the typo.
      if (r.ok && candidate) {
        setVal("");
        setReveal(false);
      }
    } catch (e) {
      setRes({ ok: false, message: e instanceof ApiError ? e.message : t("apiKeys.testFailed") });
    }
  };

  return (
    <FormField label={label} hint={hint} right={<StatusBadge configured={configured} />}>
      <div style={s.keyRow}>
        <div style={s.keyInput}>
          <TextInput
            value={val}
            onChange={setVal}
            mono
            type={reveal ? "text" : "password"}
            placeholder={t("apiKeys.placeholder")}
            // A revealed key must not reach cloud spellcheckers or be saved/autofilled as a password.
            autoComplete="off"
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            data-1p-ignore
            data-lpignore="true"
            aria-invalid={failed || undefined}
            aria-describedby={failed ? resultId : undefined}
            suffix={
              <button
                type="button"
                aria-label={t("apiKeys.revealKey")}
                aria-pressed={reveal}
                title={reveal ? t("apiKeys.hideKey") : t("apiKeys.revealKey")}
                onClick={() => setReveal((r) => !r)}
                style={s.revealBtn}
              >
                {reveal ? (
                  <Icon.EyeOff aria-hidden="true" size={14} />
                ) : (
                  <Icon.Eye aria-hidden="true" size={14} />
                )}
              </button>
            }
          />
        </div>
        <Button kind="secondary" size="md" onClick={run} disabled={test.isPending}>
          {test.isPending ? t("apiKeys.testing") : t("apiKeys.testConnection")}
        </Button>
      </div>
      {/* Always rendered, so screen readers announce the result when it appears. */}
      <div role="status" id={resultId}>
        {res && (
          <div style={s.result(res.ok)}>
            {res.ok ? (
              <Icon.CheckCircle aria-hidden="true" size={13} />
            ) : (
              <Icon.XCircle aria-hidden="true" size={13} />
            )}
            {res.message}
          </div>
        )}
      </div>
    </FormField>
  );
}

export function SettingsApiKeys() {
  const t = useTranslations("settings");
  const { data: status } = useGetSecretsStatus();
  return (
    <div style={s.wrap}>
      <SectionTitle title={t("apiKeys.title")} body={t("apiKeys.body")} />
      {KEY_ROWS.map((row) => (
        <KeyRow
          key={row.provider}
          label={t(row.labelKey)}
          provider={row.provider}
          hint={t(row.hintKey)}
          configured={status?.[row.provider]}
        />
      ))}
    </div>
  );
}
