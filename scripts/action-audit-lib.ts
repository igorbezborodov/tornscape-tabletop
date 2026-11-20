/**
 * Прогон всех карточных Действий (kind=action) через selectAction:
 * проверяет, что ни одно не упирается в fallback «пока не поддерживается».
 * Используется диагностическим скриптом и smoke-тестом.
 */
import fs from 'node:fs';
import { useGameStore } from '../src/store/gameStore';
import {
  cardActionToTile,
  type RosterUnitAction,
} from '../src/lib/rosterRules';
import type { ActionTile, RosterUnitInput } from '../src/types/game';

type CardAction = RosterUnitAction & {
  cardSlug: string;
  cardName: string;
  cardSize?: string;
};

export type ActionAuditHit = {
  name: string;
  card: string;
  kind: string;
  text: string;
};

export type ActionAuditError = {
  name: string;
  card: string;
  error: string;
};

export type ActionAuditResult = {
  total: number;
  handled: number;
  hits: ActionAuditHit[];
  errors: ActionAuditError[];
};

const dummy = (id: string): RosterUnitInput => ({
  id,
  slug: id,
  name: id,
  factionSlug: 'test',
  size: 'infantry',
  maxHp: 8,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [],
  points: 10,
});

const unitFor = (action: CardAction, tile: ActionTile): RosterUnitInput => ({
  id: `audit-unit-${action.cardSlug}`,
  slug: action.cardSlug,
  name: action.cardName,
  factionSlug: 'test',
  size: (action.cardSize as RosterUnitInput['size']) ?? 'infantry',
  maxHp: 8,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [tile],
  cardActions: true,
  keywords: [],
  abilities: [],
  points: 10,
});

const collectActions = (): CardAction[] => {
  const files = ['data/unit-cards.json', 'data/hero-cards.json'];
  const actions = new Map<string, CardAction>();
  for (const file of files) {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      units: Array<{
        slug: string;
        name: string;
        size?: string;
        actions?: Array<Omit<RosterUnitAction, 'id'>>;
      }>;
    };
    for (const card of data.units) {
      for (const [index, action] of (card.actions ?? []).entries()) {
        if (action.kind !== 'action') continue;
        const key = `${action.name}|${action.kind}`;
        if (actions.has(key)) continue;
        actions.set(key, {
          ...action,
          id: `audit-${card.slug}-${index}`,
          cardSlug: card.slug,
          cardName: card.name,
          cardSize: card.size,
        });
      }
    }
  }
  return [...actions.values()];
};

export const auditCardActions = (): ActionAuditResult => {
  const hits: ActionAuditHit[] = [];
  const errors: ActionAuditError[] = [];
  let handled = 0;
  const entries = collectActions();

  entries.forEach(action => {
    const tile = cardActionToTile(action);
    const rosterUnit = unitFor(action, tile);
    try {
      useGameStore.getState().startGameWithRosters(
        [rosterUnit],
        [dummy('audit-enemy')],
        { scenario: 'meetingEngagement', hazard: 'none' },
      );
      const base = useGameStore.getState();
      const active = base.units.find(unit => unit.player === 'player1');
      if (!active) {
        errors.push({
          name: action.name,
          card: action.cardSlug,
          error: 'нет юнита',
        });
        return;
      }
      const unitTile = active.attackTiles.find(
        item => item.name === action.name,
      );
      if (!unitTile) {
        errors.push({
          name: action.name,
          card: action.cardSlug,
          error: 'нет плитки',
        });
        return;
      }
      useGameStore.setState({
        ...base,
        units: base.units.map(unit => ({
          ...unit,
          deployed: true,
          reserve: false,
          hp: unit.maxHp,
          timeMarkers: 10,
          stateMarkers: [],
          statuses: [],
        })),
        setupStage: 'complete',
        phase: 'activation',
        currentPlayer: 'player1',
        activeUnitId: active.id,
        activation: {
          unitId: active.id,
          owner: 'player1',
          controller: 'player1',
          usage: { actionIds: [], attackUsed: false, timeSpent: 0 },
          selectedActionId: null,
          reachable: [],
          targetIds: [],
          hazardsTriggered: [],
          selectedTargetId: null,
          counterOptions: [],
          pendingCounters: [],
          startPosition: active.position,
          startOrientation: 0,
        } as never,
        faithByDomain: {
          player1: { torgvar: 20, otraaks: 20, rouna: 20, noktiis: 20 },
          player2: { torgvar: 0, otraaks: 0, rouna: 0, noktiis: 0 },
        },
        faithMarkers: { player1: 20, player2: 0 },
        crystals: { player1: 20, player2: 0 },
        selectionStack: [],
        pendingAbilityChoice: null,
        pendingWhirlwindDomain: null,
        pendingAttack: null,
        pendingAttackStage: null,
        pendingStep11: null,
        godReactionWindow: null,
        logs: [],
        matchFinished: false,
      } as never);
      useGameStore.getState().selectAction(unitTile.id);
      const after = useGameStore.getState();
      const fallback = after.logs.find(entry =>
        /пока не поддерживается в прототипе/.test(entry.text),
      );
      if (fallback) {
        hits.push({
          name: action.name,
          card: action.cardSlug,
          kind: action.kind,
          text: [action.text, ...action.properties]
            .filter(Boolean)
            .join(' · '),
        });
      } else {
        handled += 1;
      }
    } catch (error) {
      errors.push({
        name: action.name,
        card: action.cardSlug,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  return { total: entries.length, handled, hits, errors };
};
