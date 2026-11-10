import type { BattleJournal } from './battleJournal';
import type { PlayerId } from '../types/game';
import { scenarioVpBreakdown } from './vpBreakdown';

export type BattleReviewUnit = {
  id: string;
  name: string;
  player: PlayerId;
  points: number;
  isLeader: boolean;
  damageDealt: number;
  damageTaken: number;
  kills: number;
  died: boolean;
  reactions: number;
};

export type BattleReviewMoment = {
  turn: number;
  phase: string;
  type: string;
  text: string;
};

export type BattleReviewVpPart = {
  label: string;
  points: number;
  /** Очки уже начислены по ходам (Доминация), в итоге только учитываются. */
  alreadyAwarded?: boolean;
};

export type BattleReviewVpAward = {
  player: PlayerId;
  amount: number;
  turn: number;
  phase: string;
  kind: 'during_game' | 'final';
  label: string;
  parts: BattleReviewVpPart[];
};

export type BattleReview = {
  generatedAt: number;
  scenario: string;
  hazard: string;
  winner: string;
  score: { player1: number; player2: number; winner: string };
  startedAt: number;
  finishedAt: number | null;
  durationMs: number;
  units: BattleReviewUnit[];
  moments: BattleReviewMoment[];
  vpAwards: BattleReviewVpAward[];
  summary: string[];
  decisionCount: number;
  godCardsPlayed: number;
};

const unitKey = (value: { id?: string; name?: string } | undefined): string =>
  value?.id ?? value?.name ?? '';

/**
 * Готовит читаемый разбор завершённой партии из battleJournal.
 * Не зависит от UI и стора: подходит и для экспорта, и для будущего тренера.
 */
