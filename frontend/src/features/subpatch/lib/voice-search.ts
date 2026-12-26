import type { LibraryVoice } from "./voices-api";

/** The voices whose name, role, description or tags hold every word of the query. */
export function searchVoices(voices: LibraryVoice[], query: string): LibraryVoice[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return voices;
  return voices.filter((voice) => {
    const { factory } = voice;
    const text = [
      voice.name,
      ...voice.taste.words,
      ...(factory
        ? [factory.role, factory.description.en, factory.description.it, ...factory.tags]
        : []),
    ]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
