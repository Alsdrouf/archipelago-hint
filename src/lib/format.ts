const DATE_TIME: Intl.DateTimeFormat = new Intl.DateTimeFormat(undefined, {
  dateStyle: "medium",
  timeStyle: "short",
});

/** In English, as the rest of the website. */
const AGO: Intl.RelativeTimeFormat = new Intl.RelativeTimeFormat("en", {
  style: "short",
});

/** Takes ISO 8601. */
export function formatTime(time: string): string {
  return DATE_TIME.format(new Date(time));
}

/** Such as "2 hours ago". Takes seconds since 1970. */
export function formatAgo(
  time: number,
  now: number = Date.now() / 1000,
): string {
  const minutes: number = Math.floor((now - time) / 60);
  if (minutes < 1) return "just now";
  if (minutes < 60) return AGO.format(-minutes, "minute");
  if (minutes < 24 * 60) return AGO.format(-Math.floor(minutes / 60), "hour");
  return AGO.format(-Math.floor(minutes / (24 * 60)), "day");
}

/** Such as "3 h 20 min". */
export function formatDuration(seconds: number): string {
  const minutes: number = Math.round(seconds / 60);
  if (minutes < 60) return `${String(minutes)} min`;
  const hours: number = Math.floor(minutes / 60);
  if (hours < 48) return `${String(hours)} h ${String(minutes % 60)} min`;
  return `${String(Math.floor(hours / 24))} d ${String(hours % 24)} h`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1000) return `${String(bytes)} B`;
  if (bytes < 1_000_000) return `${(bytes / 1000).toFixed(0)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}
