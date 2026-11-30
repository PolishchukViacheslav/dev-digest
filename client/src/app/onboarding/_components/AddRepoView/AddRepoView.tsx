/* AddRepoView — add-repository screen body. URL only. API keys (OpenAI /
   Anthropic / GitHub PAT) are NOT entered here; they live in Settings → API
   Keys and don't change per repo. Escapable: Esc or the close button returns
   to the app. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button, Icon, IconBtn, Kbd, TextInput, FormField, SETTINGS_ITEM } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useAddRepo } from "@/lib/hooks/useAddRepo";
import { routes } from "@/lib/routes";
import { s } from "./styles";

export function AddRepoView() {
  const t = useTranslations("common");
  const router = useRouter();
  const [repoUrl, setRepoUrl] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const errorId = React.useId();
  const addRepo = useAddRepo();

  const close = React.useCallback(() => router.push(routes.home()), [router]);

  // Escapable (the footer advertises Esc — make it real).
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);

  const submit = async () => {
    // The button is disabled while cloning, but Enter in the field reaches here too:
    // without this guard a second Enter sends a second POST /repos.
    if (!repoUrl.trim() || addRepo.isPending) return;
    setError(null);
    try {
      const repo = await addRepo.mutateAsync({ url: repoUrl.trim() });
      router.push(routes.pulls(repo.id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("addRepo.addFailed"));
    }
  };

  return (
    <div style={s.page}>
      <div style={s.brand}>
        <div style={s.logo}>
          <Icon.Layers size={17} style={s.logoIcon} />
        </div>
        <span style={s.brandName}>DevDigest</span>
      </div>

      <div style={s.card}>
        <div style={s.close}>
          <IconBtn icon="X" label={t("actions.close")} onClick={close} />
        </div>

        {/* "Add a repository" and "Repository URL" are e2e anchors (flow 06). */}
        <h1 style={s.title}>{t("addRepo.title")}</h1>
        <p style={s.lede}>
          {t.rich("addRepo.lede", {
            settings: (chunks) => (
              <Link href={SETTINGS_ITEM.href} style={s.settingsLink}>
                {chunks}
              </Link>
            ),
          })}
        </p>

        <FormField label={t("addRepo.urlLabel")} hint={t("addRepo.urlHint")}>
          <TextInput
            value={repoUrl}
            onChange={setRepoUrl}
            mono
            placeholder={t("addRepo.urlPlaceholder")}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onKeyDown={(e) => {
              if (e.key === "Enter") submit();
            }}
          />
        </FormField>

        {error && (
          <div
            id={errorId}
            role="alert"
            style={s.error}
          >
            <Icon.XCircle aria-hidden="true" size={16} style={s.errorIcon} />
            <span style={s.errorText}>{error}</span>
          </div>
        )}

        <div style={s.actions}>
          <Button kind="ghost" size="md" onClick={close}>
            {t("actions.cancel")}
          </Button>
          <div style={s.spacer} />
          <Button
            kind="primary"
            size="md"
            icon="Plus"
            onClick={submit}
            disabled={!repoUrl.trim() || addRepo.isPending}
          >
            {addRepo.isPending ? t("addRepo.cloning") : t("addRepo.submit")}
          </Button>
        </div>
      </div>

      <p style={s.footnote}>
        <Icon.Lock size={12} /> {t.rich("addRepo.footnote", { kbd: (chunks) => <Kbd>{chunks}</Kbd> })}
      </p>
    </div>
  );
}
