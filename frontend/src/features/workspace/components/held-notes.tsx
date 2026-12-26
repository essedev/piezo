import { say } from "@engine/locale";
import { noteName } from "../../../lib/notes";

/** The notes held right now, from any keyboard; empty and narrow when nothing plays. */
export function HeldNotes({ active }: { active: ReadonlySet<number> }) {
  return (
    <span
      role="status"
      aria-label={say("Notes played", "Note suonate")}
      className="max-w-40 truncate font-mono text-[11px] text-accent"
    >
      {[...active]
        .sort((a, b) => a - b)
        .map(noteName)
        .join(" ")}
    </span>
  );
}
