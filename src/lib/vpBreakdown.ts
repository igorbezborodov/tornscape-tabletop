/**
 * Разбор итоговых Победных Очков по условиям сценария.
 *
 * Отдельная функция нужна для пост-игрового разбора: она объясняет, из чего
 * сложился счёт, не меняя сами правила начисления в `SCENARIOS[id].vp`.
 */
import type { PlayerScenarioStats, ScenarioId } from './scenarios';

export type VpBreakdownPart = {
  label: string;
  points: number;
  /** Очки уже начислены по ходам, в итоговом окне только учитываются. */
  alreadyAwarded?: boolean;
};

const crystalsVp = (crystals: number, per: number, max: number): number =>
  Math.min(max, Math.floor(crystals / per));

const moreLossesVp = (
  own: PlayerScenarioStats,
  opp: PlayerScenarioStats,
  value: number,
): number => {
  if (own.lossesPoints === opp.lossesPoints) return 0;
  return own.lossesPoints > opp.lossesPoints ? value : 0;
};

const add = (
  parts: VpBreakdownPart[],
  label: string,
  points: number,
  alreadyAwarded = false,
): void => {
  if (points === 0) return;
  parts.push({ label, points, ...(alreadyAwarded ? { alreadyAwarded } : {}) });
};

export const scenarioVpBreakdown = (
  scenario: ScenarioId,
  own: PlayerScenarioStats,
  opp: PlayerScenarioStats,
): VpBreakdownPart[] => {
  const parts: VpBreakdownPart[] = [];
  switch (scenario) {
    case 'meetingEngagement':
      add(parts, 'Больше потерь в очках', moreLossesVp(own, opp, 3));
      add(parts, 'Лидер противника уничтожен', !opp.leaderAlive ? 2 : 0);
      add(parts, 'Свой Лидер выжил', own.leaderAlive ? 2 : 0);
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 3));
      break;
    case 'lostRelic':
      add(parts, 'Реликвия под контролем', own.controlledMarkers > 0 ? 4 : 0);
      add(
        parts,
        'Больше Кристаллов Эфира',
        own.crystals === opp.crystals ? 1 : own.crystals > opp.crystals ? 2 : 0,
      );
      add(parts, 'Лидер противника уничтожен', !opp.leaderAlive ? 1 : 0);
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 3));
      break;
    case 'rescue':
      add(parts, 'Пленники под контролем', own.capturedPrisoners * 2);
      add(
        parts,
        'Больше пленников',
        own.capturedPrisoners === opp.capturedPrisoners
          ? 0
          : own.capturedPrisoners > opp.capturedPrisoners
            ? 2
            : 0,
      );
      add(parts, 'Убитые Пленники', -own.prisonersKilled * 2);
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 3));
      break;
    case 'bloodAndFlame':
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 1));
      add(parts, 'Лидер противника уничтожен', !opp.leaderAlive ? 3 : 0);
      add(parts, 'Лейтенант противника уничтожен', own.lieutenantKills * 2);
      add(parts, 'Сержант противника уничтожен', own.sergeantKills);
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 3));
      break;
    case 'cursedArtifact': {
      const placement = [0, 2, 3, 4][own.artifactPlacement] ?? 0;
      add(parts, 'Положение Проклятого Артефакта', placement);
      add(parts, 'Свой Лидер выжил', own.leaderAlive ? 2 : 0);
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 2, 4));
      break;
    }
    case 'otraaksHarvest':
      add(parts, 'Пленники, потерянные противником', opp.prisonersLost * 2);
      add(
        parts,
        'Больше потерянных противником пленников',
        opp.prisonersLost > own.prisonersLost ? 2 : 0,
      );
      add(parts, 'Выжившие союзные пленники', own.alliedPrisonersAlive);
      add(parts, 'У противника не осталось миниатюр', opp.hasSurvivors ? 0 : 2);
      break;
    case 'wildHunt':
      add(parts, 'Цель Охоты противника уничтожена', own.targetKills * 3);
      add(
        parts,
        'Своя Цель Охоты выжила',
        own.huntTargetAssigned && opp.targetKills === 0 ? 2 : 0,
      );
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 2));
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 3));
      break;
    case 'ancientStones': {
      const table = [0, 2, 4, 6, 8];
      add(
        parts,
        'Собранные Камни Древних',
        table[Math.min(4, own.artifacts)] ?? 0,
      );
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 1));
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 4));
      break;
    }
    case 'exodus':
      add(
        parts,
        'Пленники в своей зоне развёртывания',
        own.prisonersInDeployment * 3,
      );
      add(parts, 'Лидер противника уничтожен', !opp.leaderAlive ? 2 : 0);
      add(parts, 'Убитые Пленники', -own.prisonersKilled * 2);
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 3));
      break;
    case 'godsHearUs':
      add(
        parts,
        'Больше Маркеров Веры и Эфира',
        own.faithEtherMarkers === opp.faithEtherMarkers
          ? 0
          : own.faithEtherMarkers > opp.faithEtherMarkers
            ? 3
            : 0,
      );
      add(parts, 'Снятые Эфирные Вихри', Math.min(3, own.whirlwindsRemoved));
      add(
        parts,
        'Больше снятых Вихрей',
        own.whirlwindsRemoved >= opp.whirlwindsRemoved ? 1 : 0,
      );
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 3));
      break;
    case 'embraceOfDeath': {
      const undead =
        Math.max(own.etherUndeadKills, opp.etherUndeadKills) === 0
          ? 0
          : own.etherUndeadKills === opp.etherUndeadKills
            ? 1
            : own.etherUndeadKills > opp.etherUndeadKills
              ? 2
              : 0;
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 3));
      add(parts, 'Уничтоженная Эфирная Нежить', undead);
      add(parts, 'Лидер противника уничтожен', !opp.leaderAlive ? 2 : 0);
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 2, 3));
      break;
    }
    case 'source':
      add(parts, 'Захваченные Эфирные Узлы', own.etherNodesCaptured);
      add(
        parts,
        'Больше захваченных Узлов',
        own.etherNodesCaptured > opp.etherNodesCaptured ? 2 : 0,
      );
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 3));
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 2, 3));
      break;
    case 'domination':
      add(
        parts,
        'Контроль маркеров (концы ходов 2, 4 и 6)',
        own.dominationPoints,
        true,
      );
      add(
        parts,
        'Больше Маркеров Веры и Эфира',
        own.faithEtherMarkers > opp.faithEtherMarkers ? 1 : 0,
      );
      break;
    case 'sabotage':
      add(parts, 'Уничтоженные маркеры противника', own.enemyMarkersDestroyed * 3);
      add(
        parts,
        'Больше разыгранных Карт Богов',
        own.godCardsPlayed > opp.godCardsPlayed ? 1 : 0,
      );
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 3));
      break;
    case 'whirlwindHunter':
      add(parts, 'Захваченные Эфирные Вихри', own.whirlwindsCaptured * 2);
      add(
        parts,
        'Противник не захватил ни одного Вихря',
        opp.whirlwindsCaptured === 0 ? 2 : 0,
      );
      add(
        parts,
        'Больше Кристаллов Эфира',
        own.crystals > opp.crystals ? 1 : 0,
      );
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 1));
      break;
    case 'etherealMaelstrom':
      add(parts, 'Снятые Эфирные Смерчи', (own.maelstromsRemoved ?? 0) * 3);
      add(
        parts,
        'Больше Кристаллов Эфира',
        own.crystals > opp.crystals ? 2 : 0,
      );
      add(parts, 'Лидер противника уничтожен', !opp.leaderAlive ? 3 : 0);
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 2));
      break;
    case 'etherPossession':
      add(parts, 'Потеряна Первая Цель противника', own.firstTargetKills);
      add(parts, 'Потеряна Вторая Цель противника', own.secondTargetKills * 2);
      add(
        parts,
        'Убита Эфирная Нежить из Второй Цели',
        own.possessionUndeadKills * 2,
      );
      add(
        parts,
        'Снято больше Эфирных Вихрей',
        own.whirlwindsRemoved === opp.whirlwindsRemoved
          ? 1
          : own.whirlwindsRemoved > opp.whirlwindsRemoved
            ? 2
            : 0,
      );
      add(
        parts,
        'Больше Маркеров Эфира',
        own.crystals > opp.crystals ? 1 : 0,
      );
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 2, 2));
      break;
    case 'breakthrough':
      add(parts, 'Прорыв в Зону Расстановки противника', own.breakthroughLevel);
      add(parts, 'Больше потерь', moreLossesVp(own, opp, 1));
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 3));
      break;
    case 'etherWells':
      add(
        parts,
        'Кристаллы Эфира, сданные в Колодцы',
        own.wellCrystalsDeposited === opp.wellCrystalsDeposited
          ? 2
          : own.wellCrystalsDeposited > opp.wellCrystalsDeposited
            ? 4
            : 0,
      );
      add(
        parts,
        'Снято больше Эфирных Вихрей',
        own.whirlwindsRemoved === opp.whirlwindsRemoved
          ? 1
          : own.whirlwindsRemoved > opp.whirlwindsRemoved
            ? 2
            : 0,
      );
      add(parts, 'Свой Лидер выжил', own.leaderAlive ? 2 : 0);
      add(
        parts,
        'Больше Маркеров Веры',
        own.faithMarkers > opp.faithMarkers ? 2 : 0,
      );
      break;
    case 'portals':
      add(parts, 'Потерянные Маркеры противника', own.portalMarkersLost * 4);
      add(
        parts,
        'Больше союзников на Порталах',
        own.portalOccupants === opp.portalOccupants
          ? 1
          : own.portalOccupants > opp.portalOccupants
            ? 2
            : 0,
      );
      add(parts, 'Кристаллы Эфира', crystalsVp(own.crystals, 3, 2));
      break;
  }
  return parts;
};
