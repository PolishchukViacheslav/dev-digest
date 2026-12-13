import type React from "react";
import type { InheritedDoc } from "@devdigest/shared";

/** A failed save: for a rejected list, why each path was refused (empty for any other failure). */
export interface SaveError {
  reasons: { path: string; reason: string }[];
}

export type ProjectDocPickerProps = {
  /** The saved paths, in attach order. */
  attached: string[];
  /** Called with the whole new ordered list and the selected repo (what the server validates against). */
  onChange: (paths: string[], repoId: string) => void;
  /** Documents the owner receives through other owners (an agent's skills); read-only. */
  inherited?: InheritedDoc[];
  heading: string;
  /** Line under the token total. */
  footerNote?: string;
  /** The last save failed; the list shows the saved paths again. */
  saveError?: SaveError | null;
  /** Extra boxes rendered above the footer. */
  children?: React.ReactNode;
};
