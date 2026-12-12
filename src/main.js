import './style.css';
import {
  EXAM_DURATION_MS,
  EXAM_LAWS_COUNT,
  EXAM_PASS_THRESHOLD,
  EXAM_SIGNS_COUNT,
  EXAM_TOTAL_QUESTIONS,
  buildExam,
  exportProgressBackup,
  getDetailedStatistics,
  getPoolCounts,
  getProgressSummary,
  hydrateAttemptForReview,
  importProgressBackup,
  scoreAndRecordExam,
} from './engine/examBuilder.js';

const ACTIVE_SESSION_KEY = 'fl_class_e_active_session_v1';
const OPTION_LETTERS = ['A', 'B', 'C'];
const REPORT_EMAIL_TO = 'vinaypawan@gmail.com';

const app = document.getElementById('app');

let state = {
  view: 'home', // 'home' | 'exam' | 'results' | 'stats'
  questions: [],
  answers: [],
  locked: [],
  flagged: [],
  guessed: [],
  currentIndex: 0,
  lastResult: null, // { index, questionNumber, isCorrect } | null
  earlyPassPromptShown: false,
  earlyPassModalOpen: false,
  startedAt: 0,
  endTime: 0,
  mapOpen: false,
  confirmSubmitOpen: false,
  results: null,
  reviewFilter: 'all', // 'all' | 'missed' | 'flagged' | 'guessed'
  reviewReturnTo: 'home', // 'home' | 'stats'
  copyFeedback: false,
  backupNotice: null, // { type: 'success' | 'error', text: string } | null
};

