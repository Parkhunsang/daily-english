// Utilities for generating and grading core expression fill-in-the-blank quizzes

const CONTRACTIONS = [
  [/\bi'm\b/g, "i am"],
  [/\byou're\b/g, "you are"],
  [/\bwe're\b/g, "we are"],
  [/\bthey're\b/g, "they are"],
  [/\bhe's\b/g, "he is"],
  [/\bshe's\b/g, "she is"],
  [/\bit's\b/g, "it is"],
  [/\bthat's\b/g, "that is"],
  [/\bwhat's\b/g, "what is"],
  [/\bthere's\b/g, "there is"],
  [/\bi've\b/g, "i have"],
  [/\byou've\b/g, "you have"],
  [/\bwe've\b/g, "we have"],
  [/\bthey've\b/g, "they have"],
  [/\bi'll\b/g, "i will"],
  [/\byou'll\b/g, "you will"],
  [/\bwe'll\b/g, "we will"],
  [/\bthey'll\b/g, "they will"],
  [/\bhe'll\b/g, "he will"],
  [/\bshe'll\b/g, "she will"],
  [/\bit'll\b/g, "it will"],
  [/\bi'd\b/g, "i would"],
  [/\byou'd\b/g, "you would"],
  [/\bwe'd\b/g, "we would"],
  [/\bthey'd\b/g, "they would"],
  [/\bhe'd\b/g, "he would"],
  [/\bshe'd\b/g, "she would"],
  [/\blet's\b/g, "let us"],
  [/\bdon't\b/g, "do not"],
  [/\bdoesn't\b/g, "does not"],
  [/\bdidn't\b/g, "did not"],
  [/\bcan't\b/g, "cannot"],
  [/\bwon't\b/g, "will not"],
  [/\bwouldn't\b/g, "would not"],
  [/\bcouldn't\b/g, "could not"],
  [/\bshouldn't\b/g, "should not"],
  [/\bisn't\b/g, "is not"],
  [/\baren't\b/g, "are not"],
  [/\bwasn't\b/g, "was not"],
  [/\bweren't\b/g, "were not"],
  [/\bhaven't\b/g, "have not"],
  [/\bhasn't\b/g, "has not"],
];

const NO_APOSTROPHE_CONTRACTIONS = [
  [/\bim\b/g, "i am"],
  [/\byoure\b/g, "you are"],
  [/\bwere\b/g, "we are"],
  [/\btheyre\b/g, "they are"],
  [/\bits\b/g, "it is"],
  [/\bthats\b/g, "that is"],
  [/\bwhats\b/g, "what is"],
  [/\bive\b/g, "i have"],
  [/\bill\b/g, "i will"],
  [/\bid\b/g, "i would"],
  [/\blets\b/g, "let us"],
  [/\bdont\b/g, "do not"],
  [/\bdoesnt\b/g, "does not"],
  [/\bdidnt\b/g, "did not"],
  [/\bcant\b/g, "cannot"],
  [/\bwont\b/g, "will not"],
  [/\bwouldnt\b/g, "would not"],
  [/\bcouldnt\b/g, "could not"],
  [/\bshouldnt\b/g, "should not"],
  [/\bisnt\b/g, "is not"],
  [/\barent\b/g, "are not"],
  [/\bhavent\b/g, "have not"],
];

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const cleanSentenceText = (text = "") =>
  String(text).replace(/\*/g, "").replace(/\s+/g, " ").trim();

export const cleanPhraseForMatch = (phrase = "") => {
  return String(phrase)
    .replace(/\*/g, "")
    .replace(/\.{2,}|…/g, " ")
    .replace(/~/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/^[\s.,!?;:"'~-]+|[\s.,!?;:"'~-]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
};

const findPhraseInSentence = (sentence, targetPhrase) => {
  if (!sentence || !targetPhrase) return null;

  const normalizedSentence = sentence.replace(/[’‘`´]/g, "'");
  const normalizedPhrase = targetPhrase.replace(/[’‘`´]/g, "'");
  const escaped = escapeRegex(normalizedPhrase).replace(/\s+/g, "\\s+");

  // 1. Word-boundary-aware match (handles apostrophes and hyphens cleanly)
  const boundaryRegex = new RegExp(
    `(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`,
    "i",
  );
  let match = boundaryRegex.exec(normalizedSentence);
  if (match) {
    return {
      start: match.index,
      end: match.index + match[0].length,
      matchedText: sentence.slice(match.index, match.index + match[0].length),
    };
  }

  // 2. Fallback: plain case-insensitive substring match
  const plainRegex = new RegExp(escaped, "i");
  match = plainRegex.exec(normalizedSentence);
  if (match) {
    return {
      start: match.index,
      end: match.index + match[0].length,
      matchedText: sentence.slice(match.index, match.index + match[0].length),
    };
  }

  return null;
};

/**
 * Builds a single fill-in-the-blank question from a vocabulary entry and its Day data.
 */
export function buildBlankQuestionForVocab(vocab, dayData, index = 0) {
  const rawPhrase = vocab?.phrase || "";
  const meaning = vocab?.meaning || "";
  const cleanPhrase = cleanPhraseForMatch(rawPhrase);
  const dialogue = Array.isArray(dayData?.dialogue) ? dayData.dialogue : [];

  let matchedSentence = null;
  let matchInfo = null;

  // Prefer matching inside dialogue sentences
  for (const line of dialogue) {
    const cleanEn = cleanSentenceText(line.en);
    const found = findPhraseInSentence(cleanEn, cleanPhrase);
    if (found) {
      matchedSentence = { ko: line.ko, en: cleanEn };
      matchInfo = found;
      break;
    }
  }

  // Optional custom JSON exampleEn/exampleKo support
  if (!matchedSentence && vocab?.exampleEn) {
    const cleanEn = cleanSentenceText(vocab.exampleEn);
    const found = findPhraseInSentence(cleanEn, cleanPhrase);
    if (found) {
      matchedSentence = { ko: vocab.exampleKo || meaning, en: cleanEn };
      matchInfo = found;
    }
  }

  if (matchedSentence && matchInfo) {
    return {
      id: `${dayData.day}_expr_${index}`,
      day: dayData.day,
      dayTitle: dayData.title || `Day ${dayData.day}`,
      phrase: rawPhrase,
      meaning,
      ko: matchedSentence.ko,
      fullEn: matchedSentence.en,
      before: matchedSentence.en.slice(0, matchInfo.start),
      answer: matchInfo.matchedText,
      after: matchedSentence.en.slice(matchInfo.end),
      isStandalone: false,
    };
  }

  // Graceful fallback when expression is not verbatim in dialogue
  return {
    id: `${dayData.day}_expr_${index}`,
    day: dayData.day,
    dayTitle: dayData.title || `Day ${dayData.day}`,
    phrase: rawPhrase,
    meaning,
    ko: meaning,
    fullEn: cleanPhrase || rawPhrase,
    before: "",
    answer: cleanPhrase || rawPhrase,
    after: "",
    isStandalone: true,
  };
}

/**
 * Builds all expression blank questions for a single Day.
 */
export function buildDayExpressionQuestions(dayData) {
  if (!dayData || !Array.isArray(dayData.vocabulary)) return [];
  return dayData.vocabulary
    .filter((v) => v && v.phrase)
    .map((vocab, idx) => buildBlankQuestionForVocab(vocab, dayData, idx));
}

const shuffleArray = (arr) => {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
};

/**
 * Picks `count` (e.g. 5~10) expression blank questions balanced across multiple Days.
 */
export function buildMultiDayExpressionQuiz(
  dayDataList,
  count = 5,
  { onlyDays = null } = {},
) {
  if (!Array.isArray(dayDataList) || dayDataList.length === 0) return [];

  const filteredDays = onlyDays
    ? dayDataList.filter((d) => onlyDays.has(String(d.day)))
    : dayDataList;

  const sourceDays = filteredDays.length > 0 ? filteredDays : dayDataList;

  // Build shuffled per-day buckets so questions come evenly from multiple Days
  const buckets = shuffleArray(
    sourceDays
      .map((dayData) => shuffleArray(buildDayExpressionQuestions(dayData)))
      .filter((bucket) => bucket.length > 0),
  );

  const selected = [];
  const seenKey = new Set();
  let round = 0;

  while (selected.length < count) {
    let addedInRound = false;
    for (const bucket of buckets) {
      if (selected.length >= count) break;
      if (round < bucket.length) {
        const q = bucket[round];
        const dedupeKey = `${q.day}::${q.answer.toLowerCase()}`;
        if (!seenKey.has(dedupeKey)) {
          seenKey.add(dedupeKey);
          selected.push(q);
        }
        addedInRound = true;
      }
    }
    if (!addedInRound) break;
    round++;
  }

  return shuffleArray(selected);
}

const normalizeBasic = (str = "") =>
  String(str)
    .toLowerCase()
    .replace(/[’‘`´]/g, "'")
    .replace(/[.,!?;:"()~…]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const expandContractions = (str) => {
  let out = str;
  for (const [pattern, replacement] of CONTRACTIONS) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(/\bcan not\b/g, "cannot");
  return out.replace(/\s+/g, " ").trim();
};

const stripApostropheAndExpand = (str) => {
  let out = str.replace(/'/g, "");
  for (const [pattern, replacement] of NO_APOSTROPHE_CONTRACTIONS) {
    out = out.replace(pattern, replacement);
  }
  out = out.replace(/\bcan not\b/g, "cannot");
  return out.replace(/\s+/g, " ").trim();
};

const levenshtein = (a, b) => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const matrix = Array.from({ length: b.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      const cost = b[i - 1] === a[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
    }
  }
  return matrix[b.length][a.length];
};

/**
 * Checks a user's typed answer against the expected blank phrase.
 * Forgiving of case, punctuation, curly apostrophes, contractions, and omitted apostrophes.
 */
export function checkBlankAnswer(userInput, targetAnswer) {
  const rawUser = normalizeBasic(userInput);
  const rawTarget = normalizeBasic(targetAnswer);

  if (!rawUser) {
    return { isCorrect: false, isAlmost: false, expected: targetAnswer };
  }

  const userForms = new Set([
    rawUser,
    expandContractions(rawUser),
    stripApostropheAndExpand(rawUser),
    rawUser.replace(/'/g, ""),
    rawUser.replace(/-/g, " "),
  ]);

  const targetForms = new Set([
    rawTarget,
    expandContractions(rawTarget),
    stripApostropheAndExpand(rawTarget),
    rawTarget.replace(/'/g, ""),
    rawTarget.replace(/-/g, " "),
  ]);

  for (const u of userForms) {
    if (targetForms.has(u)) {
      return { isCorrect: true, isAlmost: false, expected: targetAnswer };
    }
  }

  // Check for minor 1-character typo on longer answers (>= 5 chars)
  const expandedUser = expandContractions(rawUser);
  const expandedTarget = expandContractions(rawTarget);
  const dist = levenshtein(expandedUser, expandedTarget);
  const isAlmost = expandedTarget.length >= 4 && dist <= 1;

  return {
    isCorrect: false,
    isAlmost,
    expected: targetAnswer,
  };
}

/**
 * Creates a Duolingo-like first-letter hint: "grab a bite" -> "g___  a  b___"
 */
export function getMaskedHint(answer = "") {
  return String(answer)
    .split(/\s+/)
    .map((word) => {
      if (word.length <= 1) return word;
      let masked = word[0];
      for (let i = 1; i < word.length; i++) {
        const ch = word[i];
        masked += /[A-Za-z0-9]/.test(ch) ? "_" : ch;
      }
      return masked;
    })
    .join("  ");
}
