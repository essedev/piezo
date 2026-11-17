// When a saved patch last changed, in the words the main menu uses: "oggi 14:05", "ieri 9:30",
// "12 nov 14:05", or with the year when it is not this one.

const time = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });
const day = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
const dayYear = new Intl.DateTimeFormat("it-IT", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** The moment, relative to now: today and yesterday by name, older days by date. */
export function formatModified(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return `oggi ${time.format(date)}`;
  if (days === 1) return `ieri ${time.format(date)}`;
  if (date.getFullYear() === now.getFullYear()) return `${day.format(date)} ${time.format(date)}`;
  return dayYear.format(date);
}
