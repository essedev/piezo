import { say } from "@engine/locale";
import { errorMessage } from "../../../lib/api-client";
import { useMomentMutations } from "../hooks/use-moments";
import type { MomentDetail } from "../lib/api";
import { describeFeatures } from "../lib/describe";
import { RenderPlayer } from "./render-player";

/**
 * The render of a moment: the player, what listening to it means, the measures, and a new
 * render when the engine changed since.
 */
export function RenderPanel({ moment, name }: { moment: MomentDetail; name: string }) {
  const { rerender } = useMomentMutations();
  const render = moment.render;
  if (!render) {
    return (
      <div className="flex flex-col gap-2">
        <p className="text-[12.5px] text-ink-muted">
          {say("This moment has no render yet.", "Questo momento non ha ancora un render.")}
        </p>
        <Rerender pending={rerender.isPending} onClick={() => rerender.mutate(moment.id)} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <RenderPlayer render={render} label={name} />
      <p className="text-[12px] leading-relaxed text-ink-faint">
        {say(
          "You are listening to the render: the patch played from the top by the engine, with the recorded notes. The sound is the browser's, sample by sample, but a patch that moves on its own starts from the beginning here, not from where you heard it live. The judgment is about this listening.",
          "Ascolti il render: la patch suonata da capo dal motore, con le note registrate. Il suono è quello del browser, campione per campione, ma una patch che si muove da sola qui parte dall'inizio, non dal punto in cui l'hai sentita dal vivo. Il giudizio vale per questo ascolto.",
        )}
      </p>
      {!render.current_engine && (
        <div className="flex flex-wrap items-center gap-3 rounded-block border border-warn/40 px-3 py-2">
          <p className="flex-1 text-[12.5px] text-warn">
            {say(
              "This render comes from an earlier engine: with today's engine it may sound different.",
              "Questo render è di un motore precedente: con il motore di oggi il suono può essere diverso.",
            )}
          </p>
          <Rerender pending={rerender.isPending} onClick={() => rerender.mutate(moment.id)} />
        </div>
      )}
      {rerender.isError && (
        <p role="alert" className="text-[12px] text-danger">
          {say("Render failed:", "Render non riuscito:")} {errorMessage(rerender.error)}.
        </p>
      )}
      <dl
        aria-label={say("Render measures", "Misure del render")}
        className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5"
      >
        {describeFeatures(render.features).map((m) => (
          <div key={m.label} className="contents">
            <dt className="font-mono text-[10.5px] tracking-[0.08em] text-ink-faint uppercase">
              {m.label}
            </dt>
            <dd className="text-[13px] text-ink">
              {m.value}
              {m.detail && <span className="ml-2 text-[12px] text-ink-faint">{m.detail}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Rerender({ pending, onClick }: { pending: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={pending}
      className="cursor-pointer rounded-block border border-line-strong px-3 py-1 font-mono text-[11px] tracking-[0.06em] text-ink uppercase hover:border-ink-muted disabled:cursor-wait disabled:text-ink-faint"
    >
      {pending ? say("Rendering…", "Renderizzo…") : say("Render again", "Rifai il render")}
    </button>
  );
}
