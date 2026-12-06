import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import { useGetPriorPrs } from "@/lib/hooks/useGetPriorPrs";
import { isHttpUrl, isoDay } from "./helpers";
import { g, s } from "./styles";

export function PriorPrs({ prId }: { prId: string }) {
  const t = useTranslations("blast");
  const bodyId = useId();
  const [open, setOpen] = useState(false);
  const { data, isLoading, isError, refetch } = useGetPriorPrs(prId);

  return (
    <div style={g.prior}>
      <button
        type="button"
        style={g.priorHeader}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon.History aria-hidden="true" size={16} style={g.priorIcon} />
        {t("prior.title")}
        {data && <span style={g.priorCount}>{data.history.length}</span>}
        <Icon.ChevronDown aria-hidden="true" size={16} style={g.priorChevron(open)} />
      </button>
      {open && (
        <div id={bodyId} style={g.priorBody}>
          {isLoading ? (
            <p style={s.muted}>{t("prior.loading")}</p>
          ) : isError || !data ? (
            <div role="alert" style={g.priorError}>
              <span>{t("prior.loadError")}</span>
              <Button size="sm" onClick={() => refetch()}>
                {t("prior.retry")}
              </Button>
            </div>
          ) : (
            <>
              {data.degraded && <p style={s.muted}>{t("prior.degraded")}</p>}
              {data.history.length === 0 ? (
                <p style={s.muted}>{t("prior.empty")}</p>
              ) : (
                <ul style={g.priorList}>
                  {data.history.map((pr) => {
                    const title = t("prior.prTitle", { number: pr.pr_number, title: pr.title });
                    return (
                      <li key={`${pr.pr_number}:${pr.sha}`} style={g.priorItem}>
                        <span style={g.priorTitle}>
                          {isHttpUrl(pr.url) ? (
                            <a href={pr.url} target="_blank" rel="noreferrer noopener" style={g.priorLink}>
                              {title}
                            </a>
                          ) : (
                            title
                          )}
                        </span>
                        <span style={g.priorMeta}>
                          {t("prior.byline", { author: pr.author, date: isoDay(pr.merged_at) })}
                        </span>
                        {pr.files_overlap.length > 0 && (
                          <span className="mono" style={g.priorFiles}>
                            {pr.files_overlap.join(", ")}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
