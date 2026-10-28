import {
  createEmptySelection,
  expandUnitsForBattle,
  type RosterSelection,
} from '../src/lib/rosterRules';
import {
  archiveBattleJournal,
  battleJournalFileBase,
  battleJournalToJson,
  battleJournalToMarkdown,
  loadBattleJournalHistory,
} from '../src/lib/battleJournal';
import { useGameStore } from '../src/store/gameStore';

const store = useGameStore;
const build = (tag: string): RosterSelection => {
  const selection = createEmptySelection(300);
  selection.units.push({
    unitId: `${tag}-0`,
    slug: `${tag}-0`,
    name: `Летописец ${tag}`,
    points: 100,
    limit: 1,
    weight: 0,
    uniqKey: null,
    imageUrl: null,
    cardImageUrl: null,
    cardBackImageUrl: null,
    requires: [],
    quantity: 1,
    optionId: `o-${tag}`,
    health: 10,
    defenseDice: 0,
    moveStep: 3,
    size: 'infantry',
  });
  selection.heroName = `Лидер ${tag}`;
  return selection;
};

store.getState().startGameWithRosters(
  expandUnitsForBattle(build('p1')),
  expandUnitsForBattle(build('p2')),
  { scenario: 'meetingEngagement', hazard: 'flame' },
);
let state = store.getState();
const journal = state.battleJournal;
console.log('journal start', journal.id, journal.players.player1.units.length);
if (!journal.id || journal.id === 'battle-empty') {
  throw new Error('Полный журнал не создан при старте партии');
}
if (journal.scenario !== 'meetingEngagement' || journal.hazard !== 'flame') {
  throw new Error('В журнал не попали сценарий и ландшафт');
}
if (journal.players.player1.units[0]?.name !== 'Летописец p1') {
  throw new Error('В журнал не попал ростер Игрока 1');
}
if (journal.players.player2.units[0]?.name !== 'Летописец p2') {
  throw new Error('В журнал не попал ростер Игрока 2');
}

store.getState().finishMatch();
state = store.getState();
if (!state.battleJournal.finishedAt) {
  throw new Error('В журнале нет времени завершения партии');
}
if (!state.battleJournal.score) {
  throw new Error('В журнале нет итогового счёта');
}
if (state.battleJournal.entries.length === 0) {
  throw new Error('В полном журнале нет записей');
}
if (!state.battleJournal.entries.every(entry => entry.turn >= 1 && entry.phase)) {
  throw new Error('Записи журнала без хода или фазы');
}
const json = battleJournalToJson(state.battleJournal);
const markdown = battleJournalToMarkdown(state.battleJournal);
if (
  !json.includes('Летописец p1') ||
  !markdown.includes('## Ростер') ||
  !markdown.includes('## Журнал') ||
  !markdown.includes('Счёт:')
) {
  throw new Error('Экспорт журнала не содержит ростер, записи или счёт');
}

// История сохраняется в localStorage (в тестовом окружении подменяем storage).
const memory = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: key => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
  removeItem: key => memory.delete(key),
  clear: () => memory.clear(),
  key: index => [...memory.keys()][index] ?? null,
  length: memory.size,
} as Storage;
archiveBattleJournal(state.battleJournal);
archiveBattleJournal(state.battleJournal);
const history = loadBattleJournalHistory();
console.log('journal history', history.length);
if (history.length !== 1 || history[0]?.id !== state.battleJournal.id) {
  throw new Error('История партии не сохранилась или задвоилась');
}

const base = battleJournalFileBase(state.battleJournal);
if (
  !base.startsWith('Tornscape_battle_') ||
  !base.includes('meetingEngagement') ||
  !base.includes('flame') ||
  !base.includes('Летописец_p1_vs_Летописец_p2')
) {
  throw new Error(`Неверное типизированное имя лога: ${base}`);
}

console.log('OK battle journal');
