import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'src', 'data');
const SIGNS_DIR = path.join(ROOT, 'public', 'signs');

const EXPECTED_FILES = [
  'signs_controls.json',
  'road_rules_row.json',
  'speed_parking.json',
  'emergencies_weather.json',
  'licensing_dui_ins_equip.json',
];

function normalizeStem(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = new Uint16Array(n + 1);
  let curr = new Uint16Array(n + 1);
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}

const errors = [];
const allQuestions = [];
const seenIds = new Map();
const referencedSigns = new Set();

for (const fileName of EXPECTED_FILES) {
  const filePath = path.join(DATA_DIR, fileName);
  if (!fs.existsSync(filePath)) {
    errors.push(`Missing required data pack: src/data/${fileName}`);
    continue;
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    errors.push(`Invalid JSON in src/data/${fileName}: ${err.message}`);
    continue;
  }

  if (!Array.isArray(parsed)) {
    errors.push(`Expected top-level array in src/data/${fileName}`);
    continue;
  }

  parsed.forEach((q, idx) => {
    const loc = `${fileName}[${idx}] (${q?.id ?? 'no-id'})`;

    if (!q || typeof q !== 'object') {
      errors.push(`${loc}: Question entry must be an object`);
      return;
    }

    if (typeof q.id !== 'string' || !q.id.trim()) {
      errors.push(`${loc}: Missing or invalid 'id'`);
    } else if (seenIds.has(q.id)) {
      errors.push(`${loc}: Duplicate question id '${q.id}' (already seen in ${seenIds.get(q.id)})`);
    } else {
      seenIds.set(q.id, fileName);
    }

    if (q.group !== 'signs' && q.group !== 'laws') {
      errors.push(`${loc}: 'group' must be strictly "signs" or "laws" (got ${JSON.stringify(q.group)})`);
    }

    if (typeof q.category !== 'string' || !q.category.trim()) {
      errors.push(`${loc}: Missing or invalid 'category'`);
    }

    if (q.signId !== null && typeof q.signId !== 'string') {
      errors.push(`${loc}: 'signId' must be a string or null`);
    } else if (typeof q.signId === 'string') {
      if (!q.signId.trim()) {
        errors.push(`${loc}: 'signId' cannot be an empty string (use null)`);
      } else {
        referencedSigns.add(q.signId);
        const svgPath = path.join(SIGNS_DIR, `${q.signId}.svg`);
        if (!fs.existsSync(svgPath)) {
          errors.push(`${loc}: Missing SVG asset public/signs/${q.signId}.svg`);
        }
      }
    }

    if (typeof q.question !== 'string' || q.question.trim().length < 10) {
      errors.push(`${loc}: Missing or too-short 'question' stem`);
    }

    if (!Array.isArray(q.options) || q.options.length !== 3) {
      errors.push(`${loc}: 'options' must be an array of EXACTLY 3 strings (A, B, C)`);
    } else {
      const optSet = new Set();
      q.options.forEach((opt, optIdx) => {
        if (typeof opt !== 'string' || !opt.trim()) {
          errors.push(`${loc}: options[${optIdx}] must be a non-empty string`);
        } else {
          const norm = opt.trim().toLowerCase();
          if (optSet.has(norm)) {
            errors.push(`${loc}: Duplicate option text at options[${optIdx}]`);
          }
          optSet.add(norm);
        }
      });
    }

    if (!Number.isInteger(q.correctIndex) || q.correctIndex < 0 || q.correctIndex > 2) {
      errors.push(`${loc}: 'correctIndex' must be an integer 0, 1, or 2 (got ${JSON.stringify(q.correctIndex)})`);
    }

    if (typeof q.explanation !== 'string' || q.explanation.trim().length < 10) {
      errors.push(`${loc}: Missing or too-short 'explanation'`);
    }

    if (typeof q.sourceUrl !== 'string' || !/^https?:\/\/.+/.test(q.sourceUrl)) {
      errors.push(`${loc}: Missing or invalid 'sourceUrl'`);
    }

    allQuestions.push({ fileName, q, normStem: normalizeStem(q.question) });
  });
}

