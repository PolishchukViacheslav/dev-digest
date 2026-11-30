/* PRFindings — FINDINGS cell of a PR list row: one coloured "icon + count" per
   severity found by the PR's latest review (e.g. ⓘ1 ⚠4), same icons as the PR
   timeline. "—" until the PR is reviewed, and when the review found nothing.
   Counts arrive with the list row (GET /repos/:id/pulls).
   The counts are a link to the PR (like the rest of the row). Hover or keyboard focus
   opens the same findings popover as the timeline, with the latest review's findings
   (GET /pulls/:id/reviews, loaded on first open). The card is position:fixed (so the
   table card's overflow:hidden doesn't clip it) and rendered right after the link, so
   Tab moves from the counts into the card. Leaving trigger + card (pointer or focus),
   Escape, scroll or resize close it. Clicking a finding opens the PR on its Findings tab. */
"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { PrMeta } from "@/lib/types";
import { useGetPrReviews } from "@/lib/hooks/useGetPrReviews";
import { FindingsPopoverCard } from "../../[number]/_components/FindingsPopoverCard";
import { FINDINGS_FIELDS } from "../../constants";
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS } from "./constants";
import { popoverPosition, type PopoverPosition } from "./helpers";
import { s } from "./styles";

export function PRFindings({ pr, repoId }: { pr: PrMeta; repoId: string }) {
  const t = useTranslations("prReview");
  const router = useRouter();
  const [pos, setPos] = React.useState<PopoverPosition | null>(null);
  const triggerRef = React.useRef<HTMLAnchorElement | null>(null);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set while focus is moved back to the trigger after Escape, so that focus doesn't reopen the card.
  const skipFocusOpen = React.useRef(false);
  const popoverId = React.useId();
  const open = pos !== null;
  const prHref = `/repos/${repoId}/pulls/${pr.number}`;

  const reviews = useGetPrReviews(open ? (pr.id ?? null) : null);
  const latest = reviews.data?.find((r) => r.kind === "review");
  const findings = latest?.findings ?? [];

  const clearTimer = React.useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, []);
  const close = React.useCallback(() => {
    clearTimer();
    setPos(null);
  }, [clearTimer]);
  // Short delays: the pointer sweeping down the column doesn't open (and fetch) every
  // row, and it can cross the gap between trigger and card without closing it.
  const scheduleOpen = React.useCallback(
    (delay: number) => {
      clearTimer();
      timer.current = setTimeout(() => {
        const el = triggerRef.current;
        if (!el) return;
        setPos(
          popoverPosition(el.getBoundingClientRect(), {
            width: window.innerWidth,
            height: window.innerHeight,
          }),
        );
      }, delay);
    },
    [clearTimer],
  );
  const scheduleClose = React.useCallback(() => {
    clearTimer();
    timer.current = setTimeout(() => setPos(null), HOVER_CLOSE_DELAY_MS);
  }, [clearTimer]);

  React.useEffect(() => clearTimer, [clearTimer]);

  // While open: Escape, a click outside trigger + card, page scroll or resize close it.
  React.useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node &&
      (triggerRef.current?.contains(target) || popoverRef.current?.contains(target));
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const focusInCard = popoverRef.current?.contains(document.activeElement) ?? false;
      close();
      if (focusInCard) {
        skipFocusOpen.current = true;
        triggerRef.current?.focus();
      }
    };
    const onDown = (e: MouseEvent) => {
      if (!inside(e.target)) close();
    };
    // The card is position:fixed, so it would drift from its row on scroll. Scrolling
    // the card's own list must not close it.
    const onScroll = (e: Event) => {
      if (!inside(e.target)) close();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", close);
    };
  }, [open, close]);

  const levels = FINDINGS_FIELDS.map(({ sev, field }) => ({ sev, count: pr[field] ?? 0 })).filter(
    (l) => l.count > 0,
  );

  if (levels.length === 0) return <span style={s.muted}>—</span>;

  const total = levels.reduce((n, l) => n + l.count, 0);
  const countsLabel = levels
    .map(({ sev, count }) =>
      t("panel.severityFilter.count", { count, label: t(`panel.severityFilter.levels.${sev}`) }),
    )
    .join(", ");
  // Until the reviews load, the header uses the list row's counts.
  const header = t("list.findingsPopover.header", { count: reviews.data ? findings.length : total });

  const onFocusIn = () => {
    if (skipFocusOpen.current) {
      skipFocusOpen.current = false;
      return;
    }
    scheduleOpen(0);
  };
  // Focus moving between the trigger and the card keeps it open; leaving both closes it.
  const onFocusOut = (e: React.FocusEvent) => {
    const next = e.relatedTarget;
    if (next instanceof Node && (triggerRef.current?.contains(next) || popoverRef.current?.contains(next))) {
      return;
    }
    scheduleClose();
  };

  return (
    <>
      <Link
        ref={triggerRef}
        href={prHref}
        aria-label={`${countsLabel} · ${t("list.findingsPopover.open")}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onMouseEnter={() => scheduleOpen(open ? 0 : HOVER_OPEN_DELAY_MS)}
        onMouseLeave={scheduleClose}
        onFocus={onFocusIn}
        onBlur={onFocusOut}
        style={s.trigger}
      >
        {levels.map(({ sev, count }) => {
          const I = Icon[SEV[sev].icon];
          return (
            <span key={sev} style={s.count(SEV[sev].c)}>
              <I aria-hidden="true" size={13} />
              <span className="tnum">{count}</span>
            </span>
          );
        })}
      </Link>

      {pos && (
        <div
          ref={popoverRef}
          id={popoverId}
          role="dialog"
          aria-label={header}
          style={s.popover(pos)}
          onMouseEnter={clearTimer}
          onMouseLeave={scheduleClose}
          onFocus={clearTimer}
          onBlur={onFocusOut}
        >
          <FindingsPopoverCard
            header={header}
            findings={findings}
            itemTitle={t("list.findingsPopover.goToFinding")}
            onSelect={() => {
              close();
              router.push(`${prHref}?tab=findings`);
            }}
            placeholder={<FindingsPlaceholder isError={reviews.isError} isLoaded={!!reviews.data} />}
          />
        </div>
      )}
    </>
  );
}

/** Shown in the popover when there are no findings to list: still loading, failed, or
 *  loaded with none (the row's counts can be stale, e.g. right after a review was deleted). */
function FindingsPlaceholder({ isError, isLoaded }: { isError: boolean; isLoaded: boolean }) {
  const t = useTranslations("prReview");
  if (isError) return t("list.findingsPopover.error");
  if (isLoaded) return t("list.findingsPopover.empty");
  return t("list.findingsPopover.loading");
}
