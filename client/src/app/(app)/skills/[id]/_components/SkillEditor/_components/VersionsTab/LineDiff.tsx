/* LineDiff — old → new body as +/− lines (colour plus the sign, never colour alone). */
import { diffLines } from "./helpers";
import { s } from "./styles";

const SIGN = { add: "+ ", del: "- ", same: "  " } as const;

export function LineDiff({
  id,
  label,
  oldText,
  newText,
}: {
  id: string;
  label: string;
  oldText: string;
  newText: string;
}) {
  const lines = diffLines(oldText, newText);
  return (
    <figure id={id} style={s.diffFigure}>
      <figcaption className="dd-sr-only">{label}</figcaption>
      <pre className="mono" style={s.diff}>
        {lines.map((line, i) => (
          // Lines have no identity of their own and the list is rebuilt, never reordered.
          // biome-ignore lint/suspicious/noArrayIndexKey: see above
          <div key={i} style={s.diffLine(line.kind)}>
            {SIGN[line.kind]}
            {line.text}
          </div>
        ))}
      </pre>
    </figure>
  );
}
