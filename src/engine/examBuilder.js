import signsControls from '../data/signs_controls.json';
import roadRulesRow from '../data/road_rules_row.json';
import speedParking from '../data/speed_parking.json';
import emergenciesWeather from '../data/emergencies_weather.json';
import licensingDuiInsEquip from '../data/licensing_dui_ins_equip.json';

export const EXAM_TOTAL_QUESTIONS = 50;
export const EXAM_SIGNS_COUNT = 12;
export const EXAM_LAWS_COUNT = 38;
export const EXAM_PASS_THRESHOLD = 40;
export const EXAM_DURATION_MS = 60 * 60 * 1000; // 60 minutes

const HISTORY_STORAGE_KEY = 'fl_class_e_history_v1';
const ATTEMPTS_STORAGE_KEY = 'fl_class_e_attempts_v1';

export function getAllQuestions() {
  return [
    ...signsControls,
    ...roadRulesRow,
    ...speedParking,
    ...emergenciesWeather,
    ...licensingDuiInsEquip,
  ];
}

export function getPoolCounts() {
  const all = getAllQuestions();
  const signs = all.filter((q) => q.group === 'signs').length;
  const laws = all.filter((q) => q.group === 'laws').length;
  return { signs, laws, total: all.length };
}

export function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveHistory(history) {
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history));
  } catch {
    // Ignore storage quota errors in restricted browsing modes
  }
}

