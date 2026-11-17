import { ReactFlowProvider } from "@xyflow/react";
import { errorMessage } from "../../../lib/api-client";
import type { EngineModule } from "../../../audio/engine-module";
import { DocumentDialogs } from "../../documents/components/document-dialogs";
import { useDemos } from "../../documents/hooks/use-demos";
import { useDocumentActions } from "../../documents/hooks/use-document-actions";
import { useLegacyMigration, useLibrary } from "../../documents/hooks/use-library";
import { useLiveDocument } from "../../documents/hooks/use-live-document";
import { HomeScreen } from "../../home/components/home-screen";
import { usePatchSession, type PatchSession } from "../../patch/hooks/use-patch-session";
import { AudioControls } from "../../workspace/components/audio-controls";
import type { Toast } from "../../workspace/components/undo-toast";
import { Workspace, type Account } from "../../workspace/components/workspace";
import { usePlayback } from "../../workspace/hooks/use-playback";
import { useRemoteNotices } from "../../workspace/hooks/use-remote-notices";
import { useDocumentTitle } from "../hooks/use-document-title";
import { useView } from "../hooks/use-view";

interface Props {
  engine: EngineModule;
  account: Account;
}

/**
 * Everything after login: one live session, one audio engine and one document for both screens,
 * the main menu and the workspace, so going from one to the other never reconnects nor stops
 * the sound. Until the first snapshot of the live patch there is nothing to show.
 */
export function SessionShell({ engine, account }: Props) {
  const live = usePatchSession(engine.catalog, account.onSessionEnded);
  if (live.status === "loading") {
    return (
      <main className="flex h-screen flex-col items-center justify-center gap-4 p-6">
        <p className="font-mono text-xs text-ink-muted">Carico la patch…</p>
        {live.notice && <p className="font-mono text-xs text-danger">{live.notice}</p>}
      </main>
    );
  }
  return (
    <ReactFlowProvider>
      <Session engine={engine} account={account} session={live.session} />
    </ReactFlowProvider>
  );
}

function Session({ engine, account, session }: Props & { session: PatchSession }) {
  const { catalog } = engine;
  const { view, go } = useView();
  const playback = usePlayback(engine, session.patch);
  const remote = useRemoteNotices(session, playback.player, playback.running !== null);
  const demos = useDemos(catalog);
  const live = useLiveDocument(account.user.id, session.patch, demos.sounds);
  const library = useLibrary();
  const migration = useLegacyMigration(catalog);
  const actions = useDocumentActions({
    session,
    catalog,
    running: playback.running,
    live,
    onOpened: () => go("patch"),
  });
  useDocumentTitle(view === "patch" ? actions.name : null, actions.document.dirty);

  const { replaced } = actions;
  const toast: Toast | null = replaced.toast
    ? { message: replaced.toast, onUndo: replaced.undoReplace, onClose: replaced.closeToast }
    : actions.notice
      ? { message: actions.notice.text, error: actions.notice.error, onClose: actions.closeNotice }
      : remote.notice && {
          message: remote.notice.text,
          note: remote.notice.note,
          onUndo: remote.notice.undoable ? remote.undo : undefined,
          onClose: remote.close,
        };
  const message = account.error ?? session.error ?? session.notice ?? migration;
  const audio = (
    <AudioControls
      audio={playback.audio}
      midi={playback.midi}
      start={playback.start}
      stop={playback.stop}
    />
  );

  return (
    <>
      {view === "home" ? (
        <HomeScreen
          catalog={catalog}
          patch={session.patch}
          email={account.user.email}
          actions={actions}
          library={library}
          demos={demos}
          audio={audio}
          message={message}
          toast={toast}
          onResume={() => go("patch")}
          onDuplicate={(saved) =>
            library.duplicate.mutate(
              { id: saved.id, name: `${saved.name} (copia)` },
              {
                onSuccess: (copy) => actions.report(`Creata ${copy.name}.`),
                onError: (error) =>
                  actions.report(`Patch non duplicata: ${errorMessage(error)}.`, true),
              },
            )
          }
          onLogout={account.onLogout}
        />
      ) : (
        <Workspace
          engine={engine}
          account={account}
          session={session}
          playback={playback}
          actions={actions}
          audio={audio}
          message={message}
          toast={toast}
          onHome={() => go("home")}
        />
      )}
      <DocumentDialogs
        actions={actions}
        onDelete={(id) =>
          library.remove.mutateAsync(id).then(
            () => true,
            (error: unknown) => {
              actions.report(`Patch non eliminata: ${errorMessage(error)}.`, true);
              return false;
            },
          )
        }
      />
    </>
  );
}
