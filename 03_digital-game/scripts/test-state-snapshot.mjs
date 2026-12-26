import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { answerQuestion, getQuestionAnswerLabel, makeAccusation } from '../src/engine/gameEngine.js';
import {
  SNAPSHOT_GLOBAL_KEY,
  SNAPSHOT_SCHEMA_VERSION,
  buildWhoTookItSnapshot
} from '../src/engine/stateSnapshot.js';

const readJson = (relativePath) => JSON.parse(readFileSync(new URL(`../${relativePath}`, import.meta.url), 'utf8'));
const suspects = readJson('src/data/suspects.json');
const items = readJson('src/data/items.json');
const questions = readJson('src/data/questions.json');

const FORBIDDEN_KEYS = new Set([
  'mysteries',
  'targetMystery',
  'mystery',
  'culprit',
  'secret',
  'traits',
  'trait',
  'revealedSuspectId',
  'revealedSuspectName',
  'revealedItemId',
  'revealedItemName'
]);

function collectKeys(value, out = new Set()) {
  if (value === null || typeof value !== 'object') return out;
  for (const key of Object.keys(value)) {
    out.add(key);
    collectKeys(value[key], out);
  }
  return out;
}

function assertDeepFrozen(value, path = 'snapshot') {
  if (value === null || typeof value !== 'object') return;
  assert.equal(Object.isFrozen(value), true, `${path} must be frozen`);
  for (const key of Object.keys(value)) {
    assertDeepFrozen(value[key], `${path}.${key}`);
  }
}

function makeRoundState(mode, mysteries, overrides = {}) {
  if (mode === 'duel') {
    return {
      mode,
      activePlayer: overrides.activePlayer || 'Player 1',
      mysteries,
      eliminatedByPlayer: overrides.eliminatedByPlayer || { 'Player 1': [], 'Player 2': [] },
      eliminatedItemsByPlayer: overrides.eliminatedItemsByPlayer || { 'Player 1': [], 'Player 2': [] },
      historyByPlayer: overrides.historyByPlayer || { 'Player 1': [], 'Player 2': [] }
    };
  }
  return {
    mode,
    activePlayer: mode === 'shared' ? 'Group' : 'Solo Player',
    mysteries: { shared: mysteries },
    eliminatedByPlayer: overrides.eliminatedByPlayer || { shared: [] },
    eliminatedItemsByPlayer: overrides.eliminatedItemsByPlayer || { shared: [] },
    historyByPlayer: overrides.historyByPlayer || { shared: [] }
  };
}

assert.equal(SNAPSHOT_GLOBAL_KEY, '__DTF_WHO_TOOK_IT_STATE__');
assert.equal(SNAPSHOT_SCHEMA_VERSION, 1);

// 1. Byte-identical indistinguishability + zero forbidden key leaks across ALL 125 mysteries
const baselineMystery = { suspect: suspects[0], item: items[0] };
const baselineSnapshot = buildWhoTookItSnapshot({
  mode: 'solo',
  roundState: makeRoundState('solo', baselineMystery),
  suspects,
  items,
  questions,
  questionCategory: questions[0].category,
  targetMystery: baselineMystery
});
const baselineJson = JSON.stringify(baselineSnapshot);

assert.equal(baselineSnapshot.schemaVersion, SNAPSHOT_SCHEMA_VERSION);
assert.equal(baselineSnapshot.gameId, 'who-took-it');
assert.equal(baselineSnapshot.readOnly, true);
assert.equal(baselineSnapshot.lifecycle, 'ready');
assert.equal(baselineSnapshot.remainingSuspectCount, 25);
assert.equal(baselineSnapshot.remainingItemCount, 5);
assert.equal(baselineSnapshot.result, null);
assert.equal(baselineSnapshot.latestClue, null);
assert.equal(baselineSnapshot.suspects.length, 25);
assert.equal(baselineSnapshot.items.length, 5);
assert.equal(baselineSnapshot.totalQuestions, questions.length);

for (const suspect of suspects) {
  for (const item of items) {
    const mystery = { suspect, item };
    const snap = buildWhoTookItSnapshot({
      mode: 'solo',
      roundState: makeRoundState('solo', mystery),
      suspects,
      items,
      questions,
      questionCategory: questions[0].category,
      targetMystery: mystery
    });
    assertDeepFrozen(snap);
    const keys = collectKeys(snap);
    for (const forbidden of FORBIDDEN_KEYS) {
      assert.equal(keys.has(forbidden), false, `Unresolved snapshot leaked forbidden key "${forbidden}" for ${suspect.id}/${item.id}`);
    }
    assert.equal(
      JSON.stringify(snap),
      baselineJson,
      `Unresolved snapshot differed when only hidden mystery changed (${suspect.id}/${item.id})`
    );
  }
}

