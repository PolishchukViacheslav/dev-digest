import { useTranslations } from "next-intl";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { layoutGraph } from "./helpers";
import { g, s } from "./styles";

interface BlastGraphProps {
  data: Pick<BlastRadiusResponse, "downstream">;
}

const LEGEND = [
  { key: "symbol", color: "var(--accent)" },
  { key: "callers", color: "var(--border-strong)" },
  { key: "endpoints", color: "var(--accent)" },
] as const;

export function BlastGraph({ data }: BlastGraphProps) {
  const t = useTranslations("blast");
  const layout = layoutGraph(data);

  if (layout.nodes.length === 0) return <p style={s.muted}>{t("graph.empty")}</p>;

  return (
    <>
      <div style={g.scroll}>
        <svg
          role="img"
          aria-label={t("graph.ariaLabel")}
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={g.svg}
        >
          {layout.edges.map((edge) => (
            <path key={edge.id} d={edge.d} style={g.edge} />
          ))}
          {layout.nodes.map((node) => (
            <g key={node.id}>
              <title>{node.title}</title>
              <rect
                x={node.x}
                y={node.y}
                width={node.width}
                height={node.height}
                rx={8}
                style={g.node(node.kind)}
              />
              <text
                className="mono"
                x={node.x + node.width / 2}
                y={node.y + node.height / 2}
                textAnchor="middle"
                dominantBaseline="central"
                style={g.nodeText}
              >
                {node.label}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <ul style={g.legend}>
        {LEGEND.map((item) => (
          <li key={item.key} style={g.legendItem}>
            <span aria-hidden="true" style={g.legendDot(item.color)} />
            {t(`graph.legend.${item.key}`)}
          </li>
        ))}
      </ul>
    </>
  );
}
