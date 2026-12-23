/**
 * Core solver, authentic 52-card deck, evaluator (PEMDAS & LTR),
 * and complete mnemonic classifier for the 4-card Poker Digit-9 game.
 *
 * Rules:
 * - Standard 52-card deck (no jokers): A = 1, 2..9 = face value, 10/J/Q/K = 10.
 * - Use all 4 drawn numbers once and each of +, -, × once.
 * - NO parentheses (standard order of operations: × before + / -).
 * - Result must be a positive integer (> 0); repeatedly sum digits until 1 digit remains.
 * - Highest single digit (9) wins; ties broken by speed.
 */

export const SUITS = [
  { symbol: '♠', name: 'spade', color: 'black' },
  { symbol: '♥', name: 'heart', color: 'red' },
  { symbol: '♦', name: 'diamond', color: 'red' },
  { symbol: '♣', name: 'club', color: 'black' },
];

export const RANKS = [
  { rank: 'A', value: 1 },
  { rank: '2', value: 2 },
  { rank: '3', value: 3 },
  { rank: '4', value: 4 },
  { rank: '5', value: 5 },
  { rank: '6', value: 6 },
  { rank: '7', value: 7 },
  { rank: '8', value: 8 },
  { rank: '9', value: 9 },
  { rank: '10', value: 10 },
  { rank: 'J', value: 10 },
  { rank: 'Q', value: 10 },
  { rank: 'K', value: 10 },
];

export const FULL_DECK = (() => {
  const deck = [];
  for (const suit of SUITS) {
    for (const r of RANKS) {
      deck.push({
        id: `${suit.name}-${r.rank}`,
        rank: r.rank,
        suit: suit.symbol,
        color: suit.color,
        value: r.value,
      });
    }
  }
  return deck;
})();

export const FORM_B_RESCUE_META = {
  '2,2,3,10': {
    tip: '尾乘救命特例：左乘最高仅 5 分，改写 10+3−2×2=9（口播“先算 2×2=4”）！',
    mustMemorize: true,
  },
  '2,3,4,10': {
    tip: '头号双坑牌：警惕 2×3+4−10=0（0分假9陷阱）！改写 10+4−2×3=8（口播“先算 2×3=6”）。',
    mustMemorize: true,
  },
  '2,2,10,10': {
    tip: '双10例外 #1：左乘最高仅 4 分，改写 10+10−2×2=16→7（口播“先算 2×2=4”）。',
    mustMemorize: true,
  },
  '2,6,10,10': {
    tip: '双10例外 #2：左乘最高仅 7 分，改写 10+10−2×6=8（口播“先算 2×6=12”）。',
    mustMemorize: true,
  },
  '1,2,2,10': {
    tip: '(10,A)例外：左乘最高仅 4 分，改写 10+1−2×2=7（口播“先算 2×2=4”）。',
    mustMemorize: true,
  },
  '3,3,8,10': {
    tip: '尾乘救命冷门：左乘最高 8 分，改写 10+8−3×3=9（口播“先算 3×3=9”）。',
    mustMemorize: false,
  },
  '2,2,5,8': {
    tip: '尾乘救命冷门：左乘最高 7 分，改写 8+5−2×2=9（口播“先算 2×2=4”）。',
    mustMemorize: false,
  },
  '2,2,2,10': {
    tip: '尾乘冷门：左乘最高仅 3 分，改写 10+2−2×2=8。',
    mustMemorize: false,
  },
  '2,5,9,9': {
    tip: '双9尾乘冷门：左乘最高 7 分，改写 9+9−2×5=8。',
    mustMemorize: false,
  },
};

export function normalizeOp(op) {
  if (op === '*' || op === '×' || op === 'x' || op === 'X') return '×';
  if (op === '-' || op === '−') return '-';
  if (op === '+') return '+';
  return op;
}

export function applyOp(a, op, b) {
  if (op === '+') return a + b;
  if (op === '-') return a - b;
  if (op === '×') return a * b;
  throw new Error(`Unknown operator: ${op}`);
}

export function digitalRoot(n) {
  if (n <= 0) return 0;
  const r = n % 9;
  return r === 0 ? 9 : r;
}

export function formatDigitSumChain(n) {
  if (n <= 0) return `${n}`;
  if (n < 10) return `${n}`;
  const steps = [`${n}`];
  let cur = n;
  while (cur >= 10) {
    const digits = `${cur}`.split('').map(Number);
    const sum = digits.reduce((a, b) => a + b, 0);
    steps.push(`${digits.join('+')}=${sum}`);
    cur = sum;
  }
  return steps.join(' → ');
}

