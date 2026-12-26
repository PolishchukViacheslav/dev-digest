import { useTranslations } from "next-intl";
import { Button, Dropdown } from "@devdigest/ui";
import { STATS_PERIODS, type StatsPeriod } from "@/lib/agentStats";

/** The "30 days" period menu: 7 / 30 / 90 days (decision Q14). */
export function PeriodPicker({
  days,
  onChange,
}: {
  days: StatsPeriod;
  onChange: (days: StatsPeriod) => void;
}) {
  const t = useTranslations("agentPerformance.period");
  return (
    <Dropdown
      width={160}
      align="right"
      trigger={(props) => (
        <Button {...props} kind="ghost" size="sm" icon="Calendar" aria-label={t("button", { days })}>
          {t("days", { days })}
        </Button>
      )}
      items={STATS_PERIODS.map((d) => ({
        label: t("days", { days: d }),
        icon: d === days ? "Check" : undefined,
        onClick: () => onChange(d),
      }))}
    />
  );
}
