export interface WordPair {
  id: string;
  crewmate_word: string;
  impostor_word: string;
  category: string;
  /** Última vez que o par saiu, em qualquer sala (preenchido pelo banco) */
  last_used_at?: string | null;
}

const pairWords = (pair: WordPair) =>
  [pair.crewmate_word, pair.impostor_word].map((word) => word.trim().toLowerCase());

/**
 * Sorteia um par em que nenhuma das duas palavras saiu ainda, nem em outro par.
 * Se todas já saíram, sorteia na metade usada há mais tempo.
 */
export const pickWordPair = (allPairs: WordPair[], category: string): WordPair => {
  const candidates =
    category === "all"
      ? allPairs
      : allPairs.filter((pair) => pair.category === category);
  if (candidates.length === 0) {
    throw new Error("Nenhuma palavra encontrada nesta categoria");
  }

  const lastUsed = new Map<string, number>();
  for (const pair of allPairs) {
    if (!pair.last_used_at) continue;
    const usedAt = Date.parse(pair.last_used_at);
    for (const word of pairWords(pair)) {
      lastUsed.set(word, Math.max(lastUsed.get(word) ?? 0, usedAt));
    }
  }
  const pairLastUsed = (pair: WordPair) =>
    Math.max(...pairWords(pair).map((word) => lastUsed.get(word) ?? 0));

  const unused = candidates.filter((pair) => pairLastUsed(pair) === 0);
  const options =
    unused.length > 0
      ? unused
      : [...candidates]
          .sort((a, b) => pairLastUsed(a) - pairLastUsed(b))
          .slice(0, Math.ceil(candidates.length / 2));

  return options[Math.floor(Math.random() * options.length)];
};
