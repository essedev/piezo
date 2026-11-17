// PLACEHOLDER for the backend's live document: which saved patch the live patch is linked to,
// and the patch as it was when opened or saved, kept in this browser per user. Unsaved changes
// are the difference between that baseline and the live patch. When the server sends the
// document with the live session, this module goes away and LiveDocument comes from there.
import type { Patch } from "@engine/patch";
import { soundSignature } from "../../patch/lib/saved-patches";

/** The link of the live patch to a document, with the baseline its changes are measured on. */
export interface DocumentLink {
  patchId: string | null;
  name: string | null;
  baseline: string;
}

const key = (userId: string) => `piezo.document.${userId}`;

/** What a saved document holds: its sound and where its modules sit. */
export function documentSignature(patch: Patch): string {
  const layout = Object.entries(patch.layout.modules)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, p]) => [id, p.x, p.y]);
  return JSON.stringify([soundSignature(patch), layout]);
}

/** The link kept for this user, if any and readable. */
export function readLink(userId: string): DocumentLink | null {
  try {
    const raw = localStorage.getItem(key(userId));
    const link = raw === null ? null : (JSON.parse(raw) as Partial<DocumentLink>);
    if (!link || typeof link.baseline !== "string") return null;
    return { patchId: link.patchId ?? null, name: link.name ?? null, baseline: link.baseline };
  } catch {
    return null;
  }
}

/** Keeps the link for this user. */
export function writeLink(userId: string, link: DocumentLink): void {
  try {
    localStorage.setItem(key(userId), JSON.stringify(link));
  } catch {
    // Blocked storage: the link lasts until the page closes, which is what the state holds.
  }
}

/**
 * Whether the live patch has changes worth saving. Without a link (a first visit) a patch that
 * sounds like a demo has nothing to lose; anything else is the user's own work.
 */
export function isDirty(
  link: DocumentLink | null,
  patch: Patch,
  demoSounds: ReadonlyMap<string, string>,
): boolean {
  if (link) return link.baseline !== documentSignature(patch);
  return patch.modules.length > 0 && !demoSounds.has(soundSignature(patch));
}

/** The name of a patch without a link: the demo it sounds like, if any. */
export function demoName(patch: Patch, demoSounds: ReadonlyMap<string, string>): string | null {
  return demoSounds.get(soundSignature(patch)) ?? null;
}
