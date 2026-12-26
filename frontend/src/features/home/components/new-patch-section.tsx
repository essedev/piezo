import type { UseQueryResult } from "@tanstack/react-query";
import { say } from "@engine/locale";
import { errorMessage } from "../../../lib/api-client";
import { MovesTag } from "../../documents/components/moves-tag";
import type { ReadyDemo } from "../../documents/hooks/use-demos";
import type { Demo } from "../../documents/lib/api";
import { Section, SectionNote } from "./section";

interface Props {
  query: UseQueryResult<Demo[]>;
  demos: ReadyDemo[] | undefined;
  onEmpty: () => void;
  onDemo: (demo: ReadyDemo) => void;
}

/** "Nuova patch": an empty one, or one of the demos with what it teaches. */
export function NewPatchSection({ query, demos, onEmpty, onDemo }: Props) {
  return (
    <Section title={say("New patch", "Nuova patch")}>
      <ul aria-label={say("New patch", "Nuova patch")} className="divide-y divide-line/60">
        <Choice
          name={say("Empty patch", "Patch vuota")}
          description={say(
            "Start from nothing and add modules from the catalog.",
            "Parti da zero e aggiungi i moduli dal catalogo.",
          )}
          onClick={onEmpty}
        />
        {demos?.map((demo) => (
          <Choice
            key={demo.id}
            name={demo.title}
            description={demo.description}
            tag={<MovesTag moves={demo.moves} />}
            onClick={() => onDemo(demo)}
          />
        ))}
      </ul>
      {query.isPending && <SectionNote>{say("Loading the demos…", "Carico le demo…")}</SectionNote>}
      {query.isError && (
        <SectionNote error>
          {say("Demos not available:", "Demo non disponibili:")} {errorMessage(query.error)}
        </SectionNote>
      )}
      {demos?.length === 0 && (
        <SectionNote>{say("No demos available.", "Nessuna demo disponibile.")}</SectionNote>
      )}
    </Section>
  );
}

function Choice(props: {
  name: string;
  description: string;
  tag?: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={props.onClick}
        className="flex w-full cursor-pointer flex-col gap-1 px-4 py-2.5 text-left hover:bg-panel-head/60 focus-visible:bg-panel-head focus-visible:outline-none"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="text-[13.5px] text-ink">{props.name}</span>
          {props.tag}
        </span>
        <span className="text-[12px] leading-snug text-ink-muted">{props.description}</span>
      </button>
    </li>
  );
}
