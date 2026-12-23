import {
  dealHand,
  dealSpecificValues,
  solveHand,
  classifyHand,
  evaluateExpression,
  makeHandKey,
  normalizeOp,
} from './solver.js';
import {
  loadPrefs,
  savePrefs,
  loadStats,
  recordAttempt,
  loadMistakes,
  recordMistake,
  markMistakeMastered,
  deleteMistake,
  clearMistakes,
} from './storage.js';

const MODE_LABELS = {
  standard: '标准实战',
  blitz15: '15秒抢答',
  blitz30: '30秒竞速',
  double10: '双10 / (10,A)',
  single10: '单10 抽10',
  no10: '无10 小牌',
  dead9: '无9死牌止损',
  traps: '陷阱 & 尾乘',
  mistakes: '错题重练',
};

const state = {
  view: 'home',
  prefs: loadPrefs(),
  stats: loadStats(),
  mistakes: loadMistakes(),
  mistakeFilter: 'unmastered',

  // Active session
  sessionMode: 'standard',
  drillFilter: 'all',
  timeLimitSec: 0,
  roundIndex: 0,
  retryQueue: [],
  singleRetryKey: null,

  // Active hand
  cards: [],
  solved: null,
  mnemonic: null,
  exprMode: 'left',       // 'left' | 'tail' | 'free'
  fixedSlots: [null, null, null, null], // stores card indices 0..3
  freeSlots: [null, null, null, null, null, null, null], // { type:'card', cardIdx } or { type:'op', op }
  submitted: false,

  // Timer
  timerRaf: null,
  startTs: 0,
  elapsedMs: 0,

  // Confirm-clear inline state
  clearConfirmTimer: null,
};

// -------------------- DOM HELPERS --------------------
const $ = (id) => document.getElementById(id);

function showView(name) {
  state.view = name;
  for (const v of ['home', 'practice', 'mistakes', 'guide']) {
    $(`view-${v}`).classList.toggle('active', v === name);
  }
  if (name === 'home') {
    stopTimer();
    renderHome();
  } else if (name === 'mistakes') {
    stopTimer();
    renderMistakes();
  } else if (name === 'guide') {
    stopTimer();
  }
  window.scrollTo(0, 0);
}

// -------------------- HOME --------------------
function renderHome() {
  state.stats = loadStats();
  state.mistakes = loadMistakes();
  state.prefs = loadPrefs();

  const { totalAttempts, optimalCount, totalTimeMs } = state.stats;
  $('stat-total').textContent = `${totalAttempts}`;
  $('stat-opt-rate').textContent = totalAttempts > 0 ? `${Math.round((optimalCount / totalAttempts) * 100)}%` : '--';
  $('stat-avg-time').textContent = totalAttempts > 0 ? `${(totalTimeMs / totalAttempts / 1000).toFixed(1)}s` : '--';

  const unmastered = state.mistakes.filter((m) => !m.mastered).length;
  const badge = $('home-mistake-badge');
  badge.textContent = `${unmastered}`;
  badge.classList.toggle('zero', unmastered === 0);

  document.querySelectorAll('.seg-btn').forEach((btn) => {
    const pref = btn.dataset.pref;
    const raw = btn.dataset.val;
    const cur = String(state.prefs[pref]);
    btn.classList.toggle('active', cur === raw);
  });
}

// -------------------- TIMER --------------------
function stopTimer() {
  if (state.timerRaf) {
    cancelAnimationFrame(state.timerRaf);
    state.timerRaf = null;
  }
}

function updateTimerUI(ms) {
  const el = $('timer-display');
  const limit = state.timeLimitSec;
  if (limit > 0) {
    const remainSec = Math.max(0, limit - ms / 1000);
    el.textContent = `${remainSec.toFixed(1)}s`;
    const pct = Math.max(0, Math.min(100, (remainSec / limit) * 100));
    const fill = $('countdown-fill');
    fill.style.width = `${pct}%`;
    fill.classList.toggle('warn', remainSec <= limit * 0.45 && remainSec > 4);
    fill.classList.toggle('danger', remainSec <= 4);
    el.classList.toggle('pace-mid', remainSec <= limit * 0.45 && remainSec > 4);
    el.classList.toggle('pace-slow', remainSec <= 4);
  } else {
    const sec = ms / 1000;
    el.textContent = `${sec.toFixed(1)}s`;
    el.classList.toggle('pace-mid', sec >= 3 && sec < 5);
    el.classList.toggle('pace-slow', sec >= 5);
  }
}