let timerInterval = null;
let confettiRafId = null;
let copyFeedbackTimeout = null;

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function truncateText(str, maxLen) {
  const clean = String(str || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`;
}

function formatCountdown(ms) {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDuration(ms) {
  const totalSec = Math.max(1, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

function formatDateTime(ts) {
  try {
    return new Date(ts).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return new Date(ts).toISOString();
  }
}

function formatBackupFilename() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `fl-class-e-progress-${y}-${m}-${d}.json`;
}

function formatAttemptScore(a) {
  if (!a) return '—';
  const denom = a.earlyFinish ? (a.attemptedCount ?? a.totalQuestions) : a.totalQuestions;
  return `${a.totalCorrect}/${denom} (${a.percentage}%)`;
}

function saveActiveSession() {
  if (state.view !== 'exam') return;
  try {
    localStorage.setItem(
      ACTIVE_SESSION_KEY,
      JSON.stringify({
        questions: state.questions,
        answers: state.answers,
        locked: state.locked,
        flagged: state.flagged,
        guessed: state.guessed,
        currentIndex: state.currentIndex,
        lastResult: state.lastResult,
        earlyPassPromptShown: state.earlyPassPromptShown,
        startedAt: state.startedAt,
        endTime: state.endTime,
      })
    );
  } catch {
    // Ignore storage errors
  }
}

function clearActiveSession() {
  try {
    localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // Ignore
  }
}

function loadActiveSession() {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !Array.isArray(parsed.questions) ||
      parsed.questions.length !== EXAM_TOTAL_QUESTIONS
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function stopTimer() {
  if (timerInterval !== null) {
    clearInterval(timerInterval);
    timerInterval = null;
  }
}

function stopConfetti() {
  if (confettiRafId !== null) {
    cancelAnimationFrame(confettiRafId);
    confettiRafId = null;
  }
  const existing = document.getElementById('confetti-canvas');
  if (existing) existing.remove();
}

function launchConfetti() {
  stopConfetti();
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return;
  }

  const canvas = document.createElement('canvas');
  canvas.id = 'confetti-canvas';
  canvas.className = 'fixed inset-0 z-50 pointer-events-none';
  canvas.style.width = '100vw';
  canvas.style.height = '100dvh';
  document.body.appendChild(canvas);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const width = window.innerWidth;
  const height = window.innerHeight;
  canvas.width = Math.floor(width * dpr);
  canvas.height = Math.floor(height * dpr);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  ctx.scale(dpr, dpr);

  const colors = ['#10b981', '#0ea5e9', '#f59e0b', '#6366f1', '#ec4899', '#14b8a6'];
  const particles = Array.from({ length: 75 }, () => ({
    x: width * (0.1 + Math.random() * 0.8),
    y: -10 - Math.random() * 120,
    vx: (Math.random() - 0.5) * 4.5,
    vy: 2.2 + Math.random() * 4.2,
    size: 6 + Math.random() * 6,
    rotation: Math.random() * Math.PI * 2,
    vRot: (Math.random() - 0.5) * 0.22,
    color: colors[Math.floor(Math.random() * colors.length)],
    shape: Math.random() > 0.35 ? 'rect' : 'circle',
  }));

  const startTime = performance.now();
  const durationMs = 3400;

  function tick(now) {
    const elapsed = now - startTime;
    const progress = elapsed / durationMs;

    if (progress >= 1 || !document.getElementById('confetti-canvas')) {
      stopConfetti();
      return;
    }

    ctx.clearRect(0, 0, width, height);
    const alpha = progress > 0.7 ? Math.max(0, 1 - (progress - 0.7) / 0.3) : 1;
    ctx.globalAlpha = alpha;

    for (const p of particles) {
      p.x += p.vx + Math.sin(elapsed * 0.004 + p.rotation) * 0.6;
      p.y += p.vy;
      p.vy += 0.07;
      p.rotation += p.vRot;

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation);
      ctx.fillStyle = p.color;
      if (p.shape === 'rect') {
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.38, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    confettiRafId = requestAnimationFrame(tick);
  }

  confettiRafId = requestAnimationFrame(tick);
}

function startTimer() {
  stopTimer();
  timerInterval = setInterval(() => {
    if (state.view !== 'exam') {
      stopTimer();
      return;
    }
    const remaining = state.endTime - Date.now();
    const el = document.getElementById('exam-timer');
    if (el) {
      el.textContent = formatCountdown(remaining);
    }
    if (remaining <= 0) {
      stopTimer();
      finishExam({ earlyFinish: false });
    }
  }, 500);
}

function getAnsweredCount() {
  return state.answers.filter((a) => a !== null).length;
}

function getLockedCount() {
  return state.locked.filter(Boolean).length;
}

function getLockedCorrectCount() {
  let count = 0;
  for (let i = 0; i < state.questions.length; i++) {
    if (state.locked[i] && state.answers[i] === state.questions[i].correctIndex) {
      count++;
    }
  }
  return count;
}

function getUnlockedRemainingCount() {
  return EXAM_TOTAL_QUESTIONS - getLockedCount();
}

function findNextUnlockedIndex(fromIndex) {
  for (let i = fromIndex + 1; i < EXAM_TOTAL_QUESTIONS; i++) {
    if (!state.locked[i]) return i;
  }
  for (let i = 0; i < fromIndex; i++) {
    if (!state.locked[i]) return i;
  }
  return -1;
}

function findPrevUnlockedIndex(fromIndex) {
  for (let i = fromIndex - 1; i >= 0; i--) {
    if (!state.locked[i]) return i;
  }
  return -1;
}

/**
 * Locks the current question if an answer has been selected.
 * Updates `lastResult` and checks whether the 40-correct early pass threshold was just reached.
 */
function lockCurrentIfAnswered() {
  const idx = state.currentIndex;
  if (state.locked[idx] || state.answers[idx] === null) {
    return false;
  }

  state.locked[idx] = true;
  const q = state.questions[idx];
  const isCorrect = state.answers[idx] === q.correctIndex;
  state.lastResult = {
    index: idx,
    questionNumber: idx + 1,
    isCorrect,
  };

  const lockedCorrect = getLockedCorrectCount();
  const remainingUnlocked = getUnlockedRemainingCount();
  if (
    !state.earlyPassPromptShown &&
    lockedCorrect >= EXAM_PASS_THRESHOLD &&
    remainingUnlocked > 0
  ) {
    state.earlyPassPromptShown = true;
    state.earlyPassModalOpen = true;
  }

  return true;
}

function goHome() {
  if (state.view === 'exam') {
    saveActiveSession();
    stopTimer();
    stopConfetti();
  }
  state.mapOpen = false;
  state.confirmSubmitOpen = false;
  state.earlyPassModalOpen = false;
  state.backupNotice = null;
  state.view = 'home';
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function goStats() {
  if (state.view === 'exam') {
    saveActiveSession();
    stopTimer();
    stopConfetti();
  }
  state.mapOpen = false;
  state.confirmSubmitOpen = false;
  state.earlyPassModalOpen = false;
  state.view = 'stats';
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function startNewExam() {
  stopConfetti();
  const questions = buildExam();
  const now = Date.now();
  state = {
    view: 'exam',
    questions,
    answers: new Array(EXAM_TOTAL_QUESTIONS).fill(null),
    locked: new Array(EXAM_TOTAL_QUESTIONS).fill(false),
    flagged: new Array(EXAM_TOTAL_QUESTIONS).fill(false),
    guessed: new Array(EXAM_TOTAL_QUESTIONS).fill(false),
    currentIndex: 0,
    lastResult: null,
    earlyPassPromptShown: false,
    earlyPassModalOpen: false,
    startedAt: now,
    endTime: now + EXAM_DURATION_MS,
    mapOpen: false,
    confirmSubmitOpen: false,
    results: null,
    reviewFilter: 'all',
    reviewReturnTo: 'home',
    copyFeedback: false,
    backupNotice: null,
  };
  saveActiveSession();
  startTimer();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function resumeSavedExam() {
  stopConfetti();
  const saved = loadActiveSession();
  if (!saved) {
    startNewExam();
    return;
  }

  const locked =
    Array.isArray(saved.locked) && saved.locked.length === EXAM_TOTAL_QUESTIONS
      ? saved.locked
      : new Array(EXAM_TOTAL_QUESTIONS).fill(false);

  let currentIndex = Math.min(EXAM_TOTAL_QUESTIONS - 1, Math.max(0, saved.currentIndex || 0));
  if (locked[currentIndex]) {
    const firstUnlocked = locked.findIndex((isLocked) => !isLocked);
    if (firstUnlocked !== -1) {
      currentIndex = firstUnlocked;
    }
  }

  state = {
    view: 'exam',
    questions: saved.questions,
    answers: saved.answers,
    locked,
    flagged:
      Array.isArray(saved.flagged) && saved.flagged.length === EXAM_TOTAL_QUESTIONS
        ? saved.flagged
        : new Array(EXAM_TOTAL_QUESTIONS).fill(false),
    guessed:
      Array.isArray(saved.guessed) && saved.guessed.length === EXAM_TOTAL_QUESTIONS
        ? saved.guessed
        : new Array(EXAM_TOTAL_QUESTIONS).fill(false),
    currentIndex,
    lastResult: saved.lastResult || null,
    earlyPassPromptShown: Boolean(saved.earlyPassPromptShown),
    earlyPassModalOpen: false,
    startedAt: saved.startedAt,
    endTime: saved.endTime,
    mapOpen: false,
    confirmSubmitOpen: false,
    results: null,
    reviewFilter: 'all',
    reviewReturnTo: 'home',
    copyFeedback: false,
    backupNotice: null,
  };

  if (state.endTime <= Date.now()) {
    finishExam({ earlyFinish: false });
    return;
  }

  startTimer();
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function finishExam({ earlyFinish = false } = {}) {
  stopTimer();
  stopConfetti();
  const elapsedMs = Math.min(EXAM_DURATION_MS, Math.max(0, Date.now() - state.startedAt));
  const results = scoreAndRecordExam(
    state.questions,
    state.answers,
    elapsedMs,
    state.guessed,
    { earlyFinish },
    state.flagged
  );
  clearActiveSession();
  state.view = 'results';
  state.results = results;
  state.mapOpen = false;
  state.confirmSubmitOpen = false;
  state.earlyPassModalOpen = false;
  state.reviewFilter = 'all';
  state.reviewReturnTo = 'home';
  state.copyFeedback = false;
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function openSavedAttemptReview(attempt) {
  const hydrated = hydrateAttemptForReview(attempt);
  if (!hydrated) return;
  state.questions = hydrated.questions;
  state.answers = hydrated.answers;
  state.guessed = hydrated.guessed;
  state.flagged = hydrated.flagged;
  state.results = hydrated.results;
  state.reviewFilter = 'all';
  state.reviewReturnTo = 'stats';
  state.copyFeedback = false;
  state.view = 'results';
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function advanceNext() {
  const wasEarlyModalOpen = state.earlyPassModalOpen;
  lockCurrentIfAnswered();
  const nextIdx = findNextUnlockedIndex(state.currentIndex);

  if (nextIdx === -1) {
    finishExam({ earlyFinish: false });
    return;
  }

  state.currentIndex = nextIdx;
  saveActiveSession();
  renderExam();
  if (!wasEarlyModalOpen && state.earlyPassModalOpen) {
    launchConfetti();
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function navigatePrev() {
  const prevIdx = findPrevUnlockedIndex(state.currentIndex);
  if (prevIdx === -1) return;

  const wasEarlyModalOpen = state.earlyPassModalOpen;
  lockCurrentIfAnswered();
  const targetIdx = state.locked[prevIdx] ? findPrevUnlockedIndex(state.currentIndex) : prevIdx;
  if (targetIdx === -1) {
    finishExam({ earlyFinish: false });
    return;
  }

  state.currentIndex = targetIdx;
  saveActiveSession();
  renderExam();
  if (!wasEarlyModalOpen && state.earlyPassModalOpen) {
    launchConfetti();
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function jumpToUnlockedQuestion(targetIdx) {
  if (targetIdx === state.currentIndex || state.locked[targetIdx]) {
    state.mapOpen = false;
    renderExam();
    return;
  }

  const wasEarlyModalOpen = state.earlyPassModalOpen;
  lockCurrentIfAnswered();
  state.currentIndex = targetIdx;
  state.mapOpen = false;
  saveActiveSession();
  renderExam();
  if (!wasEarlyModalOpen && state.earlyPassModalOpen) {
    launchConfetti();
  }
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderHome() {
  const pool = getPoolCounts();
  const summary = getProgressSummary();
  const savedSession = loadActiveSession();

  let lastAttemptText = '';
  if (summary.lastAttempt) {
    const la = summary.lastAttempt;
    if (la.earlyFinish) {
      const att = la.attemptedCount ?? la.totalQuestions;
      lastAttemptText = `${la.totalCorrect}/${att} answered (${la.percentage}%) — PASS (Early Pass)`;
    } else {
      lastAttemptText = `${la.totalCorrect}/${la.totalQuestions} (${la.percentage}%) — ${la.passed ? 'PASS' : 'FAIL'}`;
    }
  }

  app.innerHTML = `
    <header class="bg-[#0f2942] text-white border-b border-slate-800">
      <div class="max-w-2xl mx-auto px-4 py-4 flex items-center justify-between">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-widest text-sky-300">FLHSMV Official Format</p>
          <h1 class="text-lg font-bold tracking-tight">Florida Class E Knowledge Exam</h1>
        </div>
        <span class="text-xs font-semibold px-2.5 py-1 rounded bg-white/10 text-slate-100">${pool.total} Qs</span>
      </div>
    </header>

    <main class="flex-1 max-w-2xl w-full mx-auto px-4 py-6 flex flex-col gap-5">
      ${
        savedSession
          ? `
        <section class="bg-sky-50 rounded-xl border-2 border-[#0f2942]/30 shadow-xs p-4 flex flex-col gap-3">
          <div class="flex items-center justify-between gap-2">
            <div>
              <p class="text-xs font-bold uppercase tracking-wider text-sky-800">Exam In Progress</p>
              <p class="text-sm font-semibold text-slate-900 mt-0.5 tabular-nums">
                ${savedSession.answers.filter((a) => a !== null).length} of ${EXAM_TOTAL_QUESTIONS} answered · ${formatCountdown(savedSession.endTime - Date.now())} remaining
              </p>
            </div>
          </div>
          <div class="flex flex-col sm:flex-row gap-2.5">
            <button
              id="btn-resume-exam"
              type="button"
              class="flex-1 py-3 px-4 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] active:bg-[#0a1d2f] text-white font-semibold text-sm shadow-xs cursor-pointer transition-colors"
            >
              Resume In-Progress Exam
            </button>
            <button
              id="btn-start-exam"
              type="button"
              class="py-3 px-4 rounded-xl bg-white hover:bg-slate-100 text-slate-800 font-semibold text-sm border border-slate-300 cursor-pointer transition-colors"
            >
              Start New 50-Question Exam
            </button>
          </div>
        </section>
      `
          : ''
      }

      <section class="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <button
          id="${savedSession ? 'btn-enter-test-resume' : 'btn-start-exam'}"
          type="button"
          class="text-left p-5 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] active:bg-[#0a1d2f] text-white shadow-xs cursor-pointer transition-colors flex flex-col justify-between gap-3"
        >
          <div>
            <span class="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-white/15 text-sky-200">
              50 Questions · 60 Min
            </span>
            <h2 class="text-lg font-bold mt-2.5">Enter Test Mode</h2>
            <p class="text-xs text-slate-200 mt-1 leading-relaxed">
              ${
                savedSession
                  ? 'Continue your active 50-question FLHSMV kiosk exam right where you left off.'
                  : 'Start a fresh official-format 50-question exam (38 Laws + 12 Signs).'
              }
            </p>
          </div>
          <span class="text-xs font-semibold text-sky-200">
            ${savedSession ? 'Resume Exam →' : 'Start Exam →'}
          </span>
        </button>

        <button
          id="btn-view-stats"
          type="button"
          class="text-left p-5 rounded-xl bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-900 border-2 border-slate-200 shadow-xs cursor-pointer transition-colors flex flex-col justify-between gap-3"
        >
          <div>
            <span class="inline-block text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-700 tabular-nums">
              ${summary.attemptCount} ${summary.attemptCount === 1 ? 'Exam' : 'Exams'} · ${summary.seenCount}/${summary.totalPool} Seen
            </span>
            <h2 class="text-lg font-bold mt-2.5">View Statistics</h2>
            <p class="text-xs text-slate-600 mt-1 leading-relaxed">
              Pool mastery tiers, past-exam drilldown, and JSON backup export, share &amp; restore.
            </p>
          </div>
          <span class="text-xs font-semibold text-[#0f2942]">Open Statistics &amp; Data →</span>
        </button>
      </section>

      ${
        summary.attemptCount > 0 || summary.seenCount > 0
          ? `
        <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-4">
          <div class="flex items-center justify-between text-xs text-slate-600">
            <span>Pool Covered: <strong class="text-slate-900 tabular-nums">${summary.seenCount} / ${summary.totalPool}</strong></span>
            <span>Completed Exams: <strong class="text-slate-900 tabular-nums">${summary.attemptCount}</strong> (${summary.passedCount} passed)</span>
          </div>
          ${
            lastAttemptText
              ? `<p class="text-xs text-slate-500 mt-2">Last attempt: <strong class="text-slate-800">${escapeHtml(lastAttemptText)}</strong></p>`
              : ''
          }
        </section>
      `
          : ''
      }

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <h2 class="text-base font-bold text-slate-900 mb-3">Official Exam Parameters</h2>
        <dl class="grid grid-cols-2 gap-3 text-sm">
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Exam Length</dt>
            <dd class="font-bold text-slate-900 mt-0.5">${EXAM_TOTAL_QUESTIONS} Questions</dd>
            <p class="text-xs text-slate-500 mt-0.5">${EXAM_LAWS_COUNT} Road Rules · ${EXAM_SIGNS_COUNT} Road Signs</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Time Limit</dt>
            <dd class="font-bold text-slate-900 mt-0.5">60 Minutes</dd>
            <p class="text-xs text-slate-500 mt-0.5">Auto-submits at 00:00</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Passing Score</dt>
            <dd class="font-bold text-slate-900 mt-0.5">${EXAM_PASS_THRESHOLD} / ${EXAM_TOTAL_QUESTIONS} (80%)</dd>
            <p class="text-xs text-slate-500 mt-0.5">Early pass at 40 correct</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Verified Pool</dt>
            <dd class="font-bold text-slate-900 mt-0.5">${pool.total} Questions</dd>
            <p class="text-xs text-slate-500 mt-0.5">${pool.laws} Laws · ${pool.signs} Signs</p>
          </div>
        </dl>

        <div class="mt-4 pt-4 border-t border-slate-200 text-xs text-slate-600 space-y-1.5">
          <p><strong>FLHSMV kiosk conditions:</strong> Submitted answers lock on advance, showing only whether the last attempted question was correct or incorrect. Zero hints, answer reveals, or explanations appear until the exam finishes.</p>
          <p><strong>Adaptive selection:</strong> Prioritizes unseen questions first, then resurfaces previously missed items and lucky guesses until answered confidently.</p>
        </div>
      </section>
    </main>
  `;

  document.getElementById('btn-start-exam')?.addEventListener('click', startNewExam);
  document.getElementById('btn-resume-exam')?.addEventListener('click', resumeSavedExam);
  document.getElementById('btn-enter-test-resume')?.addEventListener('click', resumeSavedExam);
  document.getElementById('btn-view-stats')?.addEventListener('click', goStats);
}

function renderExam() {
  const q = state.questions[state.currentIndex];
  const selected = state.answers[state.currentIndex];
  const isFlagged = state.flagged[state.currentIndex];
  const isGuessed = state.guessed[state.currentIndex];
  const answeredCount = getAnsweredCount();
  const remainingMs = state.endTime - Date.now();
  const prevUnlockedIdx = findPrevUnlockedIndex(state.currentIndex);
  const nextUnlockedIdx = findNextUnlockedIndex(state.currentIndex);
  const isFinalUnlocked = nextUnlockedIdx === -1;
  const nextDisabled = isFinalUnlocked && selected === null;
  const nextLabel = isFinalUnlocked ? 'Finish Exam' : selected !== null ? 'Next' : 'Skip';

  app.innerHTML = `
    <header class="sticky top-0 z-20 bg-[#0f2942] text-white border-b border-slate-800">
      <div class="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
        <div class="flex items-center gap-2.5 min-w-0">
          <button
            id="btn-exam-home"
            type="button"
            class="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer transition-colors shrink-0"
            title="Return to Home (progress is saved)"
          >
            Home
          </button>
          <div class="min-w-0">
            <div class="text-sm font-bold leading-tight truncate">Question ${state.currentIndex + 1} of ${EXAM_TOTAL_QUESTIONS}</div>
            <div class="text-xs text-slate-300 mt-0.5 tabular-nums">Answered: ${answeredCount} / ${EXAM_TOTAL_QUESTIONS}</div>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <div
            id="exam-timer"
            aria-label="Time remaining"
            class="px-3 py-1.5 rounded-lg bg-slate-900/70 border border-white/15 font-mono text-sm font-bold tracking-wider tabular-nums"
          >
            ${formatCountdown(remainingMs)}
          </div>
          <button
            id="btn-toggle-map"
            type="button"
            class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer transition-colors"
            aria-expanded="${state.mapOpen ? 'true' : 'false'}"
          >
            Map
          </button>
        </div>
      </div>
    </header>

    <main class="flex-1 max-w-3xl w-full mx-auto px-4 py-5 flex flex-col gap-4">
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs font-medium text-slate-500 uppercase tracking-wide">${escapeHtml(q.group === 'signs' ? 'Road Signs & Controls' : 'Road Rules & Traffic Laws')}</span>
        <button
          id="btn-flag"
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
            isFlagged
              ? 'bg-amber-50 border-amber-400 text-amber-900'
              : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
          }"
        >
          <span>${isFlagged ? '★ Flagged for Review' : '☆ Flag for Review'}</span>
        </button>
      </div>

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        ${
          state.lastResult
            ? `
          <div class="mb-4">
            <span
              role="status"
              aria-live="polite"
              class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold border tabular-nums ${
                state.lastResult.isCorrect
                  ? 'bg-emerald-50/80 border-emerald-200 text-emerald-800'
                  : 'bg-rose-50/80 border-rose-200 text-rose-800'
              }"
            >
              Last Q (#${state.lastResult.questionNumber}): ${state.lastResult.isCorrect ? '✓ Correct' : '✗ Incorrect'}
            </span>
          </div>
        `
            : ''
        }

        ${
          q.signId
            ? `
          <div class="mb-5 flex justify-center bg-slate-50 rounded-lg border border-slate-200/80 p-4">
            <img
              src="./signs/${encodeURIComponent(q.signId)}.svg"
              alt="Road sign illustration"
              class="w-36 h-36 sm:w-44 sm:h-44 object-contain"
              draggable="false"
            />
          </div>
        `
            : ''
        }

        <h2 class="text-base sm:text-lg font-semibold text-slate-900 leading-snug">
          ${escapeHtml(q.question)}
        </h2>

        <div class="mt-5 flex flex-col gap-3" role="radiogroup" aria-label="Answer choices">
          ${q.options
            .map((opt, idx) => {
              const isSelected = selected === idx;
              return `
                <button
                  type="button"
                  data-option-index="${idx}"
                  role="radio"
                  aria-checked="${isSelected ? 'true' : 'false'}"
                  class="option-btn w-full text-left p-4 rounded-xl border-2 flex items-start gap-3.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'border-[#0f2942] bg-sky-50/70 text-slate-900'
                      : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 text-slate-800'
                  }"
                >
                  <span
                    class="shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border ${
                      isSelected
                        ? 'bg-[#0f2942] border-[#0f2942] text-white'
                        : 'bg-slate-100 border-slate-300 text-slate-700'
                    }"
                  >
                    ${OPTION_LETTERS[idx]}
                  </span>
                  <span class="text-sm sm:text-base leading-snug pt-0.5">${escapeHtml(opt)}</span>
                </button>
              `;
            })
            .join('')}
        </div>

        <div class="mt-4 pt-3 border-t border-slate-100 flex items-center">
          <label class="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
            <input
              id="chk-guessed"
              type="checkbox"
              ${isGuessed ? 'checked' : ''}
              class="w-4 h-4 rounded border-slate-300 text-[#0f2942] focus:ring-[#0f2942] cursor-pointer"
            />
            <span>Guessed / Not sure</span>
          </label>
        </div>
      </section>
    </main>

    <footer class="sticky bottom-0 z-20 bg-white border-t border-slate-200">
      <div class="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2">
        <button
          id="btn-prev"
          type="button"
          ${prevUnlockedIdx === -1 ? 'disabled' : ''}
          class="px-4 py-3 rounded-xl border border-slate-300 bg-white text-slate-800 font-semibold text-sm hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          Previous
        </button>

        <button
          id="btn-submit-trigger"
          type="button"
          class="px-4 py-3 rounded-xl border border-slate-300 bg-slate-100 hover:bg-slate-200 text-slate-900 font-semibold text-sm cursor-pointer transition-colors"
        >
          Submit Exam
        </button>

        <button
          id="btn-next"
          type="button"
          ${nextDisabled ? 'disabled' : ''}
          class="px-5 py-3 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white font-semibold text-sm disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors"
        >
          ${nextLabel}
        </button>
      </div>
    </footer>

    ${state.mapOpen ? renderQuestionMapModal() : ''}
    ${state.confirmSubmitOpen ? renderConfirmSubmitModal(answeredCount) : ''}
    ${state.earlyPassModalOpen ? renderEarlyPassModal() : ''}
  `;

  document.getElementById('btn-exam-home')?.addEventListener('click', goHome);

  document.querySelectorAll('.option-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-option-index'));
      state.answers[state.currentIndex] = idx;
      saveActiveSession();
      renderExam();
    });
  });

  document.getElementById('btn-flag')?.addEventListener('click', () => {
    state.flagged[state.currentIndex] = !state.flagged[state.currentIndex];
    saveActiveSession();
    renderExam();
  });

  document.getElementById('chk-guessed')?.addEventListener('change', (e) => {
    state.guessed[state.currentIndex] = Boolean(e.target.checked);
    saveActiveSession();
  });

  document.getElementById('btn-prev')?.addEventListener('click', navigatePrev);
  document.getElementById('btn-next')?.addEventListener('click', advanceNext);

  document.getElementById('btn-toggle-map')?.addEventListener('click', () => {
    state.mapOpen = !state.mapOpen;
    state.confirmSubmitOpen = false;
    renderExam();
  });

  document.getElementById('btn-submit-trigger')?.addEventListener('click', () => {
    state.confirmSubmitOpen = true;
    state.mapOpen = false;
    renderExam();
  });

  if (state.mapOpen) {
    document.getElementById('btn-close-map')?.addEventListener('click', () => {
      state.mapOpen = false;
      renderExam();
    });
    document.getElementById('map-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'map-backdrop') {
        state.mapOpen = false;
        renderExam();
      }
    });
    document.querySelectorAll('.map-cell').forEach((cell) => {
      cell.addEventListener('click', () => {
        const targetIdx = Number(cell.getAttribute('data-q-index'));
        jumpToUnlockedQuestion(targetIdx);
      });
    });
  }

  if (state.confirmSubmitOpen) {
    document.getElementById('btn-cancel-submit')?.addEventListener('click', () => {
      state.confirmSubmitOpen = false;
      renderExam();
    });
    document.getElementById('btn-confirm-submit')?.addEventListener('click', () => {
      lockCurrentIfAnswered();
      finishExam({ earlyFinish: false });
    });
  }

  if (state.earlyPassModalOpen) {
    document.getElementById('btn-early-keep-going')?.addEventListener('click', () => {
      stopConfetti();
      state.earlyPassModalOpen = false;
      renderExam();
    });
    document.getElementById('btn-early-finish')?.addEventListener('click', () => {
      finishExam({ earlyFinish: true });
    });
  }
}

function renderQuestionMapModal() {
  const flaggedCount = state.flagged.filter(Boolean).length;
  const lockedCount = getLockedCount();
  const remainingCount = EXAM_TOTAL_QUESTIONS - lockedCount;

  return `
    <div id="map-backdrop" class="fixed inset-0 z-30 bg-slate-900/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div class="bg-white w-full sm:max-w-lg rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200 max-h-[85dvh] flex flex-col">
        <div class="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 class="text-base font-bold text-slate-900">Question Map (1–50)</h3>
            <p class="text-xs text-slate-500 mt-0.5">Submitted: ${lockedCount} · Remaining: ${remainingCount} · Flagged: ${flaggedCount}</p>
          </div>
          <button id="btn-close-map" type="button" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 cursor-pointer">
            Close
          </button>
        </div>

        <div class="p-4 overflow-y-auto">
          <div class="grid grid-cols-5 sm:grid-cols-10 gap-2">
            ${state.questions
              .map((_, i) => {
                const isCurrent = i === state.currentIndex;
                const isLocked = state.locked[i];
                const isFlagged = state.flagged[i];

                let cls = 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200 cursor-pointer';
                if (isLocked) cls = 'bg-slate-600 text-white/90 border-slate-600 opacity-75 cursor-not-allowed';
                if (isCurrent) cls = 'bg-[#0f2942] text-white border-[#0f2942] ring-2 ring-sky-400 cursor-pointer';

                return `
                  <button
                    type="button"
                    data-q-index="${i}"
                    ${isLocked ? 'disabled' : ''}
                    aria-label="Question ${i + 1}${isLocked ? ' (submitted and locked)' : ''}"
                    class="map-cell relative h-10 rounded-lg border text-xs font-bold tabular-nums transition-colors ${cls}"
                  >
                    ${i + 1}
                    ${
                      isFlagged
                        ? '<span class="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-amber-400 border border-white" aria-label="Flagged"></span>'
                        : ''
                    }
                  </button>
                `;
              })
              .join('')}
          </div>

          <div class="mt-4 pt-3 border-t border-slate-200 flex flex-wrap gap-4 text-xs text-slate-600">
            <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-slate-600 opacity-75 inline-block"></span> Submitted (Locked)</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded bg-slate-100 border border-slate-300 inline-block"></span> Unanswered</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-3 h-3 rounded-full bg-amber-400 inline-block"></span> Flagged</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderConfirmSubmitModal(answeredCount) {
  const unanswered = EXAM_TOTAL_QUESTIONS - answeredCount;
  return `
    <div class="fixed inset-0 z-30 bg-slate-900/50 flex items-center justify-center p-4">
      <div class="bg-white w-full max-w-md rounded-2xl shadow-xl border border-slate-200 p-5">
        <h3 class="text-base font-bold text-slate-900">Submit Exam for Grading?</h3>
        <p class="text-sm text-slate-600 mt-2">
          You have answered <strong>${answeredCount} of ${EXAM_TOTAL_QUESTIONS}</strong> questions.
          ${
            unanswered > 0
              ? `<span class="block mt-1.5 text-amber-800 font-medium">${unanswered} unanswered question${unanswered === 1 ? '' : 's'} will be marked incorrect.</span>`
              : 'All 50 questions have been answered.'
          }
        </p>
        <div class="mt-5 flex items-center justify-end gap-2.5">
          <button
            id="btn-cancel-submit"
            type="button"
            class="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-sm font-semibold cursor-pointer"
          >
            Return to Exam
          </button>
          <button
            id="btn-confirm-submit"
            type="button"
            class="px-4 py-2.5 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white text-sm font-semibold cursor-pointer"
          >
            Submit & View Results
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderEarlyPassModal() {
  const remaining = getUnlockedRemainingCount();
  return `
    <div class="fixed inset-0 z-40 bg-slate-900/55 flex items-center justify-center p-4">
      <div class="bg-white w-full max-w-md rounded-2xl shadow-2xl border-2 border-emerald-400 p-6 text-center">
        <div class="inline-flex items-center justify-center w-12 h-12 rounded-full bg-emerald-100 text-2xl mb-3" aria-hidden="true">
          &#x1F389;
        </div>
        <h3 class="text-lg font-extrabold text-slate-900 leading-snug">
          Congratulations! You Passed!
        </h3>
        <p class="text-xs font-semibold uppercase tracking-wide text-emerald-700 mt-1">
          40 Correct Reached
        </p>
        <p class="text-sm text-slate-600 mt-3 leading-relaxed">
          You have already met Florida's official 40-correct passing threshold. Want to keep going for the remaining <strong>${remaining} question${remaining === 1 ? '' : 's'}</strong> for extra practice?
        </p>
        <div class="mt-5 flex flex-col gap-2.5">
          <button
            id="btn-early-keep-going"
            type="button"
            class="w-full py-3 px-4 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white text-sm font-semibold cursor-pointer transition-colors"
          >
            Keep Going (${remaining} left)
          </button>
          <button
            id="btn-early-finish"
            type="button"
            class="w-full py-3 px-4 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-sm font-semibold cursor-pointer transition-colors"
          >
            Finish & View Results
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderStats() {
  const stats = getDetailedStatistics();
  const savedSession = loadActiveSession();
  const pctOf = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const mPct = pctOf(stats.overall.mastered, stats.overall.total);
  const rPct = pctOf(stats.overall.needsReview, stats.overall.total);
  const bPct = pctOf(stats.overall.brushUp, stats.overall.total);

  app.innerHTML = `
    <header class="bg-[#0f2942] text-white border-b border-slate-800">
      <div class="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-widest text-sky-300">Progress &amp; Backup</p>
          <h1 class="text-lg font-bold tracking-tight">Statistics &amp; History</h1>
        </div>
        <div class="flex items-center gap-2">
          <button
            id="btn-stats-home"
            type="button"
            class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
          >
            ← Home
          </button>
          <button
            id="btn-stats-test"
            type="button"
            class="px-3 py-1.5 rounded-lg bg-sky-500/25 hover:bg-sky-500/35 border border-sky-300/30 text-xs font-semibold cursor-pointer"
          >
            ${savedSession ? 'Resume Exam' : 'Enter Test Mode'}
          </button>
        </div>
      </div>
    </header>

    <main class="flex-1 max-w-3xl w-full mx-auto px-4 py-6 flex flex-col gap-5">
      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <h2 class="text-sm font-bold text-slate-900 mb-3">Exam Performance Summary</h2>
        <dl class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Completed</dt>
            <dd class="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">${stats.attemptCount}</dd>
            <p class="text-[11px] text-slate-500 mt-0.5">Last 25 stored</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Pass Rate</dt>
            <dd class="text-lg font-extrabold ${stats.attemptCount > 0 && stats.passRate >= 80 ? 'text-emerald-700' : 'text-slate-900'} mt-0.5 tabular-nums">
              ${stats.attemptCount > 0 ? `${stats.passRate}%` : '—'}
            </dd>
            <p class="text-[11px] text-slate-500 mt-0.5 tabular-nums">${stats.passedCount} / ${stats.attemptCount} passed</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Latest Score</dt>
            <dd class="text-base font-extrabold text-slate-900 mt-1 tabular-nums">${formatAttemptScore(stats.latestAttempt)}</dd>
            <p class="text-[11px] text-slate-500 mt-0.5">${stats.latestAttempt ? (stats.latestAttempt.passed ? 'PASS' : 'FAIL') : 'No attempts yet'}</p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <dt class="text-xs text-slate-500 font-medium">Best Score</dt>
            <dd class="text-base font-extrabold text-emerald-700 mt-1 tabular-nums">${formatAttemptScore(stats.bestAttempt)}</dd>
            <p class="text-[11px] text-slate-500 mt-0.5">${stats.bestAttempt ? formatDateTime(stats.bestAttempt.completedAt) : '—'}</p>
          </div>
        </dl>
      </section>

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <div class="flex items-center justify-between gap-2 mb-3">
          <h2 class="text-sm font-bold text-slate-900">500-Question Pool Mastery</h2>
          <span class="text-xs font-semibold text-slate-600 tabular-nums">
            Seen: ${stats.overall.seen} / ${stats.overall.total} (${pctOf(stats.overall.seen, stats.overall.total)}%)
          </span>
        </div>

        <div class="w-full h-3 rounded-full bg-slate-100 overflow-hidden flex border border-slate-200/80 mb-4" aria-label="Pool mastery breakdown">
          <div style="width:${mPct}%" class="bg-emerald-500 h-full" title="Confidently Mastered"></div>
          <div style="width:${bPct}%" class="bg-amber-400 h-full" title="Lucky Guesses (Brush-Up)"></div>
          <div style="width:${rPct}%" class="bg-rose-500 h-full" title="Needs Review (Missed)"></div>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <div class="rounded-lg p-3 bg-emerald-50/70 border border-emerald-200">
            <div class="text-emerald-800 font-medium">Confidently Mastered</div>
            <div class="text-lg font-extrabold text-emerald-950 mt-0.5 tabular-nums">${stats.overall.mastered}</div>
          </div>
          <div class="rounded-lg p-3 bg-rose-50/70 border border-rose-200">
            <div class="text-rose-800 font-medium">Needs Review (Missed)</div>
            <div class="text-lg font-extrabold text-rose-950 mt-0.5 tabular-nums">${stats.overall.needsReview}</div>
          </div>
          <div class="rounded-lg p-3 bg-amber-50/70 border border-amber-200">
            <div class="text-amber-900 font-medium">Lucky Guesses</div>
            <div class="text-lg font-extrabold text-amber-950 mt-0.5 tabular-nums">${stats.overall.brushUp}</div>
          </div>
          <div class="rounded-lg p-3 bg-slate-50 border border-slate-200">
            <div class="text-slate-600 font-medium">Unseen</div>
            <div class="text-lg font-extrabold text-slate-900 mt-0.5 tabular-nums">${stats.overall.unseen}</div>
          </div>
        </div>

        <div class="mt-4 pt-4 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <div class="flex items-center justify-between font-semibold text-slate-800">
              <span>Road Signs (${stats.signs.total})</span>
              <span class="tabular-nums">${stats.signs.seen}/${stats.signs.total} seen</span>
            </div>
            <p class="text-slate-500 mt-1 tabular-nums">
              Mastered: ${stats.signs.mastered} · Missed: ${stats.signs.needsReview} · Lucky: ${stats.signs.brushUp} · Unseen: ${stats.signs.unseen}
            </p>
          </div>
          <div class="bg-slate-50 rounded-lg p-3 border border-slate-200/80">
            <div class="flex items-center justify-between font-semibold text-slate-800">
              <span>Traffic Laws (${stats.laws.total})</span>
              <span class="tabular-nums">${stats.laws.seen}/${stats.laws.total} seen</span>
            </div>
            <p class="text-slate-500 mt-1 tabular-nums">
              Mastered: ${stats.laws.mastered} · Missed: ${stats.laws.needsReview} · Lucky: ${stats.laws.brushUp} · Unseen: ${stats.laws.unseen}
            </p>
          </div>
        </div>
      </section>

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <h2 class="text-sm font-bold text-slate-900">Export, Share &amp; Restore Progress (JSON)</h2>
        <p class="text-xs text-slate-600 mt-1">
          Back up your adaptive mastery history and recent exam attempts as a JSON file, share it via iPhone AirDrop/Messages/Mail, or restore a backup on any device.
        </p>

        ${
          state.backupNotice
            ? `
          <div class="mt-3 px-3 py-2.5 rounded-lg text-xs font-medium border ${
            state.backupNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }">
            ${escapeHtml(state.backupNotice.text)}
          </div>
        `
            : ''
        }

        <div class="mt-3.5 flex flex-wrap items-center gap-2.5">
          <button
            id="btn-download-json"
            type="button"
            class="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Save / Download JSON
          </button>
          <button
            id="btn-share-json"
            type="button"
            class="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Share JSON
          </button>
          <label
            for="input-import-json"
            class="flex-1 sm:flex-none text-center px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer transition-colors"
          >
            Import JSON
          </label>
          <input
            id="input-import-json"
            type="file"
            accept="application/json,.json"
            class="sr-only"
          />
        </div>
      </section>

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <div class="flex items-center justify-between gap-2 mb-3">
          <h2 class="text-sm font-bold text-slate-900">Recent Attempts (Last ${stats.attempts.length})</h2>
          <span class="text-xs text-slate-500">Tap an attempt to open full review</span>
        </div>

        ${
          stats.attempts.length === 0
            ? `<p class="text-sm text-slate-500 py-4 text-center">No completed exams yet. Enter Test Mode to take your first 50-question exam.</p>`
            : `
          <div class="flex flex-col gap-2.5">
            ${stats.attempts
              .map((a, idx) => {
                const hasDetails = Array.isArray(a.items) && a.items.length > 0;
                const badgeText = a.passed ? (a.earlyFinish ? 'EARLY PASS' : 'PASS') : 'FAIL';
                const badgeCls = a.passed
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-rose-100 text-rose-800';
                const denom = a.earlyFinish ? (a.attemptedCount ?? a.totalQuestions) : a.totalQuestions;

                return `
                  <button
                    type="button"
                    data-attempt-index="${idx}"
                    ${hasDetails ? '' : 'disabled'}
                    class="attempt-row w-full text-left p-3.5 rounded-xl border transition-colors ${
                      hasDetails
                        ? 'border-slate-200 bg-slate-50/70 hover:bg-sky-50/60 hover:border-sky-300 cursor-pointer'
                        : 'border-slate-200/70 bg-slate-50/40 opacity-80 cursor-default'
                    }"
                  >
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div class="flex items-center gap-2">
                        <span class="px-2 py-0.5 rounded text-[11px] font-bold ${badgeCls}">${badgeText}</span>
                        <span class="text-sm font-extrabold text-slate-900 tabular-nums">${a.totalCorrect}/${denom} (${a.percentage}%)</span>
                      </div>
                      <span class="text-xs text-slate-500">${escapeHtml(formatDateTime(a.completedAt))}</span>
                    </div>
                    <div class="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 tabular-nums">
                      <span>Signs: ${a.signsCorrect}/${a.signsTotal} · Laws: ${a.lawsCorrect}/${a.lawsTotal} · Lucky: ${a.luckyGuessesCount ?? 0} · ${formatDuration(a.elapsedMs ?? 0)}</span>
                      <span class="font-semibold ${hasDetails ? 'text-[#0f2942]' : 'text-slate-400'}">
                        ${hasDetails ? 'Review →' : 'Summary only'}
                      </span>
                    </div>
                  </button>
                `;
              })
              .join('')}
          </div>
        `
        }
      </section>
    </main>
  `;

  document.getElementById('btn-stats-home')?.addEventListener('click', goHome);
  document.getElementById('btn-stats-test')?.addEventListener('click', () => {
    if (loadActiveSession()) {
      resumeSavedExam();
    } else {
      startNewExam();
    }
  });

  document.getElementById('btn-download-json')?.addEventListener('click', () => {
    try {
      const payload = exportProgressBackup();
      const jsonStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = formatBackupFilename();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      state.backupNotice = {
        type: 'success',
        text: `Downloaded ${a.download} (${Object.keys(payload.history).length} questions tracked, ${payload.attempts.length} attempts).`,
      };
      renderStats();
    } catch {
      state.backupNotice = {
        type: 'error',
        text: 'Could not generate JSON download in this browser.',
      };
      renderStats();
    }
  });

  document.getElementById('btn-share-json')?.addEventListener('click', async () => {
    const payload = exportProgressBackup();
    const jsonStr = JSON.stringify(payload, null, 2);
    const filename = formatBackupFilename();

    try {
      if (typeof navigator.share === 'function') {
        const file = new File([jsonStr], filename, { type: 'application/json' });
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({
            files: [file],
            title: 'FL Class E Progress Backup',
          });
          return;
        }
        await navigator.share({
          title: 'FL Class E Progress Backup',
          text: jsonStr,
        });
        return;
      }

      await copyTextToClipboard(jsonStr);
      state.backupNotice = {
        type: 'success',
        text: 'File sharing is unavailable in this browser — copied JSON backup to clipboard instead.',
      };
      renderStats();
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      try {
        await copyTextToClipboard(jsonStr);
        state.backupNotice = {
          type: 'success',
          text: 'Copied JSON backup to clipboard.',
        };
      } catch {
        state.backupNotice = {
          type: 'error',
          text: 'Unable to share or copy JSON backup.',
        };
      }
      renderStats();
    }
  });

  document.getElementById('input-import-json')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const outcome = importProgressBackup(parsed);
      if (outcome.ok) {
        state.backupNotice = {
          type: 'success',
          text: `Backup restored: ${outcome.historyCount} question records and ${outcome.attemptCount} exam attempts loaded.`,
        };
      } else {
        state.backupNotice = {
          type: 'error',
          text: outcome.error,
        };
      }
    } catch {
      state.backupNotice = {
        type: 'error',
        text: 'Could not parse JSON file. Please select a valid FL Class E progress backup (.json).',
      };
    }
    renderStats();
  });

  document.querySelectorAll('.attempt-row').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-attempt-index'));
      const attempt = stats.attempts[idx];
      if (attempt) openSavedAttemptReview(attempt);
    });
  });
}

