import { useTranslations } from "next-intl";
import { tourFileUrl } from "./helpers";
import { s } from "./styles";

interface FileOpenLinkProps {
  fullName: string | null;
  sha: string | null;
  path: string;
  /** Link text; defaults to the path itself. */
  label?: string;
}

/** A link to the file at the indexed commit on GitHub, in a new tab. Renders nothing without a repo name or SHA. */
export function FileOpenLink({ fullName, sha, path, label }: FileOpenLinkProps) {
  const t = useTranslations("onboarding");
  const href = tourFileUrl(fullName, sha, path);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("openOnGithub", { path })}
      style={s.link}
    >
      {label ?? path}
    </a>
  );
}
