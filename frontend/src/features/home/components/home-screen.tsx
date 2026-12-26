import { say } from "@engine/locale";
import type { Catalog } from "@engine/piezo_engine";
import type { Patch } from "@engine/patch";
import type { DocumentActions } from "../../documents/hooks/use-document-actions";
import type { useDemos } from "../../documents/hooks/use-demos";
import type { useLibrary } from "../../documents/hooks/use-library";
import type { SavedPatchSummary } from "../../documents/lib/api";
import { Logo, Message, ToolButton } from "../../workspace/components/chrome";
import { UndoToast, type Toast } from "../../workspace/components/undo-toast";
import { DraftsSection } from "../../drafts/components/drafts-section";
import { SongsSection } from "../../songs/components/songs-section";
import { MomentsSection } from "../../moments/components/moments-section";
import { LibrarySection } from "./library-section";
import type { Listen } from "./listen-button";
import { NewPatchSection } from "./new-patch-section";
import { ResumeCard } from "./resume-card";
import { useFeatures } from "../../preferences/hooks/use-features";

interface Props {
  catalog: Catalog;
  patch: Patch;
  email: string;
  actions: DocumentActions;
  library: ReturnType<typeof useLibrary>;
  demos: ReturnType<typeof useDemos>;
  // The audio status and its panel, as in the workspace; starting it is in the open patch's card.
  audio: React.ReactNode;
  listen: Listen;
  message: string | null;
  toast: Toast | null;
  onResume: () => void;
  onOpenMoment: (id: string) => void;
  onOpenSong: (id: string) => void;
  onOpenRound: (id: string) => void;
  onDuplicate: (saved: SavedPatchSummary) => void;
  onLogout: () => void;
}

/**
 * The main menu after login: the patch open right now, "My patches", the ways to start a new
 * one, the drafts an agent proposed ("Drafts") and "My moments". Opening anything replaces
 * the live patch (undoable) and goes to the workspace.
 */
export function HomeScreen(props: Props) {
  const { actions } = props;
  const features = useFeatures();
  return (
    <div className="relative flex h-screen flex-col overflow-hidden">
      <header className="flex min-h-11 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-panel px-4 py-1.5">
        <Logo />
        <span className="font-mono text-[10.5px] tracking-[0.12em] text-ink-faint uppercase">
          {say("Main menu", "Menu principale")}
        </span>
        <div className="ml-auto flex items-center gap-4">
          {props.audio}
          <span className="hidden text-[12px] text-ink-faint sm:inline">{props.email}</span>
          <ToolButton onClick={props.onLogout}>{say("Log out", "Esci dall'account")}</ToolButton>
        </div>
      </header>
      {props.message && (
        <div className="border-b border-line bg-surface px-4 py-1.5">
          <Message text={props.message} />
        </div>
      )}
      <main className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-4 py-5 sm:px-6">
        <ResumeCard
          name={actions.name}
          document={actions.document}
          patch={props.patch}
          catalog={props.catalog}
          listen={props.listen}
          onResume={props.onResume}
        />
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <div className="flex min-w-0 flex-col gap-6">
            <LibrarySection
              library={props.library}
              catalog={props.catalog}
              actions={actions}
              onDuplicate={props.onDuplicate}
            />
            {features.on("songs") && <SongsSection onOpen={props.onOpenSong} />}
            {features.on("drafts") && <DraftsSection onOpen={props.onOpenRound} />}
            {features.on("moments") && <MomentsSection onOpen={props.onOpenMoment} />}
          </div>
          <NewPatchSection
            query={props.demos.query}
            demos={props.demos.demos}
            onEmpty={actions.newEmpty}
            onDemo={actions.openDemo}
          />
        </div>
      </main>
      {props.toast && <UndoToast toast={props.toast} />}
    </div>
  );
}