export const buildBattleReview = (journal: BattleJournal): BattleReview => {
  const units = new Map<string, BattleReviewUnit>();
  for (const player of ['player1', 'player2'] as const) {
    for (const unit of journal.players[player]?.units ?? []) {
      units.set(unit.id, {
        id: unit.id,
        name: unit.name,
        player,
        points: unit.points,
        isLeader: Boolean(unit.isLeader),
        damageDealt: 0,
        damageTaken: 0,
        kills: 0,
        died: false,
        reactions: 0,
      });
    }
  }

  const unitFor = (
    ref: { id?: string; name?: string; player?: PlayerId } | undefined,
  ): BattleReviewUnit | undefined => {
    if (!ref) return undefined;
    const direct = units.get(unitKey(ref));
    if (direct) return direct;
    return [...units.values()].find(unit => unit.name === ref.name);
  };

  const moments: BattleReviewMoment[] = [];
  const vpAwards: BattleReviewVpAward[] = [];
  const finalVpPlayers = new Set<PlayerId>();
  let decisionCount = 0;
  let godCardsPlayed = 0;

  for (const event of journal.events ?? []) {
    const actor = unitFor(event.actor);
    const target = unitFor(event.target);
    const data = event.data ?? {};
    if (event.type === 'vp') {
      const player: PlayerId =
        event.player === 'player2' ? 'player2' : 'player1';
      const kind: BattleReviewVpAward['kind'] =
        data.kind === 'final' ? 'final' : 'during_game';
      const parts = Array.isArray(data.parts)
        ? data.parts
            .map(part => {
              const record = part as Record<string, unknown>;
              return {
                label: String(record.label ?? 'Победные очки'),
                points: Number(record.points ?? 0),
                ...(record.alreadyAwarded
                  ? { alreadyAwarded: true }
                  : {}),
              } satisfies BattleReviewVpPart;
            })
            .filter(part => Number.isFinite(part.points))
        : [];
      vpAwards.push({
        player,
        amount: Number(event.amount ?? 0),
        turn: event.turn,
        phase: event.phase,
        kind,
        label: String(
          data.label ??
            (kind === 'final'
              ? 'Итоговый подсчёт по сценарию'
              : 'Победные очки'),
        ),
        parts,
      });
      if (kind === 'final') finalVpPlayers.add(player);
    }
    if (event.type === 'attack') {
      const damage = Math.max(
        0,
        Number(
          event.amount ??
            (typeof data.damage === 'number' ? data.damage : 0),
        ),
      );
      if (actor) actor.damageDealt += damage;
      if (target) target.damageTaken += damage;
      if (damage >= 6) {
        moments.push({
          turn: event.turn,
          phase: event.phase,
          type: event.type,
          text:
            `«${actor?.name ?? 'Атакующий'}» наносит «${target?.name ?? 'цели'}» ` +
            `${damage} урона (${event.action?.name ?? 'атака'}).`,
        });
      }
    }
    if (event.type === 'death') {
      if (target) {
        target.died = true;
        if (actor) actor.kills += 1;
        moments.push({
          turn: event.turn,
          phase: event.phase,
          type: event.type,
          text:
            `«${target.name}»${target.isLeader ? ' (Лидер)' : ''} погибает` +
            (actor ? ` от «${actor.name}».` : '.'),
        });
      }
    }
    if (event.type === 'reaction' && (actor ?? target)) {
      const reactor = actor ?? target;
      if (reactor) reactor.reactions += 1;
    }
    if (event.type === 'god_card') {
      godCardsPlayed += 1;
      moments.push({
        turn: event.turn,
        phase: event.phase,
        type: event.type,
        text:
          `«${event.player === 'player2' ? 'Игрок 2' : 'Игрок 1'}» разыгрывает ` +
          `«${event.action?.name ?? String(data.name ?? 'Карту Бога')}».`,
      });
    }
    if (event.type === 'agent_decision') decisionCount += 1;
  }

  // Старые журналы не содержали событий ПО: показываем хотя бы итоговый
  // подсчёт по сценарию, разложенный на условия.
  if (!vpAwards.some(award => award.kind === 'during_game')) {
    // Доминация начисляет ПО в конце ходов 2/4/6 и пишет это в журнал.
    const domination = /Доминация, конец хода (\d+): Игрок 1 \+(\d+) ПО, Игрок 2 \+(\d+) ПО/;
    for (const entry of journal.entries ?? []) {
      const match = domination.exec(entry.text);
      if (!match) continue;
      const turn = Number(match[1]);
      const player1 = Number(match[2]);
      const player2 = Number(match[3]);
      for (const [player, amount] of [
        ['player1', player1],
        ['player2', player2],
      ] as const) {
        if (amount <= 0) continue;
        vpAwards.push({
          player,
          amount,
          turn,
          phase: entry.phase,
          kind: 'during_game',
          label: `Доминация: контроль маркеров в конце хода ${turn}`,
          parts: [],
        });
      }
    }
  }
  if (journal.score) {
    const lastTurn = (journal.entries ?? []).reduce(
      (max, entry) => Math.max(max, entry.turn),
      0,
    );
    for (const player of ['player1', 'player2'] as PlayerId[]) {
      if (finalVpPlayers.has(player)) continue;
      const other: PlayerId = player === 'player1' ? 'player2' : 'player1';
      const ownStats = journal.stats?.[player];
      const oppStats = journal.stats?.[other];
      const parts =
        ownStats && oppStats
          ? scenarioVpBreakdown(journal.scenario, ownStats, oppStats)
          : [];
      vpAwards.push({
        player,
        amount: journal.score[player],
        turn: lastTurn,
        phase: 'Подсчёт VP',
        kind: 'final',
        label: 'Итоговый подсчёт по сценарию',
        parts,
      });
    }
  }

  const score = journal.score ?? {
    player1: 0,
    player2: 0,
    winner: 'draw',
  };
  const finishedAt = journal.finishedAt ?? null;
  const unitList = [...units.values()].sort(
    (a, b) =>
      b.damageDealt - a.damageDealt ||
      a.name.localeCompare(b.name, 'ru'),
  );
  const best = unitList[0];
  const leaders = unitList.filter(unit => unit.isLeader);
  const summary: string[] = [
    `Победитель: ${
      score.winner === 'draw'
        ? 'ничья'
        : score.winner === 'player2'
          ? 'Игрок 2'
          : 'Игрок 1'
    } (${score.player1}:${score.player2}).`,
  ];
  if (best && best.damageDealt > 0) {
    summary.push(
      `Наибольший урон: «${best.name}» — ${best.damageDealt}.`,
    );
  }
  for (const leader of leaders) {
    summary.push(
      `Лидер «${leader.name}» ${leader.died ? 'погиб' : 'выжил'}; ` +
        `урон ${leader.damageDealt} нанесён, ${leader.damageTaken} получен.`,
    );
  }
  if (moments.length === 0) {
    summary.push('Ключевых событий в журнале не зафиксировано.');
  }

  return {
    generatedAt: Date.now(),
    scenario: journal.scenario,
    hazard: journal.hazard,
    winner: score.winner,
    score: {
      player1: score.player1,
      player2: score.player2,
      winner: score.winner,
    },
    startedAt: journal.startedAt,
    finishedAt,
    durationMs: finishedAt
      ? Math.max(0, finishedAt - journal.startedAt)
      : 0,
    units: unitList,
    moments,
    vpAwards,
    summary,
    decisionCount,
    godCardsPlayed,
  };
};

