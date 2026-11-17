import { useCallback, useState } from "react";
import type { Patch } from "@engine/patch";
import type { LiveDocument } from "../lib/api";
import {
  demoName,
  documentSignature,
  isDirty,
  readLink,
  writeLink,
  type DocumentLink,
} from "../lib/document-link";

/** The live document and the way to relink it after an open or a save. */
export interface LiveDocumentState {
  document: LiveDocument;
  // The live patch is now this document (null id: not saved), as of this graph.
  link: (patchId: string | null, name: string | null, graph: Patch) => void;
  // The same document under a new name, changes kept.
  rename: (name: string) => void;
  // The document is gone: the live patch stays, unsaved.
  unlink: () => void;
}

/**
 * The document the live patch belongs to. PLACEHOLDER: computed on the page from the link kept
 * in this browser (lib/document-link.ts); the backend will send it with the live session.
 */
export function useLiveDocument(
  userId: string,
  patch: Patch,
  demoSounds: ReadonlyMap<string, string>,
): LiveDocumentState {
  const [current, setCurrent] = useState(() => readLink(userId));
  const keep = useCallback(
    (next: DocumentLink) => {
      writeLink(userId, next);
      setCurrent(next);
    },
    [userId],
  );
  const link = useCallback(
    (patchId: string | null, name: string | null, graph: Patch) =>
      keep({ patchId, name, baseline: documentSignature(graph) }),
    [keep],
  );
  const dirty = isDirty(current, patch, demoSounds);
  return {
    document: {
      patchId: current?.patchId ?? null,
      name: current ? current.name : demoName(patch, demoSounds),
      dirty,
    },
    link,
    rename: (name) =>
      keep({
        patchId: current?.patchId ?? null,
        name,
        baseline: current?.baseline ?? (dirty ? "" : documentSignature(patch)),
      }),
    unlink: () => keep({ patchId: null, name: current?.name ?? null, baseline: "" }),
  };
}