export function makeHandKey(values) {
  return [...values].sort((a, b) => a - b).join(',');
}

/**
 * Format 7-token expression array nicely using typographic × and −.
 */
export function formatTokens(tokens) {
  return tokens
    .map((t, i) => {
      if (i % 2 === 1) {
        const op = normalizeOp(t);
        if (op === '-') return '−';
        return op;
      }
      return String(t);
    })
    .join(' ');
}

export function formatCompactTokens(tokens) {
  return tokens
    .map((t, i) => {
      if (i % 2 === 1) {
        const op = normalizeOp(t);
        if (op === '-') return '−';
        return op;
      }
      return String(t);
    })
    .join('');
}

/**
 * Evaluate alternating 7-token sequence [n0, op0, n1, op1, n2, op2, n3]
 * without using eval(). Returns both strict PEMDAS and naive left-to-right (LTR).
 */
export function evaluateExpression(tokens) {
  if (!Array.isArray(tokens) || tokens.length !== 7) {
    throw new Error('Expression must have 7 tokens: [n, op, n, op, n, op, n]');
  }
  const nums = [tokens[0], tokens[2], tokens[4], tokens[6]].map(Number);
  const ops = [tokens[1], tokens[3], tokens[5]].map(normalizeOp);

  const opSet = new Set(ops);
  if (nums.some((n) => !Number.isInteger(n)) || ops.length !== 3 || !opSet.has('+') || !opSet.has('-') || !opSet.has('×')) {
    throw new Error('Invalid tokens: must use +, -, × each once with 4 integers');
  }

  // Strict PEMDAS: collapse the single × first
  const multIdx = ops.indexOf('×');
  const pNums = [...nums];
  const pOps = [...ops];
  pNums.splice(multIdx, 2, pNums[multIdx] * pNums[multIdx + 1]);
  pOps.splice(multIdx, 1);

  const midVal = applyOp(pNums[0], pOps[0], pNums[1]);
  const pemdasVal = applyOp(midVal, pOps[1], pNums[2]);
  const pemdasScore = digitalRoot(pemdasVal);

  // Naive left-to-right (basic mobile calculator)
  let ltrVal = applyOp(nums[0], ops[0], nums[1]);
  ltrVal = applyOp(ltrVal, ops[1], nums[2]);
  ltrVal = applyOp(ltrVal, ops[2], nums[3]);
  const ltrScore = digitalRoot(ltrVal);

  const isLeftMult = ops[0] === '×';

  // Check sign of the multiplied term in PEMDAS:
  const multNegated = multIdx > 0 && ops[multIdx - 1] === '-';
  const form = multNegated ? 'B' : 'A';

  return {
    pemdasVal,
    pemdasScore,
    ltrVal,
    ltrScore,
    ltrMismatch: pemdasVal > 0 && pemdasScore !== ltrScore,
    isZero: pemdasVal === 0,
    isNegative: pemdasVal < 0,
    isLeftMult,
    isSafeLeftMultAddFirst: ops[0] === '×' && ops[1] === '+' && ops[2] === '-',
    hasMidNeg: midVal < 0,
    form,
    chain: formatDigitSumChain(pemdasVal),
    exprStr: formatCompactTokens([nums[0], ops[0], nums[1], ops[1], nums[2], ops[2], nums[3]]),
    tokens: [nums[0], ops[0], nums[1], ops[1], nums[2], ops[2], nums[3]],
  };
}

/**
 * Permute an array of 4 items (returns 24 permutations).
 */
function permute4(arr) {
  const res = [];
  const used = [false, false, false, false];
  const cur = new Array(4);
  function dfs(depth) {
    if (depth === 4) {
      res.push([cur[0], cur[1], cur[2], cur[3]]);
      return;
    }
    for (let i = 0; i < 4; i++) {
      if (used[i]) continue;
      used[i] = true;
      cur[depth] = arr[i];
      dfs(depth + 1);
      used[i] = false;
    }
  }
  dfs(0);
  return res;
}