function getAttemptedItems(r) {
  return state.questions
    .map((q, index) => ({
      q,
      index,
      userAnswer: state.answers[index],
      isCorrect: state.answers[index] === q.correctIndex,
      isFlagged: state.flagged[index],
      isGuessed: state.guessed[index],
    }))
    .filter((item) => (!r.earlyFinish ? true : item.userAnswer !== null));
}

function buildExamReportText({ maxMissed = Infinity, maxLucky = Infinity } = {}) {
  const r = state.results;
  const attemptedItems = getAttemptedItems(r);
  const missedItems = attemptedItems.filter((item) => !item.isCorrect);
  const luckyGuessItems = attemptedItems.filter((item) => item.isCorrect && item.isGuessed);

  const resultLabel = r.passed
    ? r.earlyFinish
      ? 'PASS (Early Pass — 40-correct threshold met)'
      : 'PASS'
    : 'FAIL';

  const scoreLine = r.earlyFinish
    ? `${r.totalCorrect} / ${r.attemptedCount} answered (${r.percentage}%)`
    : `${r.totalCorrect} / ${r.totalQuestions} (${r.percentage}%)`;

  const lines = [
    'FL Class E Knowledge Exam Report',
    `Date: ${formatDateTime(r.completedAt)}`,
    `Result: ${resultLabel}`,
    `Score: ${scoreLine}`,
    `Time Used: ${formatDuration(r.elapsedMs)}`,
    '',
    'Breakdown:',
    `- Road Signs: ${r.signsCorrect}/${r.signsTotal}`,
    `- Traffic Laws: ${r.lawsCorrect}/${r.lawsTotal}`,
    `- Missed: ${missedItems.length} | Lucky Guesses: ${luckyGuessItems.length}`,
  ];

  if (missedItems.length > 0) {
    lines.push('', `Missed Questions (${missedItems.length}):`);
    const shown = missedItems.slice(0, maxMissed);
    shown.forEach((item, idx) => {
      const userChoice =
        item.userAnswer === null
          ? 'Unanswered'
          : `${OPTION_LETTERS[item.userAnswer]}) ${truncateText(item.q.options[item.userAnswer], 75)}`;
      const correctChoice = `${OPTION_LETTERS[item.q.correctIndex]}) ${truncateText(item.q.options[item.q.correctIndex], 75)}`;
      lines.push(`${idx + 1}. [${item.q.id}] ${truncateText(item.q.question, 100)}`);
      lines.push(`   Selected: ${userChoice}`);
      lines.push(`   Correct: ${correctChoice}`);
      if (item.q.sourceUrl) {
        lines.push(`   Ref: ${item.q.sourceUrl}`);
      }
    });
    if (missedItems.length > shown.length) {
      lines.push(
        `...and ${missedItems.length - shown.length} more missed (use Share/Copy Report for full list).`
      );
    }
  } else {
    lines.push('', 'Missed Questions: None');
  }

  if (luckyGuessItems.length > 0) {
    lines.push('', `Lucky Guesses (${luckyGuessItems.length}):`);
    const shownLucky = luckyGuessItems.slice(0, maxLucky);
    shownLucky.forEach((item, idx) => {
      const correctChoice = `${OPTION_LETTERS[item.q.correctIndex]}) ${truncateText(item.q.options[item.q.correctIndex], 75)}`;
      lines.push(`${idx + 1}. [${item.q.id}] ${truncateText(item.q.question, 95)}`);
      lines.push(`   Answer: ${correctChoice} (Correct, marked Guessed)`);
    });
    if (luckyGuessItems.length > shownLucky.length) {
      lines.push(
        `...and ${luckyGuessItems.length - shownLucky.length} more lucky guesses (use Share/Copy Report for full list).`
      );
    }
  }

  return lines.join('\n');
}

