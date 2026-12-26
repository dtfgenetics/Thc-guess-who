export const SNAPSHOT_SCHEMA_VERSION = 1;
export const SNAPSHOT_GLOBAL_KEY = '__DTF_WHO_TOOK_IT_STATE__';

export function deepFreeze(value, seen = new WeakSet()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return value;
  seen.add(value);

  for (const key of Object.keys(value)) {
    deepFreeze(value[key], seen);
  }
  return Object.freeze(value);
}

function resolveLifecycle({ result, questionHistory, eliminatedIds, eliminatedItemIds }) {
  if (result) return result.win ? 'won' : 'lost';
  if (questionHistory.length > 0 || eliminatedIds.length > 0 || eliminatedItemIds.length > 0) {
    return 'playing';
  }
  return 'ready';
}

function sanitizeClue(entry) {
  if (!entry || !entry.question) return null;
  return {
    questionId: entry.question.id,
    target: entry.question.target,
    category: entry.question.category,
    text: entry.question.text,
    answer: Boolean(entry.answer),
    answerLabel: String(entry.answerLabel || (entry.answer ? 'Yes' : 'No')),
    player: String(entry.player || '')
  };
}

/**
 * Builds a strictly read-only, deeply frozen snapshot of public player-visible
 * game state. Hidden mysteries, culprit/item identities, and internal suspect/item
 * trait maps are intentionally excluded until a round has been formally resolved.
 */
export function buildWhoTookItSnapshot({
  mode,
  roundState,
  suspects,
  items,
  questions,
  selectedSuspectId = '',
  selectedItemId = '',
  inspectedSuspectId = '',
  accusationOpen = false,
  questionCategory = '',
  latestClue = null,
  result = null,
  targetMystery = null
}) {
  const stateKey = roundState.mode === 'duel' ? roundState.activePlayer : 'shared';
  const eliminatedIds = [...(roundState.eliminatedByPlayer?.[stateKey] || [])];
  const eliminatedItemIds = [...(roundState.eliminatedItemsByPlayer?.[stateKey] || [])];
  const eliminatedSet = new Set(eliminatedIds);
  const eliminatedItemSet = new Set(eliminatedItemIds);
  const rawHistory = roundState.historyByPlayer?.[stateKey] || [];
  const questionHistory = rawHistory.map(sanitizeClue).filter(Boolean);
  const usedQuestionIds = [...new Set(questionHistory.map((entry) => entry.questionId))];

  const publicSuspects = suspects.map((suspect) => ({
    id: suspect.id,
    coord: suspect.coord,
    name: suspect.name,
    primaryLane: suspect.primaryLane,
    quote: suspect.quote,
    publicTags: [...(suspect.publicTags || [])],
    eliminated: eliminatedSet.has(suspect.id)
  }));

  const publicItems = items.map((item) => ({
    id: item.id,
    name: item.name,
    flavorLine: item.flavorLine,
    eliminated: eliminatedItemSet.has(item.id)
  }));

  const remainingSuspectCount = publicSuspects.filter((entry) => !entry.eliminated).length;
  const remainingItemCount = publicItems.filter((entry) => !entry.eliminated).length;
  const lifecycle = resolveLifecycle({
    result,
    questionHistory,
    eliminatedIds,
    eliminatedItemIds
  });

  // Only reveal the true culprit and missing item after the player locks an
  // accusation and the round is resolved.
  const safeResult = result
    ? {
        win: Boolean(result.win),
        suspectCorrect: Boolean(result.suspectCorrect),
        itemCorrect: Boolean(result.itemCorrect),
        accusedSuspectId: selectedSuspectId || null,
        accusedItemId: selectedItemId || null,
        revealedSuspectId: targetMystery?.suspect?.id || null,
        revealedSuspectName: targetMystery?.suspect?.name || null,
        revealedItemId: targetMystery?.item?.id || null,
        revealedItemName: targetMystery?.item?.name || null
      }
    : null;

  return deepFreeze({
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    gameId: 'who-took-it',
    readOnly: true,
    lifecycle,
    mode,
    activePlayer: roundState.activePlayer,
    cluesAsked: questionHistory.length,
    totalQuestions: questions.length,
    remainingSuspectCount,
    remainingItemCount,
    eliminatedSuspectIds: eliminatedIds,
    eliminatedItemIds,
    selectedSuspectId: selectedSuspectId || null,
    selectedItemId: selectedItemId || null,
    inspectedSuspectId: inspectedSuspectId || null,
    accusationOpen: Boolean(accusationOpen),
    questionCategory: questionCategory || null,
    usedQuestionIds,
    latestClue: sanitizeClue(latestClue),
    questionHistory,
    suspects: publicSuspects,
    items: publicItems,
    result: safeResult
  });
}

export function publishWhoTookItSnapshot(snapshot) {
  if (typeof window === 'undefined') return snapshot;
  Object.defineProperty(window, SNAPSHOT_GLOBAL_KEY, {
    configurable: true,
    enumerable: true,
    writable: false,
    value: snapshot
  });
  return snapshot;
}

export function clearWhoTookItSnapshot() {
  if (typeof window === 'undefined') return;
  try {
    delete window[SNAPSHOT_GLOBAL_KEY];
  } catch {
    // Ignore non-configurable host environments.
  }
}