function scoreCandidateRank(cand) {
  // Higher tuple is better:
  // 1. maxScore
  // 2. form === 'A' (left-mult safe) over 'B'
  // 3. value <= 90 (avoids 99 2-step and 108 3-digit)
  // 4. exact 9 or clean 10-multiples / small values
  // 5. display neatness (first factor >= second factor)
  const isOneStep = cand.val <= 90 ? 1 : cand.val === 99 ? 0 : -1;
  const cleanBonus = cand.val === 9 ? 3 : cand.val % 10 === 0 ? 2 : cand.val <= 45 ? 1 : 0;
  const multPref = (cand.a === 10 || cand.b === 10 ? 2 : 0) + (cand.a === 9 || cand.b === 9 ? 1 : 0);
  const neatOrder = cand.a >= cand.b ? 1 : 0;
  return [
    cand.score,
    cand.form === 'A' ? 1 : 0,
    isOneStep,
    cleanBonus,
    multPref,
    -cand.val,
    neatOrder,
    cand.c - cand.d,
  ];
}

function isBetterRank(r1, r2) {
  for (let i = 0; i < r1.length; i++) {
    if (r1[i] !== r2[i]) return r1[i] > r2[i];
  }
  return false;
}

/**
 * Exhaustively solve a 4-card hand (no parentheses, strict PEMDAS, result > 0).
 */
export function solveHand(values) {
  if (!Array.isArray(values) || values.length !== 4) {
    throw new Error('solveHand requires exactly 4 numbers');
  }
  const perms = permute4(values);
  let bestAll = null;
  let bestAllRank = null;
  let bestA = null;
  let bestARank = null;
  let bestB = null;
  let bestBRank = null;
  let hasZeroTrap = false;
  let zeroTrapExpr = null;

  const seenA = new Set();
  const seenB = new Set();

  for (const [a, b, c, d] of perms) {
    // Form A: a×b + c - d (strictly left-mult safe & intermediate a*b+c > 0)
    const keyA = `${a},${b},${c},${d}`;
    if (!seenA.has(keyA)) {
      seenA.add(keyA);
      const val = a * b + c - d;
      if (val === 0) {
        hasZeroTrap = true;
        if (!zeroTrapExpr || a === 1 || d === 10) {
          zeroTrapExpr = `${a}×${b}+${c}−${d}=0`;
        }
      } else if (val > 0) {
        const sc = digitalRoot(val);
        const cand = {
          form: 'A',
          a,
          b,
          c,
          d,
          val,
          score: sc,
          tokens: [a, '×', b, '+', c, '-', d],
          expr: `${a}×${b}+${c}−${d}`,
        };
        const rk = scoreCandidateRank(cand);
        if (!bestARank || isBetterRank(rk, bestARank)) {
          bestA = cand;
          bestARank = rk;
        }
        if (!bestAllRank || isBetterRank(rk, bestAllRank)) {
          bestAll = cand;
          bestAllRank = rk;
        }
      }
    }

    // Form B: c + d - a×b (tail-mult)
    const keyB = `${c},${d},${a},${b}`;
    if (!seenB.has(keyB)) {
      seenB.add(keyB);
      const val = c + d - a * b;
      if (val > 0) {
        const sc = digitalRoot(val);
        const cand = {
          form: 'B',
          a,
          b,
          c,
          d,
          val,
          score: sc,
          tokens: [c, '+', d, '-', a, '×', b],
          expr: `${c}+${d}−${a}×${b}`,
        };
        const rk = scoreCandidateRank(cand);
        if (!bestBRank || isBetterRank(rk, bestBRank)) {
          bestB = cand;
          bestBRank = rk;
        }
        if (!bestAllRank || isBetterRank(rk, bestAllRank)) {
          bestAll = cand;
          bestAllRank = rk;
        }
      }
    }
  }

  const bestScore = bestAll.score;
  const formBOnly = Boolean(bestB && bestA && bestB.score > bestA.score) || (!bestA && Boolean(bestB));

  // Count distinct canonical Form A/B expressions achieving bestScore
  const optSet = new Set();
  for (const [a, b, c, d] of perms) {
    const va = a * b + c - d;
    if (va > 0 && digitalRoot(va) === bestScore) {
      const m1 = Math.max(a, b);
      const m2 = Math.min(a, b);
      optSet.add(`A:${m1}x${m2}+${c}-${d}`);
    }
    const vb = c + d - a * b;
    if (vb > 0 && digitalRoot(vb) === bestScore) {
      const m1 = Math.max(a, b);
      const m2 = Math.min(a, b);
      const s1 = Math.max(c, d);
      const s2 = Math.min(c, d);
      optSet.add(`B:${s1}+${s2}-${m1}x${m2}`);
    }
  }

  return {
    key: makeHandKey(values),
    values: [...values].sort((a, b) => a - b),
    maxScore: bestScore,
    bestExpr: bestAll.expr,
    bestVal: bestAll.val,
    bestForm: bestAll.form,
    bestTokens: bestAll.tokens,
    chain: formatDigitSumChain(bestAll.val),
    bestFormA: bestA
      ? { expr: bestA.expr, val: bestA.val, score: bestA.score, chain: formatDigitSumChain(bestA.val), tokens: bestA.tokens }
      : null,
    bestFormB: bestB
      ? { expr: bestB.expr, val: bestB.val, score: bestB.score, chain: formatDigitSumChain(bestB.val), tokens: bestB.tokens }
      : null,
    formBOnly,
    isDead9: bestScore < 9,
    hasZeroTrap,
    zeroTrapExpr,
    allOptimalCount: optSet.size,
  };
}