function startTimer() {
  stopTimer();
  state.startTs = performance.now();
  state.elapsedMs = 0;

  const track = $('countdown-track');
  track.hidden = !(state.timeLimitSec > 0);
  updateTimerUI(0);

  function tick() {
    if (state.submitted || state.view !== 'practice') return;
    state.elapsedMs = performance.now() - state.startTs;
    updateTimerUI(state.elapsedMs);

    if (state.timeLimitSec > 0 && state.elapsedMs >= state.timeLimitSec * 1000) {
      handleFinish('timeout');
      return;
    }
    state.timerRaf = requestAnimationFrame(tick);
  }
  state.timerRaf = requestAnimationFrame(tick);
}

// -------------------- SESSION & DEALING --------------------
function startSession({ mode, drillFilter = 'all', timeLimitSec = null, retryList = null, singleRetryKey = null }) {
  state.sessionMode = mode;
  state.drillFilter = drillFilter;
  state.timeLimitSec = timeLimitSec !== null ? timeLimitSec : Number(state.prefs.timeLimit) || 0;
  state.roundIndex = 0;
  state.singleRetryKey = singleRetryKey;
  state.retryQueue = retryList ? [...retryList] : [];
  state.exprMode = state.prefs.inputMode === 'free' ? 'free' : 'left';

  showView('practice');
  nextRound();
}

function nextRound() {
  let cards;
  if (state.sessionMode === 'mistakes') {
    if (state.singleRetryKey) {
      const target = loadMistakes().find((m) => m.key === state.singleRetryKey);
      if (target) {
        cards = dealSpecificValues(target.values);
        state.singleRetryKey = null; // next click will pull from remaining queue or go back
      } else {
        showView('mistakes');
        return;
      }
    } else if (state.retryQueue.length > 0) {
      const nextItem = state.retryQueue.shift();
      cards = dealSpecificValues(nextItem.values);
    } else {
      // Refill unmastered list if any remain; otherwise return to Mistake Book
      const remain = loadMistakes().filter((m) => !m.mastered);
      if (remain.length === 0) {
        showView('mistakes');
        return;
      }
      state.retryQueue = [...remain];
      cards = dealSpecificValues(state.retryQueue.shift().values);
    }
  } else {
    cards = dealHand(state.drillFilter);
  }

  state.roundIndex += 1;
  state.cards = cards;
  const vals = cards.map((c) => c.value);
  state.solved = solveHand(vals);
  state.mnemonic = classifyHand(vals, state.solved);
  state.submitted = false;
  // Reset back to preferred default mode for fresh hand
  state.exprMode = state.prefs.inputMode === 'free' ? 'free' : 'left';
  clearSlots();

  $('practice-mode-label').textContent = MODE_LABELS[state.sessionMode] || '实战练习';
  $('practice-round-label').textContent =
    state.sessionMode === 'mistakes'
      ? `重练 · 剩 ${state.retryQueue.length + 1} 题`
      : `第 ${state.roundIndex} 题`;

  $('feedback-panel').hidden = true;
  $('action-bar').hidden = false;
  renderPractice();
  startTimer();
}

function clearSlots() {
  state.fixedSlots = [null, null, null, null];
  state.freeSlots = [null, null, null, null, null, null, null];
}

function getUsedCardIndices() {
  const used = new Set();
  if (state.exprMode === 'free') {
    for (const tok of state.freeSlots) {
      if (tok && tok.type === 'card') used.add(tok.cardIdx);
    }
  } else {
    for (const idx of state.fixedSlots) {
      if (idx !== null) used.add(idx);
    }
  }
  return used;
}

function getUsedOps() {
  const used = new Set();
  if (state.exprMode === 'free') {
    for (const tok of state.freeSlots) {
      if (tok && tok.type === 'op') used.add(tok.op);
    }
  }
  return used;
}