// 2. Strict-mode mutation must throw on top-level and nested structures
const askedQuestion = questions[0];
const mystery = { suspect: suspects[0], item: items[2] };
const askedAnswer = answerQuestion(mystery, askedQuestion);
const clueEntry = {
  question: askedQuestion,
  answer: askedAnswer,
  answerLabel: getQuestionAnswerLabel(askedAnswer),
  player: 'Solo Player'
};
const activeSnapshot = buildWhoTookItSnapshot({
  mode: 'solo',
  roundState: makeRoundState('solo', mystery, {
    eliminatedByPlayer: { shared: [suspects[1].id] },
    eliminatedItemsByPlayer: { shared: [items[0].id] },
    historyByPlayer: { shared: [clueEntry] }
  }),
  suspects,
  items,
  questions,
  selectedSuspectId: suspects[0].id,
  selectedItemId: items[2].id,
  inspectedSuspectId: suspects[3].id,
  accusationOpen: true,
  questionCategory: askedQuestion.category,
  latestClue: clueEntry,
  targetMystery: mystery
});

assertDeepFrozen(activeSnapshot);
assert.equal(activeSnapshot.lifecycle, 'playing');
assert.equal(activeSnapshot.cluesAsked, 1);
assert.equal(activeSnapshot.remainingSuspectCount, 24);
assert.equal(activeSnapshot.remainingItemCount, 4);
assert.equal(activeSnapshot.suspects[1].eliminated, true);
assert.equal(activeSnapshot.items[0].eliminated, true);
assert.equal(activeSnapshot.accusationOpen, true);
assert.equal(activeSnapshot.latestClue.questionId, askedQuestion.id);

assert.throws(() => { activeSnapshot.mode = 'duel'; }, TypeError);
assert.throws(() => { activeSnapshot.eliminatedSuspectIds.push('suspect_999'); }, TypeError);
assert.throws(() => { activeSnapshot.suspects[0].name = 'Tampered'; }, TypeError);
assert.throws(() => { activeSnapshot.suspects[0].publicTags.push('Cheat'); }, TypeError);
assert.throws(() => { activeSnapshot.questionHistory.push({}); }, TypeError);
assert.throws(() => { activeSnapshot.latestClue.answer = !askedAnswer; }, TypeError);

// 3. Duel isolation & mode parity: neither player's hidden mystery leaks into snapshot
const duelSnapA = buildWhoTookItSnapshot({
  mode: 'duel',
  roundState: makeRoundState('duel', {
    'Player 1': { suspect: suspects[0], item: items[0] },
    'Player 2': { suspect: suspects[10], item: items[3] }
  }),
  suspects,
  items,
  questions,
  questionCategory: questions[0].category,
  targetMystery: { suspect: suspects[10], item: items[3] }
});
const duelSnapB = buildWhoTookItSnapshot({
  mode: 'duel',
  roundState: makeRoundState('duel', {
    'Player 1': { suspect: suspects[22], item: items[4] },
    'Player 2': { suspect: suspects[5], item: items[1] }
  }),
  suspects,
  items,
  questions,
  questionCategory: questions[0].category,
  targetMystery: { suspect: suspects[5], item: items[1] }
});
assert.equal(JSON.stringify(duelSnapA), JSON.stringify(duelSnapB), 'Duel mode leaked hidden mystery state');
assert.equal(duelSnapA.activePlayer, 'Player 1');

const sharedSnap = buildWhoTookItSnapshot({
  mode: 'shared',
  roundState: makeRoundState('shared', mystery),
  suspects,
  items,
  questions,
  questionCategory: questions[0].category,
  targetMystery: mystery
});
assert.equal(sharedSnap.mode, 'shared');
assert.equal(sharedSnap.activePlayer, 'Group');

// 4. Resolution state reveals culprit/item ONLY after result is set
const winResult = makeAccusation(mystery, mystery.suspect.id, mystery.item.id);
const winSnap = buildWhoTookItSnapshot({
  mode: 'solo',
  roundState: makeRoundState('solo', mystery, { historyByPlayer: { shared: [clueEntry] } }),
  suspects,
  items,
  questions,
  selectedSuspectId: mystery.suspect.id,
  selectedItemId: mystery.item.id,
  result: winResult,
  targetMystery: mystery
});
assertDeepFrozen(winSnap);
assert.equal(winSnap.lifecycle, 'won');
assert.equal(winSnap.result.win, true);
assert.equal(winSnap.result.revealedSuspectId, mystery.suspect.id);
assert.equal(winSnap.result.revealedItemId, mystery.item.id);
assert.throws(() => { winSnap.result.win = false; }, TypeError);

const lossResult = makeAccusation(mystery, suspects[4].id, items[1].id);
const lossSnap = buildWhoTookItSnapshot({
  mode: 'solo',
  roundState: makeRoundState('solo', mystery),
  suspects,
  items,
  questions,
  selectedSuspectId: suspects[4].id,
  selectedItemId: items[1].id,
  result: lossResult,
  targetMystery: mystery
});
assertDeepFrozen(lossSnap);
assert.equal(lossSnap.lifecycle, 'lost');
assert.equal(lossSnap.result.win, false);
assert.equal(lossSnap.result.revealedSuspectId, mystery.suspect.id);
assert.equal(lossSnap.result.revealedItemId, mystery.item.id);

console.log('Who Took It? state snapshot tests passed: deep freeze, schema v1, mode parity, and zero leakage across 125 mysteries.');
