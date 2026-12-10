import { CONFIG } from "../../core/config.js";
import { Command } from "../../core/types.js";

/**
 * Daftar frasa per enum Command. Urutan dari frasa paling spesifik ke paling singkat.
 * @type {Array<{ command: string, phrases: string[] }>}
 */
const COMMAND_DEFINITIONS = [
  {
    command: Command.SWITCH_JUMPING_JACK,
    phrases: [
      "switch jumping jack",
      "switch jumping jacks",
      "switch to jumping jack",
      "switch to jumping jacks",
      "jumping jack",
      "jumping jacks",
    ],
  },
  {
    command: Command.SWITCH_PUSHUP,
    phrases: [
      "switch push up",
      "switch pushup",
      "switch pushups",
      "switch push ups",
      "switch to push up",
      "switch to pushup",
      "switch to push ups",
      "switch to pushups",
      "push up",
      "pushup",
      "push ups",
      "pushups",
    ],
  },
  {
    command: Command.SWITCH_SQUAT,
    phrases: [
      "switch squat",
      "switch squats",
      "switch to squat",
      "switch to squats",
      "squat",
      "squats",
    ],
  },
  {
    command: Command.HOW_MANY,
    phrases: [
      "how many reps",
      "how many",
      "what is the count",
      "count",
      "total",
    ],
  },
  {
    command: Command.RESUME,
    phrases: ["resume", "continue", "carry on"],
  },
  {
    command: Command.RESET,
    phrases: ["reset count", "reset reps", "reset", "restart", "zero"],
  },
  {
    command: Command.PAUSE,
    phrases: ["pause", "hold", "wait"],
  },
  {
    command: Command.STOP,
    phrases: ["stop counting", "stop"],
  },
  {
    command: Command.START,
    phrases: ["start counting", "start workout", "start", "begin", "go"],
  },
];

/**
 * Daftar frasa untuk grammar terbatas Vosk KaldiRecognizer, termasuk token "[unk]"
 * agar kata di luar daftar tidak dipaksakan menjadi perintah.
 * @type {string[]}
 */
export const COMMAND_GRAMMAR = Object.freeze([
  ...new Set([
    ...COMMAND_DEFINITIONS.flatMap((entry) => entry.phrases),
    "[unk]",
  ]),
]);

/**
 * Normalisasi teks transkrip sebelum pencocokan perintah.
 * @param {string} text
 * @returns {string}
 */
export function normalizeTranscript(text) {
  if (typeof text !== "string") return "";
  return text
    .toLowerCase()
    .replace(/\[unk\]/g, " ")
    .replace(/[-_]+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Hitung jarak Levenshtein antara dua string.
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp = new Array(n + 1);
  for (let j = 0; j <= n; j += 1) dp[j] = j;

  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function similarityScore(a, b) {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshtein(a, b) / maxLen;
}

/**
 * Cocokkan transkrip suara ke enum Command dengan aturan exact, batas frasa, lalu fuzzy match.
 *
 * @param {string} transcript
 * @param {Object} [options]
 * @param {number} [options.minSimilarity]
 * @returns {{ command: string, matchedPhrase: string, score: number, method: "exact"|"phrase"|"fuzzy" } | null}
 */
export function matchCommand(transcript, options = {}) {
  const normalized = normalizeTranscript(transcript);
  if (!normalized) return null;

  const minSimilarity = options.minSimilarity ?? CONFIG.audio.fuzzyMinSimilarity;

  // 1. Exact match (prioritas urutan definisi)
  for (const def of COMMAND_DEFINITIONS) {
    for (const phrase of def.phrases) {
      if (normalized === phrase) {
        return {
          command: def.command,
          matchedPhrase: phrase,
          score: 1,
          method: "exact",
        };
      }
    }
  }

  // 2. Pencocokan batas kata/frasa (mis. "please switch push up" atau "ok start")
  const padded = ` ${normalized} `;
  let bestPhraseMatch = null;
  for (const def of COMMAND_DEFINITIONS) {
    for (const phrase of def.phrases) {
      if (padded.includes(` ${phrase} `)) {
        const wordCount = phrase.split(" ").length;
        if (!bestPhraseMatch || wordCount > bestPhraseMatch.wordCount) {
          bestPhraseMatch = {
            command: def.command,
            matchedPhrase: phrase,
            score: 0.95,
            method: "phrase",
            wordCount,
          };
        }
      }
    }
  }
  if (bestPhraseMatch) {
    const { wordCount: _ignored, ...result } = bestPhraseMatch;
    return result;
  }

  // 3. Fuzzy match pada n-gram 1..3 kata, hanya untuk kandidat >= 5 karakter
  // (mencegah kata 4 huruf seperti "what"/"old" memicu "wait"/"hold" secara keliru).
  const tokens = normalized.split(" ");
  const candidates = [];
  for (let size = 1; size <= Math.min(3, tokens.length); size += 1) {
    for (let i = 0; i <= tokens.length - size; i += 1) {
      candidates.push(tokens.slice(i, i + size).join(" "));
    }
  }

  let bestFuzzy = null;
  for (const candidate of candidates) {
    if (candidate.length < 5) continue;
    for (const def of COMMAND_DEFINITIONS) {
      for (const phrase of def.phrases) {
        if (phrase.length < 4) continue;
        const score = similarityScore(candidate, phrase);
        if (score >= minSimilarity && (!bestFuzzy || score > bestFuzzy.score)) {
          bestFuzzy = {
            command: def.command,
            matchedPhrase: phrase,
            score,
            method: "fuzzy",
          };
        }
      }
    }
  }

  return bestFuzzy;
}