function isExpressionComplete() {
  if (state.exprMode === 'free') {
    return state.freeSlots.every((t) => t !== null);
  }
  return state.fixedSlots.every((idx) => idx !== null);
}

function buildTokens() {
  if (state.exprMode === 'left') {
    const [i0, i1, i2, i3] = state.fixedSlots;
    return [state.cards[i0].value, '×', state.cards[i1].value, '+', state.cards[i2].value, '-', state.cards[i3].value];
  }
  if (state.exprMode === 'tail') {
    const [i0, i1, i2, i3] = state.fixedSlots;
    return [state.cards[i0].value, '+', state.cards[i1].value, '-', state.cards[i2].value, '×', state.cards[i3].value];
  }
  return state.freeSlots.map((tok) => (tok.type === 'card' ? state.cards[tok.cardIdx].value : tok.op));
}

// -------------------- RENDER PRACTICE --------------------
function renderPractice() {
  // Expression mode tabs
  document.querySelectorAll('.expr-mode-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.exprMode === state.exprMode);
    tab.disabled = state.submitted;
  });

  // Slot row
  const slotRow = $('slot-row');
  slotRow.innerHTML = '';

  if (state.exprMode === 'left' || state.exprMode === 'tail') {
    const ops = state.exprMode === 'left' ? ['×', '+', '−'] : ['+', '−', '×'];
    const firstEmpty = state.fixedSlots.indexOf(null);

    for (let s = 0; s < 4; s++) {
      const cardIdx = state.fixedSlots[s];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'slot slot-num';
      if (cardIdx !== null) {
        btn.classList.add('filled');
        btn.textContent = String(state.cards[cardIdx].value);
        btn.setAttribute('aria-label', `槽位${s + 1}，数值${state.cards[cardIdx].value}，点击移回`);
      } else {
        if (s === firstEmpty && !state.submitted) btn.classList.add('next');
        btn.textContent = '?';
        btn.setAttribute('aria-label', `空槽位${s + 1}`);
      }
      btn.disabled = state.submitted || cardIdx === null;
      btn.addEventListener('click', () => {
        if (state.submitted || state.fixedSlots[s] === null) return;
        state.fixedSlots[s] = null;
        renderPractice();
      });
      slotRow.appendChild(btn);

      if (s < 3) {
        const opEl = document.createElement('span');
        opEl.className = 'slot-op-fixed';
        opEl.textContent = ops[s];
        slotRow.appendChild(opEl);
      }
    }
    $('op-palette').hidden = true;
    $('expr-hint').textContent =
      state.exprMode === 'left'
        ? '依次点击 4 张牌填入（乘法在左，100% 防计算器误判）'
        : '尾乘模式 c+d−a×b（仅用于 9 个救命特例，口播“先算乘法”）';
  } else {
    const firstEmpty = state.freeSlots.indexOf(null);
    for (let i = 0; i < 7; i++) {
      const isNumPos = i % 2 === 0;
      const tok = state.freeSlots[i];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = isNumPos ? 'slot slot-num free-token' : 'slot slot-op-free';
      if (tok !== null) {
        btn.classList.add('filled');
        btn.textContent = tok.type === 'card' ? String(state.cards[tok.cardIdx].value) : tok.op === '-' ? '−' : tok.op;
      } else {
        if (i === firstEmpty && !state.submitted) btn.classList.add('next');
        btn.textContent = isNumPos ? '?' : '○';
      }
      btn.disabled = state.submitted || tok === null;
      btn.addEventListener('click', () => {
        if (state.submitted || state.freeSlots[i] === null) return;
        state.freeSlots[i] = null;
        renderPractice();
      });
      slotRow.appendChild(btn);
    }

    $('op-palette').hidden = false;
    const usedOps = getUsedOps();
    const expectOp = firstEmpty >= 0 && firstEmpty % 2 === 1;
    document.querySelectorAll('.op-btn').forEach((btn) => {
      const op = normalizeOp(btn.dataset.op);
      btn.disabled = state.submitted || usedOps.has(op) || !expectOp;
    });
    $('expr-hint').textContent = expectOp
      ? '请点击下方一个运算符（× / + / − 各用一次）'
      : firstEmpty >= 0
        ? '请点击下方一张扑克牌'
        : '算式已填满，点击「确认交卷」';
  }

  // Cards grid
  const cardsGrid = $('cards-grid');
  cardsGrid.innerHTML = '';
  const usedCards = getUsedCardIndices();
  const isFreeExpectCard = state.exprMode === 'free' ? state.freeSlots.indexOf(null) % 2 === 0 : true;
  const numberOnly = state.prefs.cardStyle === 'number';

  state.cards.forEach((card, idx) => {
    const isUsed = usedCards.has(idx);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `play-card ${numberOnly ? 'num-only' : card.color}`;
    if (isUsed) btn.classList.add('used');

    if (numberOnly) {
      btn.innerHTML = `<span class="card-center-rank">${card.value}</span>`;
    } else {
      const showValBadge = ['A', 'J', 'Q', 'K'].includes(card.rank);
      btn.innerHTML = `
        <span class="card-corner">
          <span class="card-corner-rank">${card.rank}</span>
          <span class="card-corner-suit">${card.suit}</span>
        </span>
        <span class="card-center-suit" aria-hidden="true">${card.suit}</span>
        ${showValBadge ? `<span class="card-value-tag">=${card.value}</span>` : ''}
      `;
    }

    btn.setAttribute('aria-label', `${card.suit}${card.rank}，数值${card.value}`);
    btn.disabled = state.submitted || isUsed || !isFreeExpectCard;
    btn.addEventListener('click', () => handleTapCard(idx));
    cardsGrid.appendChild(btn);
  });

  // Action buttons
  $('btn-submit').disabled = state.submitted || !isExpressionComplete();
  $('btn-clear').disabled = state.submitted || (usedCards.size === 0 && getUsedOps().size === 0);
  $('btn-giveup').disabled = state.submitted;
}

