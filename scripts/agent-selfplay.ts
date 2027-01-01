/**
 * Headless-прогон партий «бот против бота».
 *
 * Запуск:
 *   npm run agent:selfplay -- --games 10 --seed 1
 *
 * Проверяет, что раннер проходит все окна ввода, партия доходит до подсчёта ПО,
 * а в журнале появляются решения агента. С --god-cards используются
 * настоящие Карты Богов из data/option-cards.json; --all-spells берёт весь
 * каталог заклинаний, --random-decks собирает случайные колоды (--deck-size).
 */
import fs from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { AgentRunner } from '../src/agent/runner';
import { createSeededRandom } from '../src/agent/policy/random';
import type { AgentDecision, ControllerConfig } from '../src/agent/types';
import { beginSimulation } from './simulationState';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import type { ActionTile, GodCardInput, RosterUnitInput } from '../src/types/game';
import {
  battleJournalFileBase,
  battleJournalToJson,
  type BattleJournalFileData,
} from '../src/lib/battleJournalFormat';
import { SCENARIO_LIST } from '../src/lib/scenarios';
import type { HazardTerrainChoice } from '../src/lib/setup';

const args = process.argv.slice(2);
const readStringArg = (name: string, fallback: string): string => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 ? (args[index + 1] ?? fallback) : fallback;
};
const readArg = (name: string, fallback: number): number => {
  const index = args.indexOf(`--${name}`);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) ? value : fallback;
};
const games = Math.max(1, readArg('games', 10));
const baseSeed = readArg('seed', 1);
const maxSteps = Math.max(100, readArg('max-steps', 4000));
const withGodCards = args.includes('--god-cards');
const allSpells = args.includes('--all-spells');
const randomDecks = args.includes('--random-decks');
const focusSituational = args.includes('--focus-situational');
const tribal = args.includes('--tribal');
const deckSize = Math.max(1, readArg('deck-size', 16));
const scenarioOverride = readStringArg('scenario', '');
const hazardOverride = readStringArg('hazard', '');
const easyMode = args.includes('--easy');
const p1Easy = args.includes('--p1-easy');
const p2Easy = args.includes('--p2-easy');
const verbose = args.includes('--verbose');
const reportUnplayed = args.includes('--report-unplayed');
const noReactions = args.includes('--no-reactions');
const saveLogs = args.includes('--save-logs');
const vary = args.includes('--vary');
const logDir = path.resolve(readStringArg('log-dir', 'logs/battle-journal'));
const hazardOptions: HazardTerrainChoice[] = ['none', 'flame', 'swamp', 'quicksand'];
const withCards =
  withGodCards || allSpells || randomDecks || focusSituational;
if (allSpells && randomDecks) {
  console.warn('--all-spells и --random-decks взаимоисключающие: использую --all-spells.');
}

const melee: ActionTile = {
  id: 'selfplay-melee',
  name: 'Атака ближнего боя',
  kind: 'meleeAttack',
  timeCost: 1,
  range: 1,
  damage: 2,
  damageType: 'physical',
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
  keywords: tribal ? ['Брумгар', 'Зурбаг', 'Дриадинт'] : [],
  abilities: [],
  equipment: [],
});

const roster = (tag: string): RosterUnitInput[] => [
  unit(`${tag}-leader`, `Лидер ${tag}`, true),
  unit(`${tag}-soldier`, `Боец ${tag}`, false),
];

const controller = (
  seed: number,
  difficulty: 'easy' | 'normal' = easyMode ? 'easy' : 'normal',
): ControllerConfig => ({
  kind: 'bot',
  profile: 'balanced',
  difficulty,
  seed,
});

// Настоящие Карты Богов: пул покрывает все типы окон (начало/конец
// Активации, броски, смерти, рубежи Хода, защита, контратаки).
const spellCatalog = JSON.parse(
  readFileSync('data/option-cards.json', 'utf8'),
) as Array<GodCardInput & { kind: string }>;
const realSpellBySlug = new Map(
  spellCatalog
    .filter(card => card.kind === 'spell')
    .map(card => [card.slug, card]),
);
const REAL_GOD_DECK = [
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
  .map(slug => realSpellBySlug.get(slug))
  .filter((card): card is GodCardInput => Boolean(card));
const spellPool = [...realSpellBySlug.values()];
const SITUATIONAL_SLUGS = [
  'will_of_light',
  'counterattack',
  'shield_of_fire',
  'feast_of_zurbags',
  'hungry_twin',
  'feast',
  'vargat_gift',
  'belly_emptying',
  'return',
  'unlife',
  'restlessness',
  'vengeance_of_thorns',
  'strike_from_the_shadows',
];
const SITUATIONAL_DECK = SITUATIONAL_SLUGS
  .map(slug => realSpellBySlug.get(slug))
  .filter((card): card is GodCardInput => Boolean(card));

const shuffle = <T>(items: T[]): T[] => {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swap]] = [copy[swap]!, copy[index]!];
  }
  return copy;
};

