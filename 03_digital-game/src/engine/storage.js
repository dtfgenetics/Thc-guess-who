const STORAGE_KEY = 'who-took-it:digital-game:v1';
const SCHEMA_VERSION = 1;
const ALLOWED_MODES = new Set(['solo', 'shared', 'duel']);
const DUEL_PLAYERS = ['Player 1', 'Player 2'];
const ACTIVE_PLAYER_BY_MODE = {
  solo: 'Solo Player',
  shared: 'Group'
};

export function loadSavedGame() {
  if (!canUseStorage()) return null;

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!isValidSavedSession(parsed)) {
      clearSavedGame();
      return null;
    }

    return parsed;
  } catch (error) {
    console.warn('Unable to load saved Who Took It? game.', error);
    clearSavedGame();
    return null;
  }
}

export function saveGame(session) {
  if (!canUseStorage() || !isValidSessionPayload(session)) return;

  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        savedAt: new Date().toISOString(),
        ...session
      })
    );
  } catch (error) {
    console.warn('Unable to save Who Took It? game.', error);
  }
}

export function clearSavedGame() {
  if (!canUseStorage()) return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.warn('Unable to clear saved Who Took It? game.', error);
  }
}

export function isValidSavedSession(session) {
  if (!session || typeof session !== 'object') return false;
  if (session.schemaVersion !== SCHEMA_VERSION) return false;
  return isValidSessionPayload(session);
}

function isValidSessionPayload(session) {
  if (!session || typeof session !== 'object') return false;
  if (!ALLOWED_MODES.has(session.mode)) return false;
  if (session.result != null && (!isPlainObject(session.result) ||
    !['win', 'suspectCorrect', 'itemCorrect'].every(key => typeof session.result[key] === 'boolean') ||
    session.result.win !== (session.result.suspectCorrect && session.result.itemCorrect))) return false;
  if (session.latestClue != null && !isHistory([session.latestClue], session.latestClue.player)) return false;
  for (const key of ['selectedSuspectId', 'selectedItemId']) {
    if (session[key] != null && typeof session[key] !== 'string') return false;
  }
  if (!isPlainObject(session.roundState)) return false;
  if (session.roundState.mode !== session.mode) return false;
  if (!isPlainObject(session.roundState.mysteries)) return false;
  if (!isPlainObject(session.roundState.eliminatedByPlayer)) return false;
  if (!isPlainObject(session.roundState.eliminatedItemsByPlayer)) return false;
  if (!isPlainObject(session.roundState.historyByPlayer)) return false;

  if (session.mode === 'duel') {
    if (!DUEL_PLAYERS.includes(session.roundState.activePlayer)) return false;
    return DUEL_PLAYERS.every((player) =>
      isMystery(session.roundState.mysteries[player]) &&
      isIdList(session.roundState.eliminatedByPlayer[player]) &&
      isIdList(session.roundState.eliminatedItemsByPlayer[player]) &&
      isHistory(session.roundState.historyByPlayer[player], player)
    );
  }

  if (session.roundState.activePlayer !== ACTIVE_PLAYER_BY_MODE[session.mode]) return false;
  return (
    isMystery(session.roundState.mysteries.shared) &&
    isIdList(session.roundState.eliminatedByPlayer.shared) &&
    isIdList(session.roundState.eliminatedItemsByPlayer.shared) &&
    isHistory(session.roundState.historyByPlayer.shared, session.roundState.activePlayer)
  );
}

function isMystery(mystery) {
  return isEntity(mystery?.suspect) && isEntity(mystery?.item);
}

function isEntity(entity) {
  return isPlainObject(entity) && isId(entity.id) &&
    typeof entity.name === 'string' && isPlainObject(entity.traits) &&
    Object.values(entity.traits).every(value => typeof value === 'boolean');
}

function isId(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIdList(value) {
  return Array.isArray(value) && value.every(isId) && new Set(value).size === value.length;
}

function isHistory(value, player) {
  return Array.isArray(value) && value.every(entry =>
    isPlainObject(entry) && isPlainObject(entry.question) &&
    isId(entry.question.id) && typeof entry.question.text === 'string' &&
    typeof entry.question.category === 'string' &&
    typeof entry.answer === 'boolean' &&
    entry.answerLabel === (entry.answer ? 'Yes' : 'No') &&
    entry.player === player
  ) && new Set(value.map(entry => entry.question.id)).size === value.length;
}

function isPlainObject(value) {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function canUseStorage() {
  if (typeof window === 'undefined') return false;
  try {
    return typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}
