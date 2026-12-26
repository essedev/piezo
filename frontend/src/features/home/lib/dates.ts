// When a saved patch last changed, in the words the main menu uses: "today 14:05",
// "yesterday 9:30", "12 Nov 14:05", or with the year when it is not this one.
import { say } from "@engine/locale";
import { formatDate } from "../../../lib/locale";

const time = (date: Date) => formatDate(date, { hour: "2-digit", minute: "2-digit" });
const day = (date: Date) => formatDate(date, { day: "numeric", month: "short" });
const dayYear = (date: Date) =>
  formatDate(date, { day: "numeric", month: "short", year: "numeric" });

function startOfDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** The moment, relative to now: today and yesterday by name, older days by date. */
export function formatModified(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  if (days === 0) return say(`today ${time(date)}`, `oggi ${time(date)}`);
  if (days === 1) return say(`yesterday ${time(date)}`, `ieri ${time(date)}`);
  if (date.getFullYear() === now.getFullYear()) return `${day(date)} ${time(date)}`;
  return dayYear(date);
}
