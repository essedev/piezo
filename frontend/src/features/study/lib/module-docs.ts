// The study page of each module: Markdown files next to the engine's modules, one per type,
// bundled at build time. The MCP server reads the same files.
import { docFile, docIds } from "./doc-files";

/** The Markdown study page of a module type, if it has one, in the language of the page. */
export function moduleDoc(type: string): string | undefined {
  return docFile("module", type);
}

/** Module types that have a study page. */
export function documentedTypes(): string[] {
  return docIds("module");
}
