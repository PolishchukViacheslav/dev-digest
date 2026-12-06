import { useTranslations } from "next-intl";
import { VIEWS, type BlastView } from "./constants";
import { g } from "./styles";

interface ViewToggleProps {
  value: BlastView;
  onChange: (next: BlastView) => void;
}

export function ViewToggle({ value, onChange }: ViewToggleProps) {
  const t = useTranslations("blast");
  return (
    <fieldset style={g.viewToggle}>
      <legend className="dd-sr-only">{t("view.label")}</legend>
      {VIEWS.map((view) => (
        <button
          key={view}
          type="button"
          aria-pressed={value === view}
          style={g.viewOption(value === view)}
          onClick={() => onChange(view)}
        >
          {t(`view.${view}`)}
        </button>
      ))}
    </fieldset>
  );
}