const durationLabel = (ms: number): string => {
  const minutes = Math.floor(ms / 60_000);
  return minutes > 0 ? `${minutes} мин` : 'меньше минуты';
};

const signedPoints = (points: number): string =>
  points > 0 ? `+${points}` : `${points}`;

const playerLabel = (player: PlayerId): string =>
  player === 'player2' ? 'Игрок 2' : 'Игрок 1';

export const battleReviewToMarkdown = (review: BattleReview): string => {
  const lines: string[] = [
    '# Разбор партии Tornscape',
    '',
    `- Сценарий: ${review.scenario}`,
    `- Ландшафт: ${review.hazard}`,
    `- Счёт: ${review.score.player1}:${review.score.player2}`,
    `- Победитель: ${
      review.winner === 'draw'
        ? 'ничья'
        : review.winner === 'player2'
          ? 'Игрок 2'
          : 'Игрок 1'
    }`,
    `- Длительность: ${durationLabel(review.durationMs)}`,
    `- Решений агента: ${review.decisionCount}`,
    `- Карт Богов разыграно: ${review.godCardsPlayed}`,
    '',
    '## Итоги',
    '',
    ...review.summary.map(line => `- ${line}`),
    '',
    '## Миниатюры',
    '',
    '| Миниатюра | Игрок | Урон нанесён | Урон получен | Убийства | Судьба |',
    '| --- | --- | ---: | ---: | ---: | --- |',
    ...review.units.map(
      unit =>
        `| ${unit.name} | ${unit.player === 'player2' ? 'Игрок 2' : 'Игрок 1'} | ` +
        `${unit.damageDealt} | ${unit.damageTaken} | ${unit.kills} | ` +
        `${unit.died ? 'погиб' : 'выжил'} |`,
    ),
    '',
    '## Победные очки',
    '',
    ...(review.vpAwards.length > 0
      ? review.vpAwards.flatMap(award => [
          `- Ход ${award.turn}, ${award.phase}: ${playerLabel(award.player)} — ` +
            `${signedPoints(award.amount)} ПО` +
            `${award.kind === 'final' ? ' (итог)' : ''} — ${award.label}`,
          ...award.parts.map(
            part =>
              `  - ${part.label}: ${signedPoints(part.points)}` +
              `${part.alreadyAwarded ? ' (учтено по ходам)' : ''}`,
          ),
        ])
      : ['- Нет данных о начислении Победных Очков.']),
    '',
    '## Ключевые моменты',
    '',
    ...(review.moments.length > 0
      ? review.moments.map(
          moment => `- Ход ${moment.turn}, ${moment.phase}: ${moment.text}`,
        )
      : ['- Нет записанных ключевых моментов.']),
    '',
  ];
  return lines.join('\n');
};

export const battleReviewToJson = (review: BattleReview): string =>
  JSON.stringify(review, null, 2);