function handleTapCard(cardIdx) {
  if (state.submitted) return;
  if (state.exprMode === 'free') {
    const slotIdx = state.freeSlots.indexOf(null);
    if (slotIdx < 0 || slotIdx % 2 !== 0) return;
    state.freeSlots[slotIdx] = { type: 'card', cardIdx };
  } else {
    const slotIdx = state.fixedSlots.indexOf(null);
    if (slotIdx < 0) return;
    state.fixedSlots[slotIdx] = cardIdx;
  }
  renderPractice();
}

function handleTapOp(rawOp) {
  if (state.submitted || state.exprMode !== 'free') return;
  const op = normalizeOp(rawOp);
  if (getUsedOps().has(op)) return;
  const slotIdx = state.freeSlots.indexOf(null);
  if (slotIdx < 0 || slotIdx % 2 !== 1) return;
  state.freeSlots[slotIdx] = { type: 'op', op };
  renderPractice();
}

function handleUndoLast() {
  if (state.submitted) return;
  if (state.exprMode === 'free') {
    for (let i = 6; i >= 0; i--) {
      if (state.freeSlots[i] !== null) {
        state.freeSlots[i] = null;
        renderPractice();
        return;
      }
    }
  } else {
    for (let i = 3; i >= 0; i--) {
      if (state.fixedSlots[i] !== null) {
        state.fixedSlots[i] = null;
        renderPractice();
        return;
      }
    }
  }
}

