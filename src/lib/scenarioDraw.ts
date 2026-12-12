import { ETHEREAL_PHENOMENA, shuffleEtherealDeck, type EtherealPhenomenonSlug } from './etherealPhenomena';
import type { ScenarioId } from './scenarios';

// Глава «Сценарии», таблица «Случайный Сценарий». Номера 17–20 в ней отсутствуют.
export const SCENARIO_BY_CARD: Record<EtherealPhenomenonSlug, ScenarioId> = {
  air_circulation: 'meetingEngagement',
  mirror_of_fates: 'lostRelic',
  hands_of_protection: 'rescue',
  wandering_fire: 'bloodAndFlame',
  flow_of_chaos: 'cursedArtifact',
  brazier: 'otraaksHarvest',
  dance_of_thorns: 'wildHunt',
  earth_bonds: 'ancientStones',
  maze: 'exodus',
  pool_of_time: 'godsHearUs',
  destructive_fog: 'embraceOfDeath',
  source: 'source',
  portal: 'domination',
  crystal_doppelganger: 'sabotage',
  web_of_lightning: 'whirlwindHunter',
  ethereal_tornado: 'etherealMaelstrom',
};

export function drawScenario(random = Math.random) {
  const [card] = shuffleEtherealDeck(undefined, random);
  return { scenario: SCENARIO_BY_CARD[card], cardName: ETHEREAL_PHENOMENA[card].name };
}
