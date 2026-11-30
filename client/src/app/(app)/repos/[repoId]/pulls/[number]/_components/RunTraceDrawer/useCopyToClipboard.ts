import React from "react";

/**
 * Copy text to the clipboard and flag `copied` for `resetMs`. The flag is set only after
 * the write succeeds (it fails without permission or outside a secure context), and a
 * new copy restarts the timer instead of stacking another one.
 */
export function useCopyToClipboard(resetMs: number) {
  const [copied, setCopied] = React.useState(false);
  const timer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  React.useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    clearTimeout(timer.current);
    setCopied(true);
    timer.current = setTimeout(() => setCopied(false), resetMs);
  };

  return { copied, copy };
}