const decksForGame = (): Record<'player1' | 'player2', GodCardInput[]> => {
  if (focusSituational) {
    return {
      player1: [...SITUATIONAL_DECK],
      player2: [...SITUATIONAL_DECK],
    };
  }
  if (allSpells) {
    return { player1: [...spellPool], player2: [...spellPool] };
  }
  if (randomDecks) {
    return {
      player1: shuffle(spellPool).slice(0, deckSize),
      player2: shuffle(spellPool).slice(0, deckSize),
    };
  }
  return { player1: REAL_GOD_DECK, player2: REAL_GOD_DECK };
};

const failures: string[] = [];
let totalSteps = 0;
const wins = { player1: 0, player2: 0, draw: 0 };
const playedCards = new Set<string>();
let savedLogs = 0;

for (let index = 0; index < games; index += 1) {
  const seed = baseSeed + index * 1009;
  const scenario =
    scenarioOverride ||
    (vary
      ? SCENARIO_LIST[index % SCENARIO_LIST.length]!.id
      : 'meetingEngagement');
  const hazard: HazardTerrainChoice =
    (hazardOverride as HazardTerrainChoice) ||
    (vary ? hazardOptions[index % hazardOptions.length]! : 'none');
  const restore = beginSimulation(createSeededRandom(seed));
  try {
    const decks = decksForGame();
    const deckText = (player: 'player1' | 'player2') =>
      decks[player].map(card => card.slug).join(',');
    useGameStore
      .getState()
      .startGameWithRosters(roster('p1'), roster('p2'), {
        scenario,
        hazard,
        ...(withCards
          ? {
              godCards: {
                player1: decks.player1,
                player2: decks.player2,
              },
            }
          : {}),
      });
    if (withCards) {
      // Запас Веры: у синтетических ростеров нет Приверженностей, но
      // настоящие карты требуют цветные Маркеры Веры. Для полного
      // каталога запас больше, чтобы карты реально доходили до стола.
      const supply = allSpells || randomDecks || focusSituational ? 20 : 8;
      useGameStore.setState({
        faithByDomain: {
          player1: { torgvar: supply, otraaks: supply, rouna: supply, noktiis: supply },
          player2: { torgvar: supply, otraaks: supply, rouna: supply, noktiis: supply },
        },
        faithMarkers: { player1: supply * 4, player2: supply * 4 },
        crystals: {
          player1: allSpells || randomDecks || focusSituational ? 12 : 6,
          player2: allSpells || randomDecks || focusSituational ? 12 : 6,
        },
      });
    }
    if (focusSituational) {
      // В фокусе все ситуативные карты сразу в руке: иначе за партию
      // успевают прийти лишь две, и редкие триггеры не проверяются.
      useGameStore.setState({
        godHand: {
          player1: [...SITUATIONAL_DECK],
          player2: [...SITUATIONAL_DECK],
        },
      });
    }
    const decisionLog: AgentDecision[] = [];
    const runner = new AgentRunner({
      controllers: {
        player1: controller(seed + 1, p1Easy ? 'easy' : 'normal'),
        player2: controller(seed + 2, p2Easy ? 'easy' : 'normal'),
      },
      intervalMs: 0,
      reactions: !noReactions,
      onDecision: decision => {
        decisionLog.push(decision);
        if (verbose && decision.promptId.includes(':player1')) {
          console.log('  ', decision.rationale);
        }
      },
    });
    const result = runner.run(maxSteps);
    const state = useGameStore.getState();
    totalSteps += result.steps;
    for (const event of state.battleJournal.events) {
      if (
        event.type === 'god_card' &&
        event.data?.stage === 'resolved' &&
        typeof event.data.slug === 'string'
      ) {
        playedCards.add(event.data.slug);
      }
    }
    const decisionCount = state.battleJournal.events.filter(
      event => event.type === 'agent_decision',
    ).length;
    if (state.score) wins[state.score.winner] += 1;
    if (saveLogs && state.matchFinished) {
      try {
        await fs.mkdir(logDir, { recursive: true });
        const journal = state.battleJournal as unknown as BattleJournalFileData;
        const baseName = battleJournalFileBase(journal);
        await fs.writeFile(
          path.join(logDir, `${baseName}.json`),
          battleJournalToJson(journal),
          'utf8',
        );
        savedLogs += 1;
      } catch (error) {
        console.warn(
          'Не удалось сохранить журнал:',
          error instanceof Error ? error.message : error,
        );
      }
    }
    const ok =
      result.reason === 'finished' &&
      state.matchFinished &&
      Boolean(state.score) &&
      decisionCount > 0;
    console.log(
      `Партия ${index + 1}/${games}: ${result.reason}, шагов ${result.steps}, ` +
        `решений ${decisionCount}, счёт ${state.score?.player1 ?? '—'}:${state.score?.player2 ?? '—'}` +
        (ok ? '' : `, prompt ${result.lastPromptId ?? '—'}`),
    );
    if (!ok) {
      failures.push(
        `партия ${index + 1}: ${result.reason}, prompt ${result.lastPromptId ?? '—'}`,
      );
      const replay = [
        'npm run agent:selfplay --',
        '--games 1',
        `--seed ${seed}`,
        `--max-steps ${maxSteps}`,
        `--scenario ${scenario}`,
        `--hazard ${hazard}`,
        allSpells
          ? '--all-spells'
          : randomDecks
            ? `--random-decks --deck-size ${deckSize}`
            : withGodCards
              ? '--god-cards'
              : '',
      ]
        .filter(Boolean)
        .join(' ');
      console.log('Повтор:', replay);
      if (withCards) {
        console.log('Дека p1:', deckText('player1'));
        console.log('Дека p2:', deckText('player2'));
      }
      console.log('Prompt:', JSON.stringify(promptFor(useGameStore.getState())));
      console.log(
        'Логи:',
        useGameStore
          .getState()
          .logs.slice(0, 4)
          .map(entry => entry.text)
          .join(' | '),
      );
      console.log(
        'Миниатюры:',
        useGameStore
          .getState()
          .units.filter(unit => unit.player === 'player1')
          .map(
            unit =>
              `${unit.id}: hp=${unit.hp} dead=${unit.dead} deployed=${unit.deployed} act=${unit.activated}/${unit.reactivations}`,
          )
          .join(' | '),
      );
      console.log(
        'Последние решения:',
        decisionLog
          .slice(-8)
          .map(decision => JSON.stringify(decision.command))
          .join(' '),
      );
    }
  } catch (error) {
    failures.push(
      `партия ${index + 1}: ${error instanceof Error ? error.message : String(error)}`,
    );
  } finally {
    restore();
  }
}

console.log(
  `\nПрогон: ${games - failures.length}/${games} партий, всего шагов ${totalSteps}.`,
);
console.log(
  `Победы: Игрок 1 — ${wins.player1}, Игрок 2 — ${wins.player2}, ничьи — ${wins.draw}.`,
);
if (withCards) {
  console.log(
    `Карт Богов: сыграно ${playedCards.size} уникальных${
      allSpells ? ` из ${spellPool.length}` : ''
    }.`,
  );
  if (focusSituational) {
    const playedFocus = SITUATIONAL_SLUGS.filter(slug => playedCards.has(slug));
    console.log(
      `Ситуативные карты в фокусе (${playedFocus.length}/${SITUATIONAL_SLUGS.length}): ${playedFocus.join(', ') || '—'}`,
    );
  }
  if (reportUnplayed) {
    const unplayed = spellPool
      .map(card => card.slug)
      .filter(slug => !playedCards.has(slug));
    console.log(`Не сыграно (${unplayed.length}): ${unplayed.join(', ')}`);
  }
}
if (saveLogs) {
  console.log(`Сохранено журналов: ${savedLogs} в ${logDir}.`);
}
if (failures.length > 0) {
  console.error(`Ошибки:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('OK: боты завершили все партии без зависаний.');
