import assert from 'node:assert/strict';
import {
  FULL_DECK,
  digitalRoot,
  evaluateExpression,
  solveHand,
  classifyHand,
  dealHand,
  dealSpecificValues,
  formatDigitSumChain,
} from '../js/solver.js';

function comb(n, k) {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let res = 1;
  for (let i = 1; i <= k; i++) {
    res = (res * (n - k + i)) / i;
  }
  return Math.round(res);
}

const deckCounts = {};
for (const c of FULL_DECK) deckCounts[c.value] = (deckCounts[c.value] || 0) + 1;

function ways(m) {
  const c = {};
  for (const v of m) c[v] = (c[v] || 0) + 1;
  let w = 1;
  for (const [k, v] of Object.entries(c)) {
    w *= comb(deckCounts[k] || 0, v);
  }
  return w;
}

// 1. Verify deck integrity
assert.equal(FULL_DECK.length, 52, 'Deck must have 52 cards');
assert.equal(new Set(FULL_DECK.map((c) => c.id)).size, 52, 'All 52 cards must be unique');
assert.equal(deckCounts[10], 16, 'Must have 16 cards with value 10 (10/J/Q/K)');
assert.equal(deckCounts[1], 4, 'Must have 4 Aces with value 1');

// 2. Enumerate all 715 multisets of size 4 from 1..10
let totalHands = 0;
let multisets = 0;
let solvableAll9 = 0;
let solvableA9 = 0;
let formBBetterHands = 0;
const formBBetterMultisets = [];
const scoreDist = {};
const catCounts = {};

for (let a = 1; a <= 10; a++) {
  for (let b = a; b <= 10; b++) {
    for (let c = b; c <= 10; c++) {
      for (let d = c; d <= 10; d++) {
        const m = [a, b, c, d];
        const w = ways(m);
        multisets += 1;
        totalHands += w;

        const solved = solveHand(m);
        assert.ok(solved.maxScore >= 1 && solved.maxScore <= 9, `Invalid maxScore for ${m}`);
        assert.ok(solved.bestVal > 0, `bestVal must be > 0 for ${m}`);

        // Verify bestTokens round-trip through evaluateExpression
        const ev = evaluateExpression(solved.bestTokens);
        assert.equal(ev.pemdasVal, solved.bestVal, `Val mismatch for ${m}: ${solved.bestExpr}`);
        assert.equal(ev.pemdasScore, solved.maxScore, `Score mismatch for ${m}: ${solved.bestExpr}`);
        assert.equal(ev.isNegative, false);
        assert.equal(ev.isZero, false);

        // Verify exact 4 numbers used once each
        const usedNums = [solved.bestTokens[0], solved.bestTokens[2], solved.bestTokens[4], solved.bestTokens[6]].sort((x, y) => x - y);
        assert.deepEqual(usedNums, m, `Used numbers mismatch for ${m}: ${usedNums}`);

        // Verify Form A is always LTR-safe
        if (solved.bestForm === 'A') {
          assert.equal(ev.isLeftMult, true, `Form A must be left-mult for ${m}`);
          assert.equal(ev.ltrMismatch, false, `Form A must have zero LTR mismatch for ${m}`);
          assert.equal(ev.hasMidNeg, false, `Form A must have non-negative midVal for ${m}`);
        }

        // Verify mnemonic classifier never returns empty fields
        const cls = classifyHand(m, solved);
        assert.ok(cls && cls.categoryName && cls.ruleTitle && cls.ruleSummary && cls.badge, `Missing mnemonic for ${m}`);
        catCounts[cls.categoryId] = (catCounts[cls.categoryId] || 0) + w;

        if (solved.maxScore === 9) solvableAll9 += w;
        if (solved.bestFormA && solved.bestFormA.score === 9) solvableA9 += w;
        if (solved.formBOnly) {
          formBBetterHands += w;
          formBBetterMultisets.push({ m, A: solved.bestFormA?.score, B: solved.bestFormB?.score, expr: solved.bestExpr });
        }
        scoreDist[solved.maxScore] = (scoreDist[solved.maxScore] || 0) + w;
      }
    }
  }
}