export function loadAttempts() {
  try {
    const raw = localStorage.getItem(ATTEMPTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveAttempts(attempts) {
  try {
    localStorage.setItem(ATTEMPTS_STORAGE_KEY, JSON.stringify(attempts.slice(0, 25)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getProgressSummary() {
  const all = getAllQuestions();
  const history = loadHistory();
  const attempts = loadAttempts();

  let unseen = 0;
  let needsReview = 0;
  let brushUp = 0;

  for (const q of all) {
    const rec = history[q.id];
    if (!rec || !rec.seenCount) {
      unseen++;
    } else if (rec.needsReview) {
      needsReview++;
    } else if (rec.brushUp) {
      brushUp++;
    }
  }

  const passedCount = attempts.filter((a) => a.passed).length;
  const lastAttempt = attempts[0] || null;

  return {
    totalPool: all.length,
    seenCount: all.length - unseen,
    unseenCount: unseen,
    needsReviewCount: needsReview,
    brushUpCount: brushUp,
    attemptCount: attempts.length,
    passedCount,
    lastAttempt,
  };
}

function shuffle(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Selects `count` questions from `pool` using adaptive priority:
 * 1. Unseen questions first (seenCount === 0)
 * 2. Previously missed questions that have not yet been answered correctly (without guessing) in 2 distinct sessions
 * 3. Previously guessed-right questions queued for brush-up (brushUp === true)
 * 4. Remaining seen/mastered questions, prioritizing least recently seen
 */
function selectAdaptive(pool, count, history) {
  if (pool.length < count) {
    throw new Error(`Insufficient question pool: need ${count}, found ${pool.length}`);
  }

  const unseen = [];
  const missedNeedsReview = [];
  const guessedBrushUp = [];
  const mastered = [];

  for (const q of pool) {
    const rec = history[q.id];
    if (!rec || !rec.seenCount) {
      unseen.push(q);
    } else if (rec.needsReview) {
      missedNeedsReview.push(q);
    } else if (rec.brushUp) {
      guessedBrushUp.push(q);
    } else {
      mastered.push(q);
    }
  }

  const orderedMastered = shuffle(mastered).sort((a, b) => {
    const aTime = history[a.id]?.lastSeenAt ?? 0;
    const bTime = history[b.id]?.lastSeenAt ?? 0;
    return aTime - bTime;
  });

  const combined = [
    ...shuffle(unseen),
    ...shuffle(missedNeedsReview),
    ...shuffle(guessedBrushUp),
    ...orderedMastered,
  ];

  return combined.slice(0, count);
}

/**
 * Builds an official-format 50-question Florida Class E exam:
 * exactly 12 signs + 38 laws, interleaved in randomized order.
 */
export function buildExam() {
  const all = getAllQuestions();
  const history = loadHistory();

  const signsPool = all.filter((q) => q.group === 'signs');
  const lawsPool = all.filter((q) => q.group === 'laws');

  const selectedSigns = selectAdaptive(signsPool, EXAM_SIGNS_COUNT, history);
  const selectedLaws = selectAdaptive(lawsPool, EXAM_LAWS_COUNT, history);

  return shuffle([...selectedSigns, ...selectedLaws]);
}

/**
 * Grades a completed (or early-finished) 50-question exam and updates localStorage history:
 * - Official Pass/Fail score counts all correct answers (including those marked "Guessed / Not sure").
 * - If `options.earlyFinish` is true (user chose to stop after reaching 40 correct), unattempted
 *   questions (`answers[i] === null`) are skipped and NOT penalized as missed in adaptive history.
 * - Missed questions are flagged `needsReview = true` with `correctStreakAfterMiss = 0`.
 * - Questions answered correctly while marked "Guessed / Not sure" are NOT credited toward confident
 *   mastery and are flagged `brushUp = true` so they resurface until answered correctly without guessing.
 * - Confident correct answers clear `brushUp` and increment `correctStreakAfterMiss` (clearing
 *   `needsReview` after 2 distinct confident correct sessions).
 */
export function scoreAndRecordExam(questions, answers, elapsedMs, guessed = [], options = {}) {
  const earlyFinish = Boolean(options && options.earlyFinish);
  const history = loadHistory();
  const now = Date.now();

  let attemptedCount = 0;
  let totalCorrect = 0;
  let signsCorrect = 0;
  let signsTotal = 0;
  let lawsCorrect = 0;
  let lawsTotal = 0;
  let guessedCount = 0;
  let luckyGuessesCount = 0;
  const categoryMap = new Map();

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    const selected = answers[i];

    if (earlyFinish && selected === null) {
      continue;
    }

    attemptedCount++;
    const isCorrect = selected === q.correctIndex;
    const isGuessed = Boolean(guessed[i]);

    if (isCorrect) totalCorrect++;
    if (isGuessed) {
      guessedCount++;
      if (isCorrect) luckyGuessesCount++;
    }

    if (q.group === 'signs') {
      signsTotal++;
      if (isCorrect) signsCorrect++;
    } else {
      lawsTotal++;
      if (isCorrect) lawsCorrect++;
    }

    const catStats = categoryMap.get(q.category) || { category: q.category, correct: 0, total: 0 };
    catStats.total++;
    if (isCorrect) catStats.correct++;
    categoryMap.set(q.category, catStats);

    const prev = history[q.id] || {
      seenCount: 0,
      needsReview: false,
      brushUp: false,
      correctStreakAfterMiss: 0,
      lastSeenAt: 0,
    };

    const next = {
      seenCount: prev.seenCount + 1,
      needsReview: prev.needsReview,
      brushUp: Boolean(prev.brushUp),
      correctStreakAfterMiss: prev.correctStreakAfterMiss,
      lastSeenAt: now,
    };

    if (!isCorrect) {
      next.needsReview = true;
      next.brushUp = false;
      next.correctStreakAfterMiss = 0;
    } else if (isGuessed) {
      // Lucky guess: counts toward official score, but queued for brush-up and does NOT advance mastery
      next.brushUp = true;
    } else {
      // Confident correct answer
      next.brushUp = false;
      if (prev.needsReview) {
        next.correctStreakAfterMiss = prev.correctStreakAfterMiss + 1;
        if (next.correctStreakAfterMiss >= 2) {
          next.needsReview = false;
        }
      }
    }

    history[q.id] = next;
  }

  saveHistory(history);

  const denominator = earlyFinish ? Math.max(1, attemptedCount) : questions.length;
  const passed = totalCorrect >= EXAM_PASS_THRESHOLD;
  const percentage = Math.round((totalCorrect / denominator) * 100);
  const categories = Array.from(categoryMap.values()).sort((a, b) =>
    a.category.localeCompare(b.category)
  );

  const result = {
    completedAt: now,
    totalQuestions: questions.length,
    attemptedCount,
    earlyFinish,
    totalCorrect,
    percentage,
    passed,
    signsCorrect,
    signsTotal,
    lawsCorrect,
    lawsTotal,
    guessedCount,
    luckyGuessesCount,
    elapsedMs,
    categories,
  };

  const attempts = loadAttempts();
  attempts.unshift({
    completedAt: now,
    totalCorrect,
    totalQuestions: questions.length,
    attemptedCount,
    earlyFinish,
    percentage,
    passed,
    signsCorrect,
    signsTotal,
    lawsCorrect,
    lawsTotal,
    guessedCount,
    luckyGuessesCount,
    elapsedMs,
  });
  saveAttempts(attempts);

  return result;
}
