import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Song } from "@engine/song";
import { errorMessage } from "../../../lib/api-client";
import {
  copyExampleSong,
  createSong,
  fetchExampleSongs,
  fetchSongDocument,
  fetchSongs,
  saveSongDocument,
} from "../lib/api";

/** The query key of every song query: a change to a song refreshes them all. */
export const SONGS_KEY = ["songs"] as const;

// How often the open song is looked at for changes made elsewhere.
const FOLLOW_EVERY_MS = 5000;

/** The user's songs. */
export function useSongs() {
  return useQuery({ queryKey: [...SONGS_KEY, "list"], queryFn: fetchSongs });
}

/** Starting a song. */
export function useCreateSong() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (title: string) => createSong(title),
    onSettled: () => client.invalidateQueries({ queryKey: SONGS_KEY }),
  });
}

/** The songs piezo comes with: they change only with a new version of piezo. */
export function useExampleSongs() {
  return useQuery({
    queryKey: ["example-songs"],
    queryFn: fetchExampleSongs,
    staleTime: Infinity,
  });
}

/** Copying an example among the user's songs. */
export function useCopyExample() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => copyExampleSong(id),
    onSettled: () => client.invalidateQueries({ queryKey: SONGS_KEY }),
  });
}

/**
 * A song as the page edits it: the document shown at once after each change, saved in order,
 * one save after the other, each on the version the previous one gave. A save refused (a
 * conflict, an invalid document) stops the saves and says why; reloading takes the server's.
 */
export function useSongEditor(id: string, playing: boolean) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: [...SONGS_KEY, "document", id],
    queryFn: () => fetchSongDocument(id),
    // Loaded again only below, when nothing of the page's own is waiting to be saved.
    staleTime: Infinity,
  });
  const [edited, setEdited] = useState<Song | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // The latest document and the version it saves over, ahead of the next render: two edits in
  // a row build on each other.
  const latest = useRef<Song | null>(null);
  const version = useRef<number | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  // While the user takes the server's document there is nothing to edit: it replaces everything.
  const reloading = useRef(false);
  const loaded = query.data;
  useEffect(() => {
    if (loaded && latest.current === null) {
      latest.current = loaded.document;
      version.current = loaded.version;
    }
  }, [loaded]);

  const song = edited ?? query.data?.document ?? null;

  const edit = useCallback(
    (change: (song: Song) => Song) => {
      const base = latest.current;
      if (!base || reloading.current) return;
      const next = change(base);
      if (next === base) return;
      latest.current = next;
      setEdited(next);
      setSaving(true);
      chain.current = chain.current.then(async () => {
        if (version.current === null) return;
        try {
          const saved = await saveSongDocument(id, next, version.current);
          version.current = saved.version;
          client.setQueryData([...SONGS_KEY, "document", id], saved);
        } catch (error) {
          version.current = null;
          setFailure(errorMessage(error));
        } finally {
          if (latest.current === next || version.current === null) setSaving(false);
        }
      });
    },
    [client, id],
  );

  const reload = useMutation({
    mutationFn: () => fetchSongDocument(id),
    onSettled: () => {
      reloading.current = false;
    },
    onSuccess: (fresh) => {
      if (left.current) return;
      client.setQueryData([...SONGS_KEY, "document", id], fresh);
      latest.current = fresh.document;
      version.current = fresh.version;
      setEdited(null);
      setFailure(null);
    },
  });

  // An agent may be changing the song meanwhile: its version is looked at now and then, and on
  // coming back to the page. A newer one is loaded, unless there are edits of the page's own (those
  // are saved, or refused, first) or it is playing: what is on screen is what is heard.
  const listed = useQuery({
    queryKey: [...SONGS_KEY, "list"],
    queryFn: fetchSongs,
    refetchInterval: FOLLOW_EVERY_MS,
  });
  const { refetch } = listed;
  // One document at a time, however slow, and only if it still fits when it arrives.
  const following = useRef(false);
  const left = useRef(false);
  useEffect(() => {
    left.current = false;
    return () => {
      left.current = true;
    };
  }, []);
  const held = useRef(false);
  useEffect(() => {
    const look = () => void refetch();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [refetch]);
  const newest = listed.data?.find((s) => s.id === id)?.version;
  useEffect(() => {
    held.current = saving || failure !== null || playing;
    if (newest === undefined || held.current || following.current) return;
    if (version.current === null || newest <= version.current) return;
    const before = latest.current;
    following.current = true;
    void fetchSongDocument(id).then(
      (fresh) => {
        following.current = false;
        if (left.current || held.current || reloading.current || latest.current !== before) return;
        if (version.current === null || fresh.version <= version.current) return;
        latest.current = fresh.document;
        version.current = fresh.version;
        setEdited(null);
        client.setQueryData([...SONGS_KEY, "document", id], fresh);
      },
      // Not reached: the next look tries again.
      () => {
        following.current = false;
      },
    );
  }, [client, id, newest, saving, failure, playing, listed.dataUpdatedAt]);

  return {
    query,
    title: query.data?.title ?? "",
    song,
    edit,
    saving,
    failure,
    // One at a time: a second answer would take away what was edited after the first.
    reload: () => {
      if (reloading.current) return;
      reloading.current = true;
      reload.mutate();
    },
    reloading: reload.isPending,
  };
}
