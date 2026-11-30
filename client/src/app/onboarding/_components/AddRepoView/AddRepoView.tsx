/* AddRepoView — add-repository screen body. URL only. API keys (OpenAI /
   Anthropic / GitHub PAT) are NOT entered here; they live in Settings → API
   Keys and don't change per repo. Escapable: Esc or the close button returns
   to the app. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Icon, IconBtn, Kbd, TextInput, FormField, SETTINGS_ITEM } from "@devdigest/ui";
import { useAddRepo } from "@/lib/hooks/useAddRepo";
import { ApiError } from "@/lib/api";
import { s } from "./styles";

export function AddRepoView() {
  const router = useRouter();
  const [repoUrl, setRepoUrl] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const errorId = React.useId();
  const addRepo = useAddRepo();

  const close = React.useCallback(() => router.push("/"), [router]);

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
      router.push(`/repos/${repo.id}/pulls`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not add repository");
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
          <IconBtn icon="X" label="Close" onClick={close} />
        </div>

        <h1 style={s.title}>Add a repository</h1>
        <p style={s.lede}>
          Paste a GitHub repository URL — DevDigest clones it locally and imports open PRs.
          API keys aren’t needed here; set them once in{" "}
          <Link href={SETTINGS_ITEM.href} style={s.settingsLink}>
            Settings → API Keys
          </Link>
          .
        </p>

        <FormField label="Repository URL" hint="e.g. https://github.com/acme/payments-api">
          <TextInput
            value={repoUrl}
            onChange={setRepoUrl}
            mono
            placeholder="https://github.com/owner/repo"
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
            Cancel
          </Button>
          <div style={s.spacer} />
          <Button
            kind="primary"
            size="md"
            icon="Plus"
            onClick={submit}
            disabled={!repoUrl.trim() || addRepo.isPending}
          >
            {addRepo.isPending ? "Cloning…" : "Add repository"}
          </Button>
        </div>
      </div>

      <p style={s.footnote}>
        <Icon.Lock size={12} /> API keys live in Settings · <Kbd>esc</Kbd> to close
      </p>
    </div>
  );
}
