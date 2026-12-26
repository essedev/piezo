import { say } from "@engine/locale";

/** The one characteristic that matters when choosing a patch: does it play when you press start? */
export function MovesTag({ moves }: { moves: boolean }) {
  return (
    <span
      className={`flex shrink-0 items-center gap-1.5 font-mono text-[10px] ${
        moves ? "text-accent" : "text-ink-faint"
      }`}
    >
      <span
        className={`size-1.5 rounded-full ${moves ? "bg-accent" : "border border-ink-faint"}`}
        aria-hidden
      />
      {moves ? say("plays on its own", "suona da sola") : say("for you to play", "da suonare")}
    </span>
  );
}
