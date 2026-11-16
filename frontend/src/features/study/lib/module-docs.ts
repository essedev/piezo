// The study page of each module: Markdown files next to the engine's modules, one per type,
// bundled at build time. The LLM will read the same files.

const files = import.meta.glob<string>("@module-docs/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

const docs = new Map(
  Object.entries(files).map(([path, text]) => [path.split("/").pop()!.replace(/\.md$/, ""), text]),
);

/** The Markdown study page of a module type, if it has one. */
export function moduleDoc(type: string): string | undefined {
  return docs.get(type);
}

/** Module types that have a study page. */
export function documentedTypes(): string[] {
  return [...docs.keys()];
}