// -------------------- SUBMIT & FEEDBACK --------------------
function handleFinish(trigger = 'submit') {
  if (state.submitted) return;
  state.submitted = true;
  stopTimer();

  const timeMs = trigger === 'timeout' ? state.timeLimitSec * 1000 : state.elapsedMs;
  const timeSec = (timeMs / 1000).toFixed(1);
  const solved = state.solved;
  const mn = state.mnemonic;

  let userEval = null;
  let userScore = 0;
  let userVal = null;
  let userExpr = '未提交';
  let reason = trigger;

  if (trigger === 'submit') {
    const tokens = buildTokens();
    userEval = evaluateExpression(tokens);
    userScore = userEval.pemdasScore;
    userVal = userEval.pemdasVal;
    userExpr = userEval.exprStr;
    if (userEval.isZero) reason = 'zero_trap';
    else if (userEval.isNegative) reason = 'neg_trap';
    else if (userScore < solved.maxScore) reason = 'suboptimal';
    else reason = 'optimal';
  }

  const isOptimal = trigger === 'submit' && userScore === solved.maxScore && !userEval.isZero && !userEval.isNegative;

  recordAttempt({
    isOptimal,
    timeMs,
    score: userScore,
    maxScore: solved.maxScore,
  });

  // Mistake book update
  const handKey = makeHandKey(state.cards.map((c) => c.value));
  let savedToMistakes = false;
  let masteredNow = false;

  if (isOptimal) {
    const existing = loadMistakes().find((m) => m.key === handKey);
    if (existing && !existing.mastered) {
      markMistakeMastered(handKey);
      masteredNow = true;
    }
  } else {
    recordMistake({
      key: handKey,
      values: state.cards.map((c) => c.value),
      cards: state.cards,
      userExpr: trigger === 'timeout' ? '超时未提交' : trigger === 'giveup' ? '直接看答案' : userExpr,
      userScore,
      userVal,
      reason,
      optimalExpr: solved.bestExpr,
      optimalVal: solved.bestVal,
      optimalScore: solved.maxScore,
      optimalChain: solved.chain,
      categoryName: mn.categoryName,
      badge: mn.badge,
      ruleTitle: mn.ruleTitle,
      ruleSummary: mn.ruleSummary,
    });
    savedToMistakes = true;
  }

  renderPractice();
  $('action-bar').hidden = true;
  $('feedback-panel').hidden = false;

  const banner = $('feedback-banner');
  banner.classList.toggle('optimal', isOptimal);
  banner.classList.toggle('miss', !isOptimal);

  if (isOptimal) {
    $('feedback-title').textContent = masteredNow
      ? `✓ 理论最优解 · ${solved.maxScore}分（错题已掌握）`
      : `✓ 理论最优解 · ${solved.maxScore}分`;
    $('feedback-time').textContent = `${timeSec}s`;
    let line = `${userExpr} = ${userVal}`;
    if (userVal >= 10) line += ` → ${userEval.chain}`;
    if (userEval.ltrMismatch) {
      line += `（提醒：非左乘式可能被普通计算器误判为 ${userEval.ltrScore} 分）`;
    }
    $('feedback-user-line').textContent = line;
    $('solution-label').textContent = '命中口诀';
  } else {
    let title = `未达最优 · 最高 ${solved.maxScore} 分`;
    if (reason === 'zero_trap') title = `踩中归零陷阱 · 0 分（最优 ${solved.maxScore} 分）`;
    else if (reason === 'neg_trap') title = `踩中负数陷阱 · 0 分（最优 ${solved.maxScore} 分）`;
    else if (reason === 'timeout') title = `时间到 · 理论最高 ${solved.maxScore} 分`;
    else if (reason === 'giveup') title = `理论最高 ${solved.maxScore} 分`;
    else title = `你得 ${userScore} 分 · 理论最高 ${solved.maxScore} 分`;

    $('feedback-title').textContent = title;
    $('feedback-time').textContent = `${timeSec}s`;

    if (trigger === 'submit') {
      const chainSuffix = userVal > 0 && userVal >= 10 ? ` → ${userEval.chain}` : '';
      $('feedback-user-line').textContent = `你的式子：${userExpr} = ${userVal}${chainSuffix}`;
    } else if (trigger === 'timeout') {
      $('feedback-user-line').textContent = `已超过 ${state.timeLimitSec}s 限制，看看这手牌怎么秒算：`;
    } else {
      $('feedback-user-line').textContent = `直接看参考最优解与对应口诀：`;
    }
    $('solution-label').textContent = '理论最优解 & 口诀';
  }

  $('solution-badge').textContent = mn.badge;
  $('solution-expr').textContent = `${solved.bestExpr} = ${solved.bestVal}`;
  $('solution-chain').textContent =
    solved.bestVal >= 10 ? `各位相加：${solved.chain}` : `个位直出：${solved.maxScore} 分`;
  $('rule-title').textContent = mn.ruleTitle;
  $('rule-summary').textContent = mn.ruleSummary;
  $('rule-tip').textContent =
    solved.formBOnly && !isOptimal
      ? '提示：本题必须用「尾乘 c+d−a×b」才能拿最高分，写完记得口播“先算乘法”！'
      : mn.speedTip || '';

  const savedNote = $('mistake-saved-note');
  savedNote.hidden = !savedToMistakes;
  if (savedToMistakes) savedNote.textContent = '已自动收入错题本，可随时重练';

  const nextBtn = $('btn-next');
  if (state.sessionMode === 'mistakes' && state.retryQueue.length === 0 && !state.singleRetryKey) {
    const remain = loadMistakes().filter((m) => !m.mastered).length;
    nextBtn.textContent = remain === 0 ? '全部掌握！返回错题本' : '下一题 →';
  } else {
    nextBtn.textContent = '下一题 →';
  }
}

