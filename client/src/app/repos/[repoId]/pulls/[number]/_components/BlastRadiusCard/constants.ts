/** Symbol rows open by default; the rest start collapsed (hub symbols have long chip rows). */
export const DEFAULT_OPEN_ROWS = 3;

/** Graph geometry (viewBox units). Columns: changed symbols · callers · endpoints/crons. */
export const GRAPH = {
  width: 720,
  pad: 8,
  nodeWidth: 200,
  nodeHeight: 34,
  rowGap: 14,
  /** Average glyph width of the 12px mono labels, used to truncate before the node edge. */
  charWidth: 7.3,
  labelPad: 12,
} as const;

export const VIEWS = ["tree", "graph"] as const;
export type BlastView = (typeof VIEWS)[number];
