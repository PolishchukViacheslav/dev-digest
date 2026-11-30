import React from "react";
import { Icon } from "../icons";
import type { DropdownItemDef, DropdownTriggerProps } from "./types";

/** The menu items inside an open menu, in order. */
const menuItemsOf = (menu: HTMLElement | null) =>
  Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

const itemStyle = (hover: boolean, muted: boolean | undefined): React.CSSProperties => ({
  display: "flex",
  alignItems: "center",
  gap: 10,
  flex: 1,
  minWidth: 0,
  width: "100%",
  padding: "8px 10px",
  borderRadius: 6,
  border: "none",
  background: hover ? "var(--bg-hover)" : "transparent",
  color: muted ? "var(--text-secondary)" : "var(--text-primary)",
  fontSize: 14,
  fontWeight: 500,
  textAlign: "left",
  cursor: "pointer",
});

const removeStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: 6,
  borderRadius: 5,
  border: "none",
  background: "transparent",
  color: "var(--text-muted)",
  flexShrink: 0,
  cursor: "pointer",
};

function DropdownItem({ it, onClose }: { it: DropdownItemDef; onClose: () => void }) {
  const [h, setH] = React.useState(false);
  const I = it.icon ? Icon[it.icon] : null;
  const item = (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      // An item without an action (e.g. an informational line) is announced but does nothing.
      aria-disabled={it.onClick ? undefined : true}
      onMouseEnter={() => setH(true)}
      onMouseLeave={() => setH(false)}
      onClick={() => {
        if (!it.onClick) return;
        it.onClick();
        onClose();
      }}
      style={itemStyle(h, it.muted)}
    >
      {I && <I aria-hidden="true" size={14} style={{ color: "var(--text-muted)", flexShrink: 0 }} />}
      <span style={{ flex: 1 }}>{it.label}</span>
      {it.hint && <span style={{ fontSize: 12, color: "var(--text-muted)" }}>{it.hint}</span>}
    </button>
  );
  if (!it.onRemove) return item;
  const onRemove = it.onRemove;
  // The remove action is its own menu item next to the row (a button can't hold another button).
  return (
    <div role="none" style={{ display: "flex", alignItems: "center", gap: 2 }}>
      {item}
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        aria-label={it.removeLabel ?? "Remove"}
        title={it.removeLabel ?? "Remove"}
        onClick={() => {
          onRemove();
          onClose();
        }}
        style={removeStyle}
      >
        <Icon.Trash aria-hidden="true" size={13} />
      </button>
    </div>
  );
}

/**
 * Menu button. `trigger` renders the button and must spread the props it receives onto it (they carry
 * the click handler, ref and ARIA state). Opening focuses the first item; ↑/↓, Home and End move between
 * items; Escape closes and returns focus to the trigger; Tab closes and moves on; a click outside closes.
 */
export function Dropdown({
  trigger,
  items,
  align = "left",
  width = 230,
}: {
  trigger: (props: DropdownTriggerProps) => React.ReactNode;
  items: DropdownItemDef[];
  align?: "left" | "right";
  width?: number;
}) {
  const [open, setOpen] = React.useState(false);
  // Which end of the menu gets focus when it opens (ArrowUp on the trigger starts at the last item).
  const [startAt, setStartAt] = React.useState<"first" | "last">("first");
  const ref = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const baseId = React.useId();
  const triggerId = `${baseId}-trigger`;
  const menuId = `${baseId}-menu`;

  React.useEffect(() => {
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const list = menuItemsOf(menuRef.current);
    (startAt === "last" ? list[list.length - 1] : list[0])?.focus();
  }, [open, startAt]);

  const openAt = (at: "first" | "last") => {
    setStartAt(at);
    setOpen(true);
  };
  const closeAndRefocus = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };

  const onTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      openAt(e.key === "ArrowDown" ? "first" : "last");
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  };

  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const list = menuItemsOf(menuRef.current);
    const i = list.indexOf(document.activeElement as HTMLElement);
    const focusAt = (n: number) => list[(n + list.length) % list.length]?.focus();
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusAt(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusAt(i < 0 ? -1 : i - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusAt(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusAt(-1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeAndRefocus();
    } else if (e.key === "Tab") {
      // Close and let Tab move on from the trigger, as if the menu had not been opened.
      closeAndRefocus();
    }
  };

  return (
    <div ref={ref} style={{ position: "relative", display: "inline-block" }}>
      {trigger({
        ref: triggerRef,
        id: triggerId,
        onClick: () => (open ? setOpen(false) : openAt("first")),
        onKeyDown: onTriggerKeyDown,
        "aria-haspopup": "menu",
        "aria-expanded": open,
        "aria-controls": open ? menuId : undefined,
      })}
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          onKeyDown={onMenuKeyDown}
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            [align]: 0,
            width,
            background: "var(--bg-elevated)",
            border: "1px solid var(--border-strong)",
            borderRadius: 9,
            boxShadow: "var(--shadow-modal)",
            padding: 6,
            zIndex: 40,
            animation: "ddpop .12s ease",
          }}
        >
          {items.map((it, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a menu is a fixed list per open; dividers have no label to key on
            <React.Fragment key={i}>
              {it.divider ? (
                <hr style={{ height: 1, border: 0, background: "var(--border)", margin: "6px 0" }} />
              ) : (
                <DropdownItem it={it} onClose={closeAndRefocus} />
              )}
            </React.Fragment>
          ))}
        </div>
      )}
    </div>
  );
}
