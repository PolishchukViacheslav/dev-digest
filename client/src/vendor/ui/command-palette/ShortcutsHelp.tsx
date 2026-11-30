import { Kbd } from "../primitives";
import { SHORTCUTS } from "../nav";
import { useDialog } from "../kit/useDialog";

export function ShortcutsHelp({ open, onClose }: { open: boolean; onClose: () => void }) {
  // Escape closes; focus moves to the panel on open and back to where it was on close.
  const dialog = useDialog({ open, onClose });
  if (!open) return null;
  const groups = Array.from(new Set(SHORTCUTS.map((s) => s.group)));
  return (
    <div
      style={{ position: "fixed", inset: 0, display: "grid", placeItems: "center", zIndex: 60, padding: 28 }}
    >
      {/* Mouse-only shortcut: keyboard users close with Escape. */}
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{ position: "absolute", inset: 0, background: "rgba(0,0,0,0.5)" }}
      />
      <div
        ref={dialog.panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={dialog.titleId}
        tabIndex={-1}
        onKeyDown={dialog.onKeyDown}
        style={{
          outline: "none",
          position: "relative",
          width: 520,
          maxWidth: "100%",
          background: "var(--bg-elevated)",
          border: "1px solid var(--border-strong)",
          borderRadius: 12,
          boxShadow: "var(--shadow-modal)",
          padding: 24,
          animation: "ddpop .14s ease",
        }}
      >
        <div id={dialog.titleId} style={{ fontSize: 16, fontWeight: 700, marginBottom: 18 }}>
          Keyboard shortcuts
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "18px 24px" }}>
          {groups.map((g) => (
            <div key={g}>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: "0.06em",
                  textTransform: "uppercase",
                  color: "var(--text-muted)",
                  marginBottom: 10,
                }}
              >
                {g}
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {SHORTCUTS.filter((s) => s.group === g).map((s) => (
                  <div key={s.label} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
                    <span style={{ flex: 1, color: "var(--text-secondary)" }}>{s.label}</span>
                    {s.keys.split(" ").map((k, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: a key's place in the sequence is its identity ("g g" repeats a key)
                      <Kbd key={i}>{k}</Kbd>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