assert.equal(multisets, 715, 'Must check all 715 multisets');
assert.equal(totalHands, 270725, 'Total hands must be C(52,4)=270725');
assert.equal(solvableAll9, 131011, `Expected 131011 9-capable hands, got ${solvableAll9}`);
assert.equal(solvableA9, 130147, `Expected 130147 Form A 9-capable hands, got ${solvableA9}`);
assert.equal(formBBetterMultisets.length, 9, `Expected 9 Form B better multisets, got ${formBBetterMultisets.length}`);
assert.equal(formBBetterHands, 5072, `Expected 5072 Form B better hands, got ${formBBetterHands}`);

// 3. Test specific edge cases and digit-sum chains
assert.equal(formatDigitSumChain(99), '99 → 9+9=18 → 1+8=9');
assert.equal(formatDigitSumChain(108), '108 → 1+0+8=9');
assert.equal(formatDigitSumChain(9), '9');
assert.equal(digitalRoot(0), 0);
assert.equal(digitalRoot(-9), 0);

const trapEv = evaluateExpression([1, '×', 3, '+', 5, '-', 8]);
assert.equal(trapEv.pemdasVal, 0);
assert.equal(trapEv.pemdasScore, 0);
assert.equal(trapEv.isZero, true);

const unsafeEv = evaluateExpression([5, '+', 10, '×', 3, '-', 8]);
assert.equal(unsafeEv.pemdasVal, 27);
assert.equal(unsafeEv.pemdasScore, 9);
assert.equal(unsafeEv.ltrVal, 37);
assert.equal(unsafeEv.ltrScore, 1);
assert.equal(unsafeEv.ltrMismatch, true);

const fbEv = evaluateExpression([10, '+', 3, '-', 2, '×', 2]);
assert.equal(fbEv.pemdasVal, 9);
assert.equal(fbEv.pemdasScore, 9);
assert.equal(fbEv.form, 'B');
assert.equal(fbEv.ltrMismatch, true);

// 4. Test all dealHand filters
for (const filter of ['all', 'double10', 'single10', 'no10', 'dead9', 'traps']) {
  for (let i = 0; i < 30; i++) {
    const cards = dealHand(filter);
    assert.equal(cards.length, 4, `dealHand(${filter}) must return 4 cards`);
    assert.equal(new Set(cards.map((c) => c.id)).size, 4, `dealHand(${filter}) must return 4 unique cards`);
    const vals = cards.map((c) => c.value);
    const s = solveHand(vals);
    if (filter === 'double10') assert.ok(vals.filter((v) => v === 10).length >= 2 || (vals.includes(10) && vals.includes(1)));
    if (filter === 'single10') assert.ok(vals.filter((v) => v === 10).length === 1 && !vals.includes(1));
    if (filter === 'no10') assert.ok(!vals.includes(10));
    if (filter === 'dead9') assert.ok(s.isDead9);
    if (filter === 'traps') assert.ok(s.formBOnly || s.hasZeroTrap);
  }
}

const specific = dealSpecificValues([2, 2, 3, 10]);
assert.deepEqual(specific.map((c) => c.value).sort((a, b) => a - b), [2, 2, 3, 10]);

console.log('ALL ASSERTIONS PASSED!');
console.log(`Total multisets: ${multisets}, Total hands: ${totalHands}`);
console.log(`All 9-capable: ${solvableAll9} (${((solvableAll9 / totalHands) * 100).toFixed(4)}%)`);
console.log(`Form A 9-capable: ${solvableA9} (${((solvableA9 / totalHands) * 100).toFixed(4)}%)`);
console.log(`Form B strictly better: ${formBBetterMultisets.length} multisets, ${formBBetterHands} hands (${((formBBetterHands / totalHands) * 100).toFixed(4)}%)`);
console.log('Score distribution:', scoreDist);
console.log('Form B rescues:', formBBetterMultisets.map((x) => `${x.m.join(',')}:${x.A}->${x.B}(${x.expr})`).join(' | '));
console.log('Mnemonic categories covered:', Object.keys(catCounts).length);