const CONTRAST_PAIRS = [
  ['top', 'bottom'],
  ['uphill', 'downhill'],
  ['with', 'without'],
  ['left', 'right'],
  ['first', 'second'],
  ['begins', 'ends'],
  ['day', 'night'],
  ['red', 'yellow'],
  ['solid', 'broken'],
];

function hasIntentionalContrast(a, b) {
  if (a.q.signId && b.q.signId && a.q.signId !== b.q.signId) return true;
  const tokensA = new Set(a.normStem.split(' '));
  const tokensB = new Set(b.normStem.split(' '));
  for (const [w1, w2] of CONTRAST_PAIRS) {
    if ((tokensA.has(w1) && !tokensB.has(w1) && tokensB.has(w2)) ||
        (tokensA.has(w2) && !tokensB.has(w2) && tokensB.has(w1))) {
      return true;
    }
  }
  return false;
}

// Levenshtein duplicate/near-duplicate stem detection
for (let i = 0; i < allQuestions.length; i++) {
  for (let j = i + 1; j < allQuestions.length; j++) {
    const a = allQuestions[i];
    const b = allQuestions[j];
    const maxLen = Math.max(a.normStem.length, b.normStem.length);
    if (maxLen === 0) continue;
    // Fast length-difference bound before computing Levenshtein
    if (Math.abs(a.normStem.length - b.normStem.length) / maxLen > 0.12) continue;
    const dist = levenshtein(a.normStem, b.normStem);
    const similarity = 1 - dist / maxLen;
    if (dist === 0) {
      errors.push(
        `Exact duplicate stem: ${a.q.id} (${a.fileName}) vs ${b.q.id} (${b.fileName})`
      );
    } else if (similarity >= 0.88 && !hasIntentionalContrast(a, b)) {
      errors.push(
        `Near-duplicate stems (${(similarity * 100).toFixed(1)}% similar): ${a.q.id} (${a.fileName}) vs ${b.q.id} (${b.fileName})`
      );
    }
  }
}

const signsCount = allQuestions.filter((x) => x.q.group === 'signs').length;
const lawsCount = allQuestions.filter((x) => x.q.group === 'laws').length;

if (signsCount < 12) {
  errors.push(`Insufficient 'signs' pool: need at least 12, found ${signsCount}`);
}
if (lawsCount < 38) {
  errors.push(`Insufficient 'laws' pool: need at least 38, found ${lawsCount}`);
}

const dist = [0, 0, 0];
for (const item of allQuestions) {
  if (Number.isInteger(item.q.correctIndex) && item.q.correctIndex >= 0 && item.q.correctIndex <= 2) {
    dist[item.q.correctIndex]++;
  }
}
const pct = dist.map((n) => (allQuestions.length > 0 ? (n / allQuestions.length) * 100 : 0));
const warnings = [];
['A', 'B', 'C'].forEach((letter, idx) => {
  if (pct[idx] < 30 || pct[idx] > 37) {
    warnings.push(
      `Answer distribution skew: option ${letter} is ${pct[idx].toFixed(1)}% (${dist[idx]}/${allQuestions.length}), outside recommended 30%–37% range`
    );
  }
});

console.log('=== FL Class E Question Pool Validation ===');
console.log(`Packs checked: ${EXPECTED_FILES.length}`);
console.log(`Signs: ${signsCount}`);
console.log(`Laws:  ${lawsCount}`);
console.log(`Total: ${allQuestions.length}`);
console.log(`SVGs verified: ${referencedSigns.size}`);
console.log(
  `Answer balance (A/B/C): A=${dist[0]} (${pct[0].toFixed(1)}%), B=${dist[1]} (${pct[1].toFixed(1)}%), C=${dist[2]} (${pct[2].toFixed(1)}%)`
);

if (warnings.length > 0) {
  console.warn(`\nWARNINGS (${warnings.length}):`);
  for (const w of warnings) {
    console.warn(`  ! ${w}`);
  }
}

if (errors.length > 0) {
  console.error(`\nFAILED with ${errors.length} error(s):`);
  for (const err of errors) {
    console.error(`  - ${err}`);
  }
  process.exit(1);
}

console.log('\nPASS: 0 errors, 0 duplicate stems, 0 dangling SVG signIds, all questions strictly 3 options (A-C).');