function removeOnce(arr, target) {
  const copy = [...arr];
  const idx = copy.indexOf(target);
  if (idx >= 0) copy.splice(idx, 1);
  return copy;
}

/**
 * Deterministic mnemonic classifier covering all 715 4-card multisets.
 */
export function classifyHand(values, solvedInput = null) {
  const solved = solvedInput || solveHand(values);
  const sorted = [...values].sort((a, b) => a - b);
  const key = sorted.join(',');
  const c10 = sorted.filter((v) => v === 10).length;
  const c9 = sorted.filter((v) => v === 9).length;
  const c1 = sorted.filter((v) => v === 1).length;
  const m3 = sorted.map((v) => v % 3).sort((a, b) => a - b).join(',');

  // Check Form B rescue first (9 exact multisets)
  if (solved.formBOnly && FORM_B_RESCUE_META[key]) {
    const meta = FORM_B_RESCUE_META[key];
    return {
      categoryId: 'form_b_rescue',
      categoryName: '尾乘救命特例',
      badge: meta.mustMemorize ? '必背尾乘' : '冷门尾乘',
      ruleTitle: `尾乘救命：${solved.bestExpr}=${solved.bestVal} → ${solved.maxScore}`,
      ruleSummary: meta.tip,
      speedTip: '写式时别忘了口播“先算乘法”，防主持人用手机计算器按顺序敲错。',
    };
  }

  // Case 1: Four 10s
  if (c10 === 4) {
    return {
      categoryId: 'four_tens',
      categoryName: '4张10绝杀',
      badge: '0.5秒秒交',
      ruleTitle: '四张 10 最高只有 1 分',
      ruleSummary: '四张 10/J/Q/K 无括号绝对凑不出 9 或 8，别犹豫，直接交 10×10+10−10 = 100 → 1 抢时间。',
      speedTip: '这手牌出现率 0.67%，看到立刻提交就是白捡速度分。',
    };
  }

  // Case 2: Three 10s
  if (c10 === 3) {
    const x = sorted.find((v) => v !== 10);
    const noteMap = {
      2: '三张 10 配 2 是唯一需要凑 108 的 9 分牌：10×10+10−2 = 108 → 9。',
      9: '三张 10 配 9 直接写 10×10+9−10 = 99 → 18 → 9。',
      3: '三张 10 配 3/8 理论最高都是 8 分（无 9！），秒交 10×10+10−3 = 107 → 8。',
      8: '三张 10 配 3/8 理论最高都是 8 分（无 9！），秒交 10×10+8−10 = 98 → 8。',
      4: '三张 10 配 4/7 理论最高都是 7 分（无 9！），秒交 10×10+10−4 = 106 → 7。',
      7: '三张 10 配 4/7 理论最高都是 7 分（无 9！），秒交 10×10+7−10 = 97 → 7。',
      5: '三张 10 配 5/6 理论最高都是 6 分（无 9！），秒交 10×10+10−5 = 105 → 6。',
      6: '三张 10 配 5/6 理论最高都是 6 分（无 9！），秒交 10×10+6−10 = 96 → 6。',
      1: '三张 10 配 A(1) 无括号最高只有 1 分！直接交 10×10+10−1 = 109 → 1。',
    };
    return {
      categoryId: 'three_tens',
      categoryName: '3张10速查表',
      badge: solved.isDead9 ? '死牌秒交' : '查表秒9',
      ruleTitle: `三张 10 配 ${x}：最高 ${solved.maxScore} 分`,
      ruleSummary: noteMap[x] || `记住三张 10 速查口诀：2/9→9、3/8→8、4/7→7、5/6→6、1/10→1。`,
      speedTip: '3张10出现率高达 7.45%，背熟这一行能比对手快 10 秒！',
    };
  }

  // Case 3: Two 10s OR (10, A) unified cancellation
  if (c10 === 2 || (c10 === 1 && c1 >= 1)) {
    const isDouble10 = c10 === 2;
    const rem = isDouble10 ? removeOnce(removeOnce(sorted, 10), 10) : removeOnce(removeOnce(sorted, 10), 1);
    const [x, y] = rem;
    const cancelLabel = isDouble10 ? '双 10 抵消' : '10 和 A 抵消';
    const cancelTail = isDouble10 ? '+ 10 − 10' : '+ 10 − 1';

    if (x === 9 || y === 9) {
      const other = x === 9 ? y : x;
      return {
        categoryId: isDouble10 ? 'double10_9' : 'ten1_9',
        categoryName: cancelLabel,
        badge: '0乘法秒9',
        ruleTitle: '抵消口诀 ①：剩下两张含 9',
        ruleSummary: `划掉一对 (${isDouble10 ? '10,10' : '10,1'})，剩下含 9，直接写 9×${other} ${cancelTail} 秒得 9。`,
        speedTip: '最快的 0 思考送分牌，看见 9 直接落笔！',
      };
    }
    if ((x === 3 || x === 6) && (y === 3 || y === 6)) {
      return {
        categoryId: isDouble10 ? 'double10_36' : 'ten1_36',
        categoryName: cancelLabel,
        badge: '0乘法秒9',
        ruleTitle: '抵消口诀 ②：剩下双 3/6',
        ruleSummary: `划掉一对 (${isDouble10 ? '10,10' : '10,1'})，剩 (${x},${y}) 乘积是 9 的倍数，写 ${x}×${y} ${cancelTail} 秒得 9。`,
        speedTip: '双 3、3配6、双 6 配对抵消，绝对大于 0 且稳拿 9！',
      };
    }
    if (x + y === 10) {
      return {
        categoryId: isDouble10 ? 'double10_sum10' : 'ten1_sum10',
        categoryName: cancelLabel,
        badge: '凑十秒9',
        ruleTitle: '抵消口诀 ③：剩下两张凑 10',
        ruleSummary: `${x}+${y}=10，直接写 10×${x} + ${y} − ${isDouble10 ? '10' : '1'}，一定等于 9 的倍数！`,
        speedTip: '原理：10x + y − 10 = 9x + (x+y−10) = 9x；减 1 则是 9(x+1)。',
      };
    }
    if (Math.abs(x - y) === 1) {
      const lo = Math.min(x, y);
      const hi = Math.max(x, y);
      return {
        categoryId: isDouble10 ? 'double10_adj' : 'ten1_adj',
        categoryName: cancelLabel,
        badge: '连号秒9',
        ruleTitle: '抵消口诀 ④：剩下两张是连号',
        ruleSummary: isDouble10
          ? `${lo} 和 ${hi} 相差 1，直接写 10×10 + ${lo} − ${hi} = 99 → 9+9=18 → 1+8=9！`
          : `${lo} 和 ${hi} 相差 1，直接写 10×1 + ${lo} − ${hi} = 9！`,
        speedTip: isDouble10 ? '注意：99 必须把两步相加写全（99→18→9）。' : '注意小数在前减大数，10+小−大 = 9！',
      };
    }

    // Dead hand!
    return {
      categoryId: isDouble10 ? 'double10_dead' : 'ten1_dead',
      categoryName: `${cancelLabel}·死牌`,
      badge: '无9止损',
      ruleTitle: `四口诀全不中 → 100% 没 9！锁 ${solved.maxScore} 分`,
      ruleSummary: isDouble10
        ? `划掉一对 10 后剩 (${x},${y})，不是含9/双36/凑10/连号，直接套 10×10±|y−x| 或 10×${x}+${y}−10 抢时间交 ${solved.maxScore} 分。`
        : `划掉 (10,1) 后剩 (${x},${y})，四口诀全不中必无 9，别傻算！直接套 10×${y}+${x}−1 等左乘式秒锁最高 ${solved.maxScore} 分。`,
      speedTip: '遇到死牌别耗超过 2 秒，别人还在找 9 时你交 8/7 分靠速度夺冠！',
    };
  }

  // Case 4: Exactly one 10 + at least one 9 (no 1)
  if (c10 === 1 && c9 >= 1) {
    const rem = removeOnce(removeOnce(sorted, 10), 9);
    const [a, b] = rem;
    if (a === b) {
      return {
        categoryId: 'ten9_pair',
        categoryName: '单10+9 对子',
        badge: '0秒拿9',
        ruleTitle: '10+9 三判 ①：剩下一对',
        ruleSummary: `有 10、9 和对子 (${a},${b})，直接写 9×10 + ${a} − ${a} = 90 → 9。`,
        speedTip: '90 是主持人最好核对的 9 分答案之一。',
      };
    }
    if (a + b === 9) {
      return {
        categoryId: 'ten9_sum9',
        categoryName: '单10+9 凑九',
        badge: '0乘法秒9',
        ruleTitle: '10+9 三判 ②：剩下两张凑 9',
        ruleSummary: `${a}+${b}=9，直接写 10×${a} + ${b} − 9 = ${9 * a} → 9。`,
        speedTip: '原理：10a + b − 9 = 9a + (a+b−9) = 9a，恒正无陷阱！',
      };
    }
    const pairKey = `${a},${b}`;
    if (['2,4', '2,5', '4,7', '5,7', '8,8'].includes(pairKey) && solved.maxScore === 9) {
      return {
        categoryId: 'ten9_magic',
        categoryName: '单10+9 五神积',
        badge: '神积秒9',
        ruleTitle: '10+9 三判 ③：五神积命中',
        ruleSummary: `${a}×${b}=${a * b} 离 9 的倍数恰好差 1，配上 +10−9 或 +9−10 得 ${solved.bestExpr} = ${solved.bestVal} → 9。`,
        speedTip: '10+9 的五神积只有：2×4、2×5、4×7、5×7、8×8。',
      };
    }
    return {
      categoryId: 'ten9_dead',
      categoryName: '单10+9·死牌',
      badge: '无9止损',
      ruleTitle: `10+9 三判全不中 → 100% 没 9！锁 ${solved.maxScore} 分`,
      ruleSummary: `剩 (${a},${b}) 不是对子、和不为 9、也不是五神积，绝无 9 分！直接交 ${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`,
      speedTip: '看到双 9 配 10 和小牌（如 9,9,x,10）也几乎必无 9，秒交 8 分。',
    };
  }

  // Case 5: Single 10 + three cards in 2..8
  if (c10 === 1) {
    const rem = removeOnce(sorted, 10);
    const [x, y, z] = rem;
    const can10Mul = x + y === z || x + y - z === 9 || x + z - y === 9 || y + z - x === 9;
    if (can10Mul && solved.maxScore === 9) {
      return {
        categoryId: 'single10_zero_mult',
        categoryName: '抽10 零乘法',
        badge: '恒正秒9',
        ruleTitle: '抽 10 降维：另三张相加减 = 0 或 9',
        ruleSummary: `把 10 放乘号，只要剩下三张满足“两张相加 − 第三张 = 0 或 9”，写 ${solved.bestExpr} = ${solved.bestVal} → 9。`,
        speedTip: '10×a + b − c 永远严格大于 0，零爆雷风险！',
      };
    }
    if (solved.maxScore === 9) {
      const n36 = rem.filter((v) => v === 3 || v === 6).length;
      return {
        categoryId: 'single10_mult',
        categoryName: '抽10 三组小乘',
        badge: '小乘出9',
        ruleTitle: n36 === 1 ? '单10 含 1 张 3/6：高出 9 率（78.7%）' : '单10 特例小乘出 9',
        ruleSummary: `10 放乘号凑不出 9 时，把 10 放加减位，试剩下 3 张的两两乘积：${solved.bestExpr} = ${solved.bestVal} → 9。`,
        speedTip: '记住：a×b + 10 − c 恒正无零坑；a×b + c − 10 要小心是否等于 0。',
      };
    }
    if (m3 === '1,1,1,1') {
      return {
        categoryId: 'mod3_dead_r1',
        categoryName: '模3绝杀·死牌',
        badge: '绝无3/6/9',
        ruleTitle: `全在 {1,4,7,10} 里 → 连 3/6/9 都不可能！锁 ${solved.maxScore} 分`,
        ruleSummary: `这类牌不管怎么摆，余数永远是 1（模 3），直接交 ${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`,
        speedTip: '全副牌有 7.56% 都是这种模 3 死牌，一眼识破省 10 秒。',
      };
    }
    return {
      categoryId: 'single10_dead',
      categoryName: '抽10·无9死牌',
      badge: '止损锁分',
      ruleTitle: `单 10 无 9 死牌 → 最高 ${solved.maxScore} 分`,
      ruleSummary: `10 放乘号与剩余 3 对小乘均无 9（尤其当 3/6 张数为 0 或 2 时极易是死牌），直接交 ${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`,
      speedTip: '默数 5 秒没出 9 就果断交出 8/7 分抢先手！',
    };
  }

  // Case 6: Zero 10s (all cards 1..9)
  const counts = {};
  for (const v of sorted) counts[v] = (counts[v] || 0) + 1;
  const pairVals = Object.keys(counts)
    .filter((k) => counts[k] >= 2)
    .map(Number);

  if (pairVals.length > 0 && solved.maxScore === 9) {
    for (const pv of pairVals) {
      const rem2 = removeOnce(removeOnce(sorted, pv), pv);
      if ((rem2[0] * rem2[1]) % 9 === 0) {
        return {
          categoryId: 'no10_pair_cancel',
          categoryName: '无10 对子消去',
          badge: '0秒拿9',
          ruleTitle: '对子一加一减抵消，剩两张乘积是 9 倍数',
          ruleSummary: `把一对 ${pv} 放后面 +${pv}−${pv} 抵消，前面 ${rem2[0]}×${rem2[1]} = ${rem2[0] * rem2[1]} 直接得 9！`,
          speedTip: '有对子先看剩两张是不是“含 9”或“双 3/6”，0 算力秒杀。',
        };
      }
    }
  }

  if (m3 === '1,1,1,1') {
    return {
      categoryId: 'mod3_dead_r1',
      categoryName: '模3绝杀·死牌',
      badge: '绝无3/6/9',
      ruleTitle: `全在 {1,4,7} 里 → 连 3/6/9 都不可能！锁 ${solved.maxScore} 分`,
      ruleSummary: `每张除以 3 都余 1，加减乘各用一次永远出不了 3 的倍数，秒交 ${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`,
      speedTip: '零思考止损，省下时间赢速度。',
    };
  }

  if (c9 >= 2 && solved.isDead9) {
    return {
      categoryId: 'double9_dead',
      categoryName: '双9陷阱·死牌',
      badge: '无9止损',
      ruleTitle: `双 9 没触发对子消去 → 几乎必无 9！锁 ${solved.maxScore} 分`,
      ruleSummary: `两张 9 反而会卡死余数灵活性（剩两张非对子非 3/6 基本无解），直接交 ${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`,
      speedTip: '看到双 9 没对子没 3/6，别死磕！',
    };
  }

  if (m3 === '0,0,1,2' && solved.isDead9) {
    return {
      categoryId: 'mod3_dead_0012',
      categoryName: '模3双杀·死牌',
      badge: '左乘无9',
      ruleTitle: `2张{3,6,9} + 1张{1,4,7} + 1张{2,5,8} → 左乘恒无 9！`,
      ruleSummary: `这种模 3 组合除冷门 (3,3,8,10) 外左乘绝对凑不出 9，直接交最高 ${solved.maxScore} 分：${solved.bestExpr} = ${solved.bestVal}。`,
      speedTip: '识别出 2 个 3 的倍数配 1 个余1、1 个余2，立刻放弃找 9。',
    };
  }

  if (c1 >= 1) {
    return {
      categoryId: solved.isDead9 ? 'no10_ace_dead' : 'no10_ace',
      categoryName: solved.isDead9 ? '含A无9·防零' : '含A(1) 防零速算',
      badge: solved.hasZeroTrap ? '小心=0坑' : solved.isDead9 ? '止损锁分' : '防零拿9',
      ruleTitle: solved.isDead9
        ? `无 10 含 A 死牌 → 最高 ${solved.maxScore} 分`
        : `把 A(1) 放 +1/−1 或凑 1×x+y−z=9：${solved.bestExpr} = ${solved.bestVal}`,
      ruleSummary: solved.hasZeroTrap
        ? `高危提醒：这手牌存在归零陷阱 ${solved.zeroTrapExpr}（0分！）。A(1) 默认放加减位更安全，最优解为 ${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`
        : `无 10 含 A(1) 最容易算出 0 或负数，优先让较大两数相乘再加减 A，得 ${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`,
      speedTip: '铁律：提交前 0.5 秒瞄一眼结果是不是严格 > 0！',
    };
  }

  if (c9 >= 1) {
    return {
      categoryId: solved.isDead9 ? 'no10_9_dead' : 'no10_9',
      categoryName: solved.isDead9 ? '单9无对·死牌' : '单9放加号位',
      badge: solved.isDead9 ? '无9止损' : '9放+9',
      ruleTitle: solved.isDead9
        ? `无对子的单 9 无解 → 最高 ${solved.maxScore} 分`
        : `没对子时 9 必须放 +9：${solved.bestExpr} = ${solved.bestVal}`,
      ruleSummary: solved.isDead9
        ? `没有对子也没有 {10,1} 时，把 9 放乘号永远凑不出 9！直接交 ${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`
        : `关键误区：没有对子时 9×a+c−d 永远出不了 9，必须改放 +9（让 a×b 除以 9 余 d）：${solved.bestExpr} = ${solved.bestVal} → 9。`,
      speedTip: '记住这句反直觉口诀：无对子单 9，放加号才出 9！',
    };
  }

  return {
    categoryId: solved.isDead9 ? 'pure_small_dead' : 'pure_small',
    categoryName: solved.isDead9 ? '纯2..8·死牌' : '纯2..8 大乘速算',
    badge: solved.isDead9 ? '5秒止损' : '大乘出9',
    ruleTitle: solved.isDead9
      ? `纯 2..8 无 9 死牌 → 最高 ${solved.maxScore} 分`
      : `纯 2..8 抓大数相乘（跳过 3×6）：${solved.bestExpr} = ${solved.bestVal} → 9`,
    ruleSummary: solved.isDead9
      ? `纯小牌（全牌仅 3.3%）最耗时间，5 秒没见 9 直接交大数相乘的高分式：${solved.bestExpr} = ${solved.bestVal} → ${solved.maxScore}。`
      : `无 10 无 9 无 A，先拿大数相乘加减另外两张（无对子时跳过 3×6=18），找到 9 的倍数立刻停：${solved.bestExpr} = ${solved.bestVal} → 9。`,
    speedTip: '此类牌每 30 局才遇 1 次，不要在这类局上硬熬 20 秒。',
  };
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * Deal 4 authentic cards from a shuffled 52-card deck matching the requested drillFilter.
 * drillFilter: 'all' | 'double10' | 'single10' | 'no10' | 'dead9' | 'traps'
 */
export function dealHand(drillFilter = 'all') {
  const wantsFormB = drillFilter === 'traps' && Math.random() < 0.4;

  if (wantsFormB) {
    // Pick one of the 9 Form B rescue multisets weighted heavily toward the top 5 must-memorize ones
    const pool = [
      [2, 2, 10, 10],
      [2, 3, 4, 10],
      [2, 6, 10, 10],
      [2, 2, 3, 10],
      [1, 2, 2, 10],
      [2, 2, 10, 10],
      [2, 3, 4, 10],
      [2, 2, 3, 10],
      [3, 3, 8, 10],
      [2, 2, 5, 8],
      [2, 2, 2, 10],
      [2, 5, 9, 9],
    ];
    const target = pool[Math.floor(Math.random() * pool.length)];
    return dealSpecificValues(target);
  }

  const maxAttempts = 600;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const deck = shuffle(FULL_DECK);
    const cards = deck.slice(0, 4);
    const vals = cards.map((c) => c.value);
    const c10 = vals.filter((v) => v === 10).length;
    const c1 = vals.filter((v) => v === 1).length;

    if (drillFilter === 'all') return cards;
    if (drillFilter === 'double10' && (c10 >= 2 || (c10 === 1 && c1 >= 1))) return cards;
    if (drillFilter === 'single10' && c10 === 1 && c1 === 0) return cards;
    if (drillFilter === 'no10' && c10 === 0) return cards;
    if (drillFilter === 'dead9') {
      const s = solveHand(vals);
      if (s.isDead9) return cards;
    }
    if (drillFilter === 'traps') {
      const s = solveHand(vals);
      if (s.formBOnly || s.hasZeroTrap) return cards;
    }
  }
  // Safe fallback
  return shuffle(FULL_DECK).slice(0, 4);
}

/**
 * Given 4 numeric values (e.g. from Mistake Book or specific trap), pick 4 distinct
 * authentic cards from FULL_DECK representing those values.
 */
export function dealSpecificValues(values) {
  const byValue = {};
  for (const card of shuffle(FULL_DECK)) {
    if (!byValue[card.value]) byValue[card.value] = [];
    byValue[card.value].push(card);
  }
  return shuffle(
    values.map((v) => {
      const bucket = byValue[v];
      if (!bucket || bucket.length === 0) {
        throw new Error(`Cannot deal value ${v} from 52-card deck`);
      }
      return bucket.pop();
    })
  );
}
