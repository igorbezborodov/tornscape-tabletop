import type { BattleJournal } from '../src/lib/battleJournal';
import {
  battleReviewToJson,
  battleReviewToMarkdown,
  buildBattleReview,
} from '../src/lib/battleReview';

const startedAt = 1_700_000_000_000;
const journal = {
  version: 2,
  id: 'review-test',
  startedAt,
  finishedAt: startedAt + 120_000,
  scenario: 'meetingEngagement',
  hazard: 'none',
  players: {
    player1: {
      units: [
        { id: 'p1-leader', name: 'Лидер 1', points: 120, size: 'infantry', isLeader: true, equipment: [] },
        { id: 'p1-soldier', name: 'Боец 1', points: 80, size: 'infantry', equipment: [] },
      ],
      godCards: [],
    },
    player2: {
      units: [
        { id: 'p2-leader', name: 'Лидер 2', points: 120, size: 'infantry', isLeader: true, equipment: [] },
      ],
      godCards: [],
    },
  },
  entries: [],
  events: [
    {
      id: 'e1',
      timestamp: startedAt + 10_000,
      turn: 2,
      phase: 'activation',
      type: 'attack',
      actor: { id: 'p1-leader', name: 'Лидер 1', player: 'player1' },
      target: { id: 'p2-leader', name: 'Лидер 2', player: 'player2' },
      action: { id: 'shot', name: 'Меткий выстрел' },
      amount: 7,
    },
    {
      id: 'e2',
      timestamp: startedAt + 20_000,
      turn: 2,
      phase: 'activation',
      type: 'death',
      actor: { id: 'p1-leader', name: 'Лидер 1', player: 'player1' },
      target: { id: 'p2-leader', name: 'Лидер 2', player: 'player2' },
    },
    {
      id: 'e3',
      timestamp: startedAt + 30_000,
      turn: 3,
      phase: 'activation',
      player: 'player2',
      type: 'god_card',
      action: { id: 'card', name: 'Гнев' },
    },
    {
      id: 'e4',
      timestamp: startedAt + 40_000,
      turn: 3,
      phase: 'activation',
      type: 'agent_decision',
      data: { promptKind: 'actionSelect' },
    },
    {
      id: 'e5',
      timestamp: startedAt + 50_000,
      turn: 2,
      phase: 'endOfTurn',
      type: 'vp',
      player: 'player1',
      amount: 3,
      data: { kind: 'during_game', label: 'Доминация: контроль маркеров' },
    },
  ],
  score: { player1: 7, player2: 2, winner: 'player1' },
} as unknown as BattleJournal;

const review = buildBattleReview(journal);
const leader1 = review.units.find(unit => unit.id === 'p1-leader');
const leader2 = review.units.find(unit => unit.id === 'p2-leader');
if (!leader1 || leader1.damageDealt !== 7 || leader1.kills !== 1) {
  throw new Error('Разбор не учёл урон/убийство атакующего');
}
if (!leader2 || !leader2.died || leader2.damageTaken !== 7) {
  throw new Error('Разбор не учёл гибель цели');
}
if (review.decisionCount !== 1 || review.godCardsPlayed !== 1) {
  throw new Error('Разбор не учёл решения/Карты Богов');
}
if (!review.summary.some(line => line.includes('Победитель'))) {
  throw new Error('В разборе нет итога партии');
}
if (
  !review.vpAwards.some(
    award =>
      award.kind === 'during_game' &&
      award.player === 'player1' &&
      award.amount === 3,
  )
) {
  throw new Error('Разбор не показал начисление ПО по ходу');
}
if (!review.vpAwards.some(award => award.kind === 'final')) {
  throw new Error('Разбор не показал итоговый подсчёт ПО');
}
const markdown = battleReviewToMarkdown(review);
if (
  !markdown.includes('Лидер 1') ||
  !markdown.includes('Ключевые моменты') ||
  !markdown.includes('Победные очки') ||
  !markdown.includes('Доминация: контроль маркеров')
) {
  throw new Error('Markdown-отчёт не содержит таблицу/моменты/ПО');
}
const json = JSON.parse(battleReviewToJson(review));
if (json.score.winner !== 'player1') {
  throw new Error('JSON-отчёт потерял победителя');
}

console.log('OK: пост-игровой разбор и экспорт');
