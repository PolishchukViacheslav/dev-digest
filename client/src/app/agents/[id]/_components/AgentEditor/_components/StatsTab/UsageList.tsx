import { BarRow } from "@devdigest/ui";
import { s } from "./styles";

type UsageListProps = {
  /** Label and share of runs (0..1), at most five, largest first. */
  items: Array<{ label: string; share: number }>;
  color?: string;
  emptyText: string;
};

/** Share-of-runs bars for "Most-used skills" and "Most-pulled memory" (CI-AC28). */
export function UsageList({ items, color, emptyText }: UsageListProps) {
  if (items.length === 0) return <p style={s.muted}>{emptyText}</p>;
  return (
    <div>
      {items.map((it) => {
        const pct = Math.round(it.share * 100);
        return (
          <BarRow key={it.label} label={it.label} value={pct} max={100} color={color} suffix={`${pct}%`} />
        );
      })}
    </div>
  );
}
