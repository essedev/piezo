import { ReactFlowProvider } from "@xyflow/react";
import { say } from "@engine/locale";
import { errorMessage } from "../../../lib/api-client";
import type { EngineModule } from "../../../audio/engine-module";
import { DocumentDialogs } from "../../documents/components/document-dialogs";
import { useDemos } from "../../documents/hooks/use-demos";
import { useDocumentActions } from "../../documents/hooks/use-document-actions";
import { useLegacyMigration, useLibrary } from "../../documents/hooks/use-library";
import { RoundScreen } from "../../drafts/components/round-screen";
import { SongScreen } from "../../songs/components/song-screen";
import { HomeScreen } from "../../home/components/home-screen";
import { MomentScreen } from "../../moments/components/moment-screen";
import { ListeningProvider } from "../../moments/components/listening-provider";
import { momentName } from "../../moments/lib/names";
import { SaveMomentDialog } from "../../moments/components/save-moment-dialog";
import { useAccountLanguage } from "../../preferences/hooks/use-features";
import { usePatchSession, type PatchSession } from "../../patch/hooks/use-patch-session";
import { useLocalizedCatalog } from "../../catalog/lib/localized";
import { AudioControls } from "../../workspace/components/audio-controls";
import type { Toast } from "../../workspace/components/undo-toast";
import { Workspace, type Account } from "../../workspace/components/workspace";
import { usePlayback } from "../../workspace/hooks/use-playback";
import { useRemoteNotices } from "../../workspace/hooks/use-remote-notices";
import { useDocumentTitle } from "../hooks/use-document-title";
import { useLibrarySync } from "../hooks/use-library-sync";
import { usePresence } from "../hooks/use-presence";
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
        <p className="font-mono text-xs text-ink-muted">
          {say("Loading the patch…", "Carico la patch…")}
        </p>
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
  const catalog = useLocalizedCatalog(engine.catalog);
  useAccountLanguage();
  const { view, item, go, openMoment, openRound, openSong } = useView();
  const playback = usePlayback(engine, session.patch, session.version, session.glide);
  const { recorder } = playback;
  const remote = useRemoteNotices(session, playback.player, playback.running !== null);
  const demos = useDemos(catalog);
  const library = useLibrary();
  const migration = useLegacyMigration(catalog);
  const actions = useDocumentActions({
    session,
    catalog,
    running: playback.running,
    onOpened: () => go("patch"),
  });
  useDocumentTitle(view === "patch" ? actions.name : null, actions.document.dirty);
  useLibrarySync(session.documentEvents);
  usePresence(session.presence, playback.running !== null, playback.active);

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
  const audioProps = {
    audio: playback.audio,
    midi: playback.midi,
    start: playback.start,
    stop: playback.stop,
  };
  // A render plays on the engine's context: the click on play starts it if it is off.
  const ensureEngine = () =>
    playback.running ? Promise.resolve(playback.running) : playback.start();
  // The click on Record is a gesture too: the audio starts with the recording, so the user
  // hears what they play.
  const record = () => {
    if (recorder.recording) return recorder.stop();
    if (!playback.running && playback.audio.status !== "loading") void playback.start();
    recorder.start();
  };
  const showMoments = () => {
    go("home");
    requestAnimationFrame(() => document.getElementById("moments")?.scrollIntoView());
  };
  const showSongs = () => {
    go("home");
    requestAnimationFrame(() => document.getElementById("songs")?.scrollIntoView());
  };
  const showDrafts = () => {
    go("home");
    requestAnimationFrame(() => document.getElementById("drafts")?.scrollIntoView());
  };

  return (
    <ListeningProvider ensureEngine={ensureEngine}>
      {view === "song" && item ? (
        <SongScreen
          key={item}
          id={item}
          catalog={catalog}
          audio={<AudioControls {...audioProps} toggle={false} />}
          message={message}
          ensureEngine={ensureEngine}
          onHome={showSongs}
        />
      ) : view === "round" && item ? (
        <RoundScreen
          key={item}
          id={item}
          audio={<AudioControls {...audioProps} toggle={false} />}
          message={message}
          onHome={showDrafts}
        />
      ) : view === "moment" && item ? (
        <MomentScreen
          key={item}
          id={item}
          audio={<AudioControls {...audioProps} toggle={false} />}
          message={message}
          onHome={showMoments}
          onOpenPatch={(m) => actions.openMoment({ id: m.id, name: momentName(m) })}
        />
      ) : view === "home" ? (
        <HomeScreen
          catalog={catalog}
          patch={session.patch}
          email={account.user.email}
          actions={actions}
          library={library}
          demos={demos}
          audio={<AudioControls {...audioProps} toggle={false} />}
          listen={audioProps}
          message={message}
          toast={toast}
          onResume={() => go("patch")}
          onOpenMoment={openMoment}
          onOpenRound={openRound}
          onOpenSong={openSong}
          onDuplicate={(saved) =>
            library.duplicate.mutate(saved.id, {
              onSuccess: (copy) =>
                actions.report(say(`Created ${copy.name}.`, `Creata ${copy.name}.`)),
              onError: (error) =>
                actions.report(
                  say(
                    `Patch not duplicated: ${errorMessage(error)}.`,
                    `Patch non duplicata: ${errorMessage(error)}.`,
                  ),
                  true,
                ),
            })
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
          audio={<AudioControls {...audioProps} />}
          message={message}
          toast={toast}
          onHome={() => go("home")}
          onRecord={record}
          onMoments={showMoments}
        />
      )}
      {recorder.pending && (
        <SaveMomentDialog
          key={recorder.pending.version}
          pending={recorder.pending}
          onClose={recorder.discard}
          onSaved={(title) => {
            recorder.discard();
            actions.report(
              say(
                `Saved ${title}: you will find it in My moments.`,
                `Salvato ${title}: lo trovi in I miei momenti.`,
              ),
            );
          }}
        />
      )}
      <DocumentDialogs
        actions={actions}
        onDelete={(id) =>
          library.remove
            .mutateAsync(id)
            .catch((error: unknown) =>
              actions.report(
                say(
                  `Patch not deleted: ${errorMessage(error)}.`,
                  `Patch non eliminata: ${errorMessage(error)}.`,
                ),
                true,
              ),
            )
        }
      />
    </ListeningProvider>
  );
}
