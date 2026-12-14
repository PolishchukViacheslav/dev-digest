/** Locale date-time of an ISO timestamp; an unparsable value is shown as is. */
export function formatRunTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString();
}
