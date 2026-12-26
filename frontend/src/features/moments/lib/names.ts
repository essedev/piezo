// What a moment is called where it has no title of its own.
import { say } from "@engine/locale";
import { formatModified } from "../../home/lib/dates";

/** The name of a moment in lists and titles: its title, or when it was saved. */
export function momentName(moment: { title: string | null; created_at: string }): string {
  return (
    moment.title ??
    say(
      `Moment of ${formatModified(moment.created_at)}`,
      `Momento ${formatModified(moment.created_at)}`,
    )
  );
}