// -------------------- MISTAKE BOOK VIEW --------------------
function renderMistakes() {
  state.mistakes = loadMistakes();
  const unmastered = state.mistakes.filter((m) => !m.mastered);
  const mastered = state.mistakes.filter((m) => m.mastered);

  $('filter-unmastered').textContent = `未掌握 (${unmastered.length})`;
  $('filter-all').textContent = `全部 (${state.mistakes.length})`;
  $('filter-mastered').textContent = `已掌握 (${mastered.length})`;

  document.querySelectorAll('.filter-tab').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.filter === state.mistakeFilter);
  });

  $('btn-retry-mistakes').disabled = unmastered.length === 0;
  $('btn-retry-mistakes').textContent =
    unmastered.length > 0 ? `开始错题重练 (${unmastered.length} 题)` : '暂无未掌握错题';

  const listEl = $('mistakes-list');
  listEl.innerHTML = '';

  let items = state.mistakes;
  if (state.mistakeFilter === 'unmastered') items = unmastered;
  if (state.mistakeFilter === 'mastered') items = mastered;

  if (items.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <h3>${state.mistakeFilter === 'unmastered' ? '没有待消灭的错题' : '这里还是空的'}</h3>
        <p>${state.mistakeFilter === 'unmastered' ? '去标准实战或专项突破刷几局，没算出理论最优的牌会自动收进来。' : '当前筛选下没有记录。'}</p>
      </div>
    `;
    return;
  }

  for (const item of items) {
    const card = document.createElement('article');
    card.className = `mistake-card ${item.mastered ? 'mastered' : ''}`;

    const miniCardsHtml = item.cards
      ? item.cards
          .map(
            (c) => `<span class="mini-card ${c.color === 'red' ? 'red' : ''}">${c.suit}${c.rank}</span>`
          )
          .join('')
      : item.values.map((v) => `<span class="mini-card">${v}</span>`).join('');

    const statusBadge = item.mastered
      ? `<span class="mistake-meta mastered">已掌握</span>`
      : `<span class="mistake-meta">错 ${item.wrongCount || 1} 次</span>`;

    card.innerHTML = `
      <div class="mistake-top">
        <div class="mini-cards">${miniCardsHtml}</div>
        ${statusBadge}
      </div>
      <div class="mistake-detail">
        <div>上次：<code>${item.userExpr}</code>（${item.userScore} 分）</div>
        <div class="mistake-opt">最优：${item.optimalExpr} = ${item.optimalVal} → ${item.optimalScore} 分</div>
        <div class="mistake-rule"><strong>[${item.categoryName}]</strong> ${item.ruleTitle}</div>
      </div>
      <div class="mistake-actions">
        <button type="button" class="mini-btn mini-btn-del" data-action="del" data-key="${item.key}">删除</button>
        <button type="button" class="mini-btn mini-btn-primary" data-action="retry" data-key="${item.key}">单题重练</button>
      </div>
    `;

    card.querySelector('[data-action="del"]').addEventListener('click', () => {
      deleteMistake(item.key);
      renderMistakes();
    });
    card.querySelector('[data-action="retry"]').addEventListener('click', () => {
      startSession({
        mode: 'mistakes',
        retryList: [],
        singleRetryKey: item.key,
        timeLimitSec: Number(state.prefs.timeLimit) || 0,
      });
    });

    listEl.appendChild(card);
  }
}

// -------------------- EVENT BINDINGS --------------------
function bindEvents() {
  // Home launches
  $('btn-start-standard').addEventListener('click', () => {
    startSession({ mode: 'standard', drillFilter: 'all', timeLimitSec: Number(state.prefs.timeLimit) || 0 });
  });
  $('btn-start-blitz-15').addEventListener('click', () => {
    startSession({ mode: 'blitz15', drillFilter: 'all', timeLimitSec: 15 });
  });
  $('btn-start-blitz-30').addEventListener('click', () => {
    startSession({ mode: 'blitz30', drillFilter: 'all', timeLimitSec: 30 });
  });

  document.querySelectorAll('.drill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const drill = btn.dataset.drill;
      startSession({ mode: drill, drillFilter: drill, timeLimitSec: Number(state.prefs.timeLimit) || 0 });
    });
  });

  $('btn-open-mistakes').addEventListener('click', () => showView('mistakes'));
  $('btn-open-guide').addEventListener('click', () => showView('guide'));

  // Pref toggles
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pref = btn.dataset.pref;
      const val = pref === 'timeLimit' ? Number(btn.dataset.val) : btn.dataset.val;
      state.prefs = savePrefs({ [pref]: val });
      renderHome();
    });
  });

  // Practice controls
  $('btn-practice-back').addEventListener('click', () => showView('home'));
  $('btn-mistakes-back').addEventListener('click', () => showView('home'));
  $('btn-guide-back').addEventListener('click', () => showView('home'));

  document.querySelectorAll('.expr-mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      if (state.submitted) return;
      const nextMode = tab.dataset.exprMode;
      if (nextMode === state.exprMode) return;
      state.exprMode = nextMode;
      clearSlots();
      renderPractice();
    });
  });

  document.querySelectorAll('.op-btn').forEach((btn) => {
    btn.addEventListener('click', () => handleTapOp(btn.dataset.op));
  });

  $('btn-clear').addEventListener('click', () => {
    if (state.submitted) return;
    clearSlots();
    renderPractice();
  });

  $('btn-giveup').addEventListener('click', () => handleFinish('giveup'));
  $('btn-submit').addEventListener('click', () => handleFinish('submit'));
  $('btn-next').addEventListener('click', () => nextRound());

  // Mistakes controls
  document.querySelectorAll('.filter-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      state.mistakeFilter = tab.dataset.filter;
      renderMistakes();
    });
  });

  $('btn-retry-mistakes').addEventListener('click', () => {
    const unmastered = loadMistakes().filter((m) => !m.mastered);
    if (unmastered.length === 0) return;
    startSession({
      mode: 'mistakes',
      retryList: unmastered,
      timeLimitSec: Number(state.prefs.timeLimit) || 0,
    });
  });

  // Two-tap inline clear confirmation (avoids native confirm dialog)
  $('btn-clear-mistakes').addEventListener('click', () => {
    const btn = $('btn-clear-mistakes');
    if (loadMistakes().length === 0) return;
    if (!btn.classList.contains('confirming')) {
      btn.classList.add('confirming');
      btn.textContent = '再点清空';
      clearTimeout(state.clearConfirmTimer);
      state.clearConfirmTimer = setTimeout(() => {
        btn.classList.remove('confirming');
        btn.textContent = '清空';
      }, 2800);
      return;
    }
    clearTimeout(state.clearConfirmTimer);
    btn.classList.remove('confirming');
    btn.textContent = '清空';
    clearMistakes();
    renderMistakes();
  });

  // Desktop keyboard convenience
  window.addEventListener('keydown', (e) => {
    if (state.view !== 'practice') return;
    if (state.submitted && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      nextRound();
    } else if (!state.submitted && e.key === 'Backspace') {
      handleUndoLast();
    } else if (!state.submitted && e.key === 'Enter' && isExpressionComplete()) {
      handleFinish('submit');
    }
  });
}

// Init
bindEvents();
renderHome();
