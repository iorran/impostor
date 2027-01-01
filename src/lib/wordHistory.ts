/**
 * Histórico das palavras que já saíram neste aparelho.
 * Vale entre salas diferentes, para não repetir palavras de uma partida para outra.
 */

const WORD_HISTORY_KEY = "wordHistory";
const MAX_WORDS = 2000;

export interface WordPair {
  id: string;
  crewmate_word: string;
  impostor_word: string;
  category: string;
}

const normalize = (word: string) => word.trim().toLowerCase();

const pairWords = (pair: WordPair) => [
  normalize(pair.crewmate_word),
  normalize(pair.impostor_word),
];

/** Palavras já usadas, da mais antiga para a mais recente */
export const getWordHistory = (): string[] => {
  try {
    const saved = JSON.parse(localStorage.getItem(WORD_HISTORY_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
};

export const addToWordHistory = (pair: WordPair): void => {
  const words = pairWords(pair);
  const history = getWordHistory().filter((w) => !words.includes(w));
  try {
    localStorage.setItem(
      WORD_HISTORY_KEY,
      JSON.stringify([...history, ...words].slice(-MAX_WORDS))
    );
  } catch {
    // Sem espaço ou armazenamento bloqueado: o jogo continua sem o histórico local
  }
};

/**
 * Sorteia um par em que nenhuma das duas palavras saiu ainda.
 * Se todas já saíram, sorteia na metade usada há mais tempo.
 *
 * @param roomPairIds pares já usados na sala, do mais antigo para o mais recente
 */
export const pickWordPair = (
  allPairs: WordPair[],
  category: string,
  roomPairIds: string[]
): WordPair => {
  const candidates =
    category === "all"
      ? allPairs
      : allPairs.filter((pair) => pair.category === category);
  if (candidates.length === 0) {
    throw new Error("Nenhuma palavra encontrada nesta categoria");
  }

  const pairsById = new Map(allPairs.map((pair) => [pair.id, pair]));
  const roomWords = roomPairIds.flatMap((id) => {
    const pair = pairsById.get(id);
    return pair ? pairWords(pair) : [];
  });

  // Posição do último uso de cada palavra (maior = mais recente)
  const lastUsed = new Map(
    [...getWordHistory(), ...roomWords].map((word, index) => [word, index])
  );
  const pairLastUsed = (pair: WordPair) =>
    Math.max(...pairWords(pair).map((word) => lastUsed.get(word) ?? -1));

  const unused = candidates.filter((pair) => pairLastUsed(pair) === -1);
  const options =
    unused.length > 0
      ? unused
      : [...candidates]
          .sort((a, b) => pairLastUsed(a) - pairLastUsed(b))
          .slice(0, Math.ceil(candidates.length / 2));

  return options[Math.floor(Math.random() * options.length)];
};
