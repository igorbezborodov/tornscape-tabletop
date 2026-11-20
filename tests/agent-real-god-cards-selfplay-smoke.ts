/**
 * Self-play на настоящих Картах Богов: партии не должны зависать на окнах
 * (подтверждение атаки, приоритет цели карты, недоступная цель).
 */
import { readFileSync } from 'node:fs';
import { AgentRunner } from '../src/agent/runner';
import { createSeededRandom } from '../src/agent/policy/random';
import { useGameStore } from '../src/store/gameStore';
import { SCENARIO_LIST } from '../src/lib/scenarios';
import type { HazardTerrainChoice } from '../src/lib/setup';
import type {
  GodCardInput,
  RosterUnitInput,
} from '../src/types/game';

const melee = {
  id: 'selfplay-melee',
  name: 'Атака ближнего боя',
  kind: 'meleeAttack' as const,
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical' as const,
  pool: { attack: 2, agility: 0, mastery: 0 },
};
const unit = (
  id: string,
  name: string,
  isLeader: boolean,
): RosterUnitInput => ({
  id,
  name,
  factionSlug: id.startsWith('p1') ? 'selfplay-p1' : 'selfplay-p2',
  size: 'infantry',
  maxHp: 10,
  movement: 3,
  runMovement: 6,
  canStep: true,
  canRun: true,
  defensePool: { defense: 1, agility: 0 },
  attackTiles: [melee],
  points: isLeader ? 120 : 80,
  isLeader,
  keywords: [],
  abilities: [],
  equipment: [],
});
const roster = (tag: string): RosterUnitInput[] => [
  unit(`${tag}-leader`, `Лидер ${tag}`, true),
  unit(`${tag}-soldier`, `Боец ${tag}`, false),
];

const spellCatalog = JSON.parse(
  readFileSync('data/option-cards.json', 'utf8'),
) as Array<GodCardInput & { kind: string }>;
const spellBySlug = new Map(
  spellCatalog
    .filter(card => card.kind === 'spell')
    .map(card => [card.slug, card]),
);
const realDeck = [
  'lightning',
  'will_of_light',
  'strengthen_the_armor',
  'interference',
  'counterattack',
  'shield_of_fire',
  'flesh_into_light',
  'shackles_of_light',
  'agility',
  'champion_of_death',
  'return',
  'providence',
  'word_of_war',
  'spoilage',
  'flaming_earth',
  'punishment',
]
  .map(slug => spellBySlug.get(slug))
  .filter((card): card is GodCardInput => Boolean(card));
const spellPool = [...spellBySlug.values()];

const cases: Array<{
  seed: number;
  scenario: string;
  hazard: HazardTerrainChoice;
  allSpells?: boolean;
  randomDeck?: boolean;
}> = [
  { seed: 3030, scenario: SCENARIO_LIST[3]!.id, hazard: 'flame' },
  { seed: 2029, scenario: SCENARIO_LIST[2]!.id, hazard: 'swamp' },
  { seed: 6077, scenario: SCENARIO_LIST[6]!.id, hazard: 'swamp' },
  {
    seed: 13417,
    scenario: 'sabotage',
    hazard: 'flame',
    allSpells: true,
  },
  {
    seed: 23180,
    scenario: 'meetingEngagement',
    hazard: 'none',
    randomDeck: true,
  },
  {
    seed: 4001,
    scenario: 'sabotage',
    hazard: 'swamp',
    randomDeck: true,
  },
  {
    seed: 5001,
    scenario: 'portals',
    hazard: 'quicksand',
    randomDeck: true,
  },
];

for (const game of cases) {
  const originalRandom = Math.random;
  Math.random = createSeededRandom(game.seed);
  const shuffled = [...spellPool];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[swap]] = [shuffled[swap]!, shuffled[index]!];
  }
  const deck = game.allSpells
    ? spellPool
    : game.randomDeck
      ? shuffled.slice(0, 24)
      : realDeck;
  const supply = game.allSpells ? 20 : 8;
  useGameStore
    .getState()
    .startGameWithRosters(roster('p1'), roster('p2'), {
      scenario: game.scenario,
      hazard: game.hazard,
      godCards: { player1: deck, player2: deck },
    });
  useGameStore.setState({
    faithByDomain: {
      player1: {
        torgvar: supply,
        otraaks: supply,
        rouna: supply,
        noktiis: supply,
      },
      player2: {
        torgvar: supply,
        otraaks: supply,
        rouna: supply,
        noktiis: supply,
      },
    },
    faithMarkers: { player1: supply * 4, player2: supply * 4 },
    crystals: {
      player1: game.allSpells ? 12 : 6,
      player2: game.allSpells ? 12 : 6,
    },
  });
  const runner = new AgentRunner({
    controllers: {
      player1: {
        kind: 'bot',
        difficulty: 'normal',
        profile: 'balanced',
        seed: game.seed + 1,
      },
      player2: {
        kind: 'bot',
        difficulty: 'normal',
        profile: 'balanced',
        seed: game.seed + 2,
      },
    },
    intervalMs: 0,
    reactions: true,
  });
  try {
    const result = runner.run(1500);
    if (!result.finished) {
      throw new Error(
        `Партия seed=${game.seed} не завершилась: ${result.reason}, prompt ${result.lastPromptId}`,
      );
    }
  } finally {
    Math.random = originalRandom;
  }
}

console.log('OK: self-play на настоящих Картах Богов завершается');