function buildMailtoHref() {
  const r = state.results;
  const denom = r.earlyFinish ? r.attemptedCount : r.totalQuestions;
  const statusWord = r.passed ? (r.earlyFinish ? 'PASS (Early)' : 'PASS') : 'FAIL';
  const subject = `FL Class E Exam Report — ${statusWord} (${r.totalCorrect}/${denom}, ${r.percentage}%)`;

  const limits = [
    { maxMissed: Infinity, maxLucky: Infinity },
    { maxMissed: 6, maxLucky: 4 },
    { maxMissed: 3, maxLucky: 2 },
    { maxMissed: 1, maxLucky: 0 },
    { maxMissed: 0, maxLucky: 0 },
  ];

  let body = '';
  for (const lim of limits) {
    body = buildExamReportText(lim);
    if (encodeURIComponent(body).length <= 1550) {
      break;
    }
  }

  return `mailto:${REPORT_EMAIL_TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(text);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand('copy');
  textarea.remove();
}

function triggerCopyFeedback() {
  state.copyFeedback = true;
  const btn = document.getElementById('btn-copy-report');
  if (btn) btn.textContent = '✓ Report Copied';
  if (copyFeedbackTimeout) clearTimeout(copyFeedbackTimeout);
  copyFeedbackTimeout = setTimeout(() => {
    state.copyFeedback = false;
    const b = document.getElementById('btn-copy-report');
    if (b) b.textContent = 'Copy Report';
  }, 2200);
}

function renderResults() {
  const r = state.results;
  const summary = getProgressSummary();
  const attemptedItems = getAttemptedItems(r);
  const missedCount = attemptedItems.filter((item) => !item.isCorrect).length;
  const flaggedCount = attemptedItems.filter((item) => item.isFlagged).length;
  const guessedCount = attemptedItems.filter((item) => item.isGuessed).length;
  const canWebShare = typeof navigator.share === 'function';
  const mailtoHref = buildMailtoHref();

  const reviewItems = attemptedItems.filter((item) => {
    if (state.reviewFilter === 'missed') return !item.isCorrect;
    if (state.reviewFilter === 'flagged') return item.isFlagged;
    if (state.reviewFilter === 'guessed') return item.isGuessed;
    return true;
  });

  app.innerHTML = `
    <header class="bg-[#0f2942] text-white border-b border-slate-800">
      <div class="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between gap-2">
        <div>
          <p class="text-[11px] font-semibold uppercase tracking-widest text-sky-300">
            ${state.reviewReturnTo === 'stats' ? `Saved Exam · ${escapeHtml(formatDateTime(r.completedAt))}` : 'Official Exam Result'}
          </p>
          <h1 class="text-lg font-bold tracking-tight">Post-Exam Review</h1>
        </div>
        <div class="flex items-center gap-2">
          <button
            id="btn-results-stats"
            type="button"
            class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
          >
            ${state.reviewReturnTo === 'stats' ? '← Statistics' : 'Statistics'}
          </button>
          <button
            id="btn-back-home"
            type="button"
            class="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold cursor-pointer"
          >
            Home
          </button>
        </div>
      </div>
    </header>

    <main class="flex-1 max-w-3xl w-full mx-auto px-4 py-6 flex flex-col gap-5">
      <section class="rounded-xl border-2 p-5 ${
        r.passed
          ? 'bg-emerald-50 border-emerald-500 text-emerald-950'
          : 'bg-rose-50 border-rose-500 text-rose-950'
      }">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div>
            <span class="inline-block px-2.5 py-0.5 rounded text-xs font-bold uppercase tracking-wider ${
              r.passed ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white'
            }">
              ${r.passed ? (r.earlyFinish ? 'PASSED · EARLY PASS' : 'PASSED') : 'DID NOT PASS'}
            </span>
            <h2 class="text-2xl font-extrabold mt-2 tabular-nums">
              ${
                r.earlyFinish
                  ? `${r.totalCorrect} / ${r.attemptedCount} answered (${r.percentage}%)`
                  : `${r.totalCorrect} / ${r.totalQuestions} (${r.percentage}%)`
              }
            </h2>
            <p class="text-xs mt-1 opacity-85">
              ${
                r.earlyFinish
                  ? `Official 40-correct pass threshold met · Time used: ${formatDuration(r.elapsedMs)}`
                  : `Passing threshold: ${EXAM_PASS_THRESHOLD}/${EXAM_TOTAL_QUESTIONS} (80%) · Time used: ${formatDuration(r.elapsedMs)}`
              }
            </p>
            <p class="text-xs mt-1 font-medium opacity-90">
              Lucky Guesses Queued for Brush-Up: <strong class="tabular-nums">${r.luckyGuessesCount}</strong> · Pool Covered: <strong class="tabular-nums">${summary.seenCount}/${summary.totalPool}</strong>
            </p>
          </div>

          <div class="grid grid-cols-2 gap-2.5 text-xs">
            <div class="bg-white/80 rounded-lg px-3 py-2 border border-black/10">
              <div class="text-slate-600">Road Rules</div>
              <div class="font-bold text-slate-900 text-sm tabular-nums">${r.lawsCorrect} / ${r.lawsTotal}</div>
            </div>
            <div class="bg-white/80 rounded-lg px-3 py-2 border border-black/10">
              <div class="text-slate-600">Road Signs</div>
              <div class="font-bold text-slate-900 text-sm tabular-nums">${r.signsCorrect} / ${r.signsTotal}</div>
            </div>
          </div>
        </div>
      </section>

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-4 flex flex-wrap items-center gap-2.5">
        ${
          canWebShare
            ? `
          <button
            id="btn-share-report"
            type="button"
            class="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white text-xs font-semibold cursor-pointer transition-colors"
          >
            Share Report
          </button>
        `
            : ''
        }
        <a
          id="btn-email-vinay"
          href="${escapeHtml(mailtoHref)}"
          class="flex-1 sm:flex-none text-center px-4 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-semibold cursor-pointer transition-colors"
        >
          Email to Vinay
        </a>
        <button
          id="btn-copy-report"
          type="button"
          class="flex-1 sm:flex-none px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold cursor-pointer transition-colors"
        >
          ${state.copyFeedback ? '✓ Report Copied' : 'Copy Report'}
        </button>
      </section>

      <section class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
        <h3 class="text-sm font-bold text-slate-900 mb-3">Category Breakdown</h3>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          ${r.categories
            .map((cat) => {
              const pct = Math.round((cat.correct / cat.total) * 100);
              return `
                <div class="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2 border border-slate-200/80 text-xs">
                  <span class="font-medium text-slate-700 truncate pr-2">${escapeHtml(cat.category)}</span>
                  <span class="font-bold tabular-nums shrink-0 ${pct >= 80 ? 'text-emerald-700' : 'text-rose-700'}">
                    ${cat.correct}/${cat.total} (${pct}%)
                  </span>
                </div>
              `;
            })
            .join('')}
        </div>
      </section>

      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="inline-flex rounded-xl bg-slate-200/80 p-1 text-xs font-semibold">
          <button
            type="button"
            data-filter="all"
            class="filter-btn px-3 py-1.5 rounded-lg cursor-pointer ${state.reviewFilter === 'all' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}"
          >
            All (${attemptedItems.length})
          </button>
          <button
            type="button"
            data-filter="missed"
            class="filter-btn px-3 py-1.5 rounded-lg cursor-pointer ${state.reviewFilter === 'missed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}"
          >
            Missed (${missedCount})
          </button>
          <button
            type="button"
            data-filter="flagged"
            class="filter-btn px-3 py-1.5 rounded-lg cursor-pointer ${state.reviewFilter === 'flagged' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}"
          >
            Flagged (${flaggedCount})
          </button>
          <button
            type="button"
            data-filter="guessed"
            class="filter-btn px-3 py-1.5 rounded-lg cursor-pointer ${state.reviewFilter === 'guessed' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}"
          >
            Guessed (${guessedCount})
          </button>
        </div>

        <button
          id="btn-new-exam"
          type="button"
          class="px-4 py-2 rounded-xl bg-[#0f2942] hover:bg-[#163a5c] text-white text-xs font-semibold cursor-pointer"
        >
          Start New 50-Question Exam
        </button>
      </div>

      <section class="flex flex-col gap-4">
        ${
          reviewItems.length === 0
            ? `<div class="bg-white rounded-xl border border-slate-200 p-6 text-center text-sm text-slate-500">No questions match this filter.</div>`
            : reviewItems
                .map(({ q, index, userAnswer, isCorrect, isFlagged, isGuessed }) => {
                  return `
                    <article class="bg-white rounded-xl border border-slate-200 shadow-xs p-5">
                      <div class="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div class="flex items-center gap-2 text-xs">
                          <span class="font-bold text-slate-900">Q${index + 1}</span>
                          <span class="text-slate-500">${escapeHtml(q.category)}</span>
                          ${isFlagged ? '<span class="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">Flagged</span>' : ''}
                          ${isGuessed ? '<span class="px-2 py-0.5 rounded bg-indigo-100 text-indigo-800 font-semibold">Guessed</span>' : ''}
                        </div>
                        <span class="px-2.5 py-0.5 rounded text-xs font-bold ${
                          isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                        }">
                          ${isCorrect ? 'Correct' : userAnswer === null ? 'Unanswered' : 'Incorrect'}
                        </span>
                      </div>

                      ${
                        q.signId
                          ? `
                        <div class="mb-3 flex justify-center bg-slate-50 rounded-lg border border-slate-200/80 p-3">
                          <img src="./signs/${encodeURIComponent(q.signId)}.svg" alt="Road sign" class="w-24 h-24 object-contain" />
                        </div>
                      `
                          : ''
                      }

                      <p class="text-sm sm:text-base font-semibold text-slate-900 leading-snug mb-3">
                        ${escapeHtml(q.question)}
                      </p>

                      <div class="flex flex-col gap-2 text-sm">
                        ${q.options
                          .map((opt, optIdx) => {
                            const isRightOpt = optIdx === q.correctIndex;
                            const isUserOpt = optIdx === userAnswer;

                            let optClass = 'bg-slate-50 border-slate-200 text-slate-700';
                            let badge = '';
                            if (isRightOpt) {
                              optClass = 'bg-emerald-50 border-emerald-400 text-emerald-950 font-medium';
                              badge = '<span class="ml-auto text-xs font-bold text-emerald-700 shrink-0">Correct</span>';
                            } else if (isUserOpt && !isRightOpt) {
                              optClass = 'bg-rose-50 border-rose-400 text-rose-950 font-medium';
                              badge = '<span class="ml-auto text-xs font-bold text-rose-700 shrink-0">Your Answer</span>';
                            }

                            return `
                              <div class="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border ${optClass}">
                                <span class="font-bold shrink-0">${OPTION_LETTERS[optIdx]}.</span>
                                <span>${escapeHtml(opt)}</span>
                                ${badge}
                              </div>
                            `;
                          })
                          .join('')}
                      </div>

                      <div class="mt-3.5 pt-3.5 border-t border-slate-200 text-xs sm:text-sm text-slate-700 leading-relaxed">
                        <p>${escapeHtml(q.explanation)}</p>
                        <a
                          href="${escapeHtml(q.sourceUrl)}"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="inline-block mt-2 text-xs font-semibold text-sky-700 hover:text-sky-900 underline"
                        >
                          Official FLHSMV / Florida Statutes Reference ↗
                        </a>
                      </div>
                    </article>
                  `;
                })
                .join('')
        }
      </section>
    </main>
  `;

  document.getElementById('btn-share-report')?.addEventListener('click', async () => {
    const reportText = buildExamReportText();
    const denom = r.earlyFinish ? r.attemptedCount : r.totalQuestions;
    try {
      await navigator.share({
        title: `FL Class E Exam Report (${r.totalCorrect}/${denom})`,
        text: reportText,
      });
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      try {
        await copyTextToClipboard(reportText);
        triggerCopyFeedback();
      } catch {
        // Ignore clipboard errors
      }
    }
  });

  document.getElementById('btn-copy-report')?.addEventListener('click', async () => {
    try {
      await copyTextToClipboard(buildExamReportText());
      triggerCopyFeedback();
    } catch {
      // Ignore clipboard errors
    }
  });

  document.querySelectorAll('.filter-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.reviewFilter = btn.getAttribute('data-filter');
      renderResults();
    });
  });

  document.getElementById('btn-new-exam')?.addEventListener('click', startNewExam);
  document.getElementById('btn-results-stats')?.addEventListener('click', goStats);
  document.getElementById('btn-back-home')?.addEventListener('click', goHome);
}

function render() {
  if (state.view === 'home') {
    renderHome();
  } else if (state.view === 'stats') {
    renderStats();
  } else if (state.view === 'exam') {
    renderExam();
  } else {
    renderResults();
  }
}

// Keyboard shortcuts during exam: 1-3 or A-C to pick option, ArrowLeft/ArrowRight to navigate, F to flag
window.addEventListener('keydown', (e) => {
  if (
    state.view !== 'exam' ||
    state.mapOpen ||
    state.confirmSubmitOpen ||
    state.earlyPassModalOpen
  ) {
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const key = e.key.toLowerCase();
  if (key === '1' || key === 'a') {
    state.answers[state.currentIndex] = 0;
    saveActiveSession();
    renderExam();
  } else if (key === '2' || key === 'b') {
    state.answers[state.currentIndex] = 1;
    saveActiveSession();
    renderExam();
  } else if (key === '3' || key === 'c') {
    state.answers[state.currentIndex] = 2;
    saveActiveSession();
    renderExam();
  } else if (key === 'arrowleft') {
    navigatePrev();
  } else if (key === 'arrowright') {
    const isFinalUnlocked = findNextUnlockedIndex(state.currentIndex) === -1;
    if (!isFinalUnlocked || state.answers[state.currentIndex] !== null) {
      advanceNext();
    }
  } else if (key === 'f') {
    state.flagged[state.currentIndex] = !state.flagged[state.currentIndex];
    saveActiveSession();
    renderExam();
  }
});

// Register offline Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // Service worker registration is non-fatal in unsupported contexts
    });
  });
}

render();
