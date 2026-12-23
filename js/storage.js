/**
 * Safe localStorage persistence for Mistake Book, Stats, and Preferences.
 */

const KEYS = {
  mistakes: 'poker9_mistakes_v1',
  stats: 'poker9_stats_v1',
  prefs: 'poker9_prefs_v1',
};

const DEFAULT_STATS = {
  totalAttempts: 0,
  optimalCount: 0,
  totalScore: 0,
  totalMaxScore: 0,
  totalTimeMs: 0,
  bestStreak: 0,
  currentStreak: 0,
};

const DEFAULT_PREFS = {
  cardStyle: 'poker',     // 'poker' | 'number'
  timeLimit: 0,           // 0 (untimed) | 15 | 30
  inputMode: 'left',      // 'left' (a×b+c−d) | 'free'
};

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private-mode failures
  }
}

export function loadPrefs() {
  return { ...DEFAULT_PREFS, ...readJSON(KEYS.prefs, {}) };
}

export function savePrefs(partial) {
  const next = { ...loadPrefs(), ...partial };
  writeJSON(KEYS.prefs, next);
  return next;
}

export function loadStats() {
  return { ...DEFAULT_STATS, ...readJSON(KEYS.stats, {}) };
}

export function recordAttempt({ isOptimal, timeMs, score, maxScore }) {
  const st = loadStats();
  st.totalAttempts += 1;
  if (isOptimal) {
    st.optimalCount += 1;
    st.currentStreak += 1;
    if (st.currentStreak > st.bestStreak) st.bestStreak = st.currentStreak;
  } else {
    st.currentStreak = 0;
  }
  st.totalScore += Number(score) || 0;
  st.totalMaxScore += Number(maxScore) || 0;
  st.totalTimeMs += Math.max(0, Number(timeMs) || 0);
  writeJSON(KEYS.stats, st);
  return st;
}

export function resetStats() {
  writeJSON(KEYS.stats, { ...DEFAULT_STATS });
  return { ...DEFAULT_STATS };
}

export function loadMistakes() {
  const list = readJSON(KEYS.mistakes, []);
  return Array.isArray(list) ? list : [];
}

/**
 * Record or update a mistake entry keyed by canonical sorted values (e.g. "2,3,4,10").
 */
export function recordMistake({
  key,
  values,
  cards,
  userExpr,
  userScore,
  userVal,
  reason,
  optimalExpr,
  optimalVal,
  optimalScore,
  optimalChain,
  categoryName,
  badge,
  ruleTitle,
  ruleSummary,
}) {
  const list = loadMistakes();
  const now = Date.now();
  const existingIdx = list.findIndex((item) => item.key === key);

  const entry = {
    key,
    values: [...values].sort((a, b) => a - b),
    cards: cards ? cards.map((c) => ({ rank: c.rank, suit: c.suit, color: c.color, value: c.value })) : null,
    userExpr: userExpr || '未提交',
    userScore: Number(userScore) || 0,
    userVal: userVal ?? null,
    reason: reason || 'suboptimal', // 'suboptimal' | 'zero_trap' | 'neg_trap' | 'timeout' | 'giveup'
    optimalExpr,
    optimalVal,
    optimalScore,
    optimalChain,
    categoryName,
    badge,
    ruleTitle,
    ruleSummary,
    wrongCount: 1,
    mastered: false,
    updatedAt: now,
  };

  if (existingIdx >= 0) {
    entry.wrongCount = (list[existingIdx].wrongCount || 1) + 1;
    list.splice(existingIdx, 1);
  }
  list.unshift(entry);
  writeJSON(KEYS.mistakes, list);
  return list;
}

export function markMistakeMastered(key) {
  const list = loadMistakes();
  const item = list.find((m) => m.key === key);
  if (item) {
    item.mastered = true;
    item.updatedAt = Date.now();
    writeJSON(KEYS.mistakes, list);
  }
  return list;
}

export function deleteMistake(key) {
  const list = loadMistakes().filter((m) => m.key !== key);
  writeJSON(KEYS.mistakes, list);
  return list;
}

export function clearMistakes() {
  writeJSON(KEYS.mistakes, []);
  return [];
}
