/**
 * Приоры лидеров, Карт Богов и снаряжения: аналитика журналов и поиск.
 */
import { analyzeJournals } from '../scripts/agent-analytics';
import {
  emptyAgentPriors,
  equipmentPriorFor,
  heroPriorFor,
  spellPriorFor,
} from '../src/lib/agentPriors';

const assert = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};

const journal = {
  version: 2,
  id: 'priors-test',
  scenario: 'meetingEngagement',
  hazard: 'none',
  players: {
    player1: {
      units: [
        {
          id: 'lead-1',
          slug: 'lead-1',
          name: 'Лидер Света',
          factionSlug: 'bright',
          points: 100,
          isLeader: true,
          equipment: ['Щит'],
        },
        {
          id: 'unit-1',
          slug: 'unit-1',
          name: 'Воин',
          factionSlug: 'bright',
          points: 60,
          equipment: ['Щит'],
        },
      ],
      godCards: [{ slug: 'unlife', name: 'Не-Жизнь' }],
    },
    player2: {
      units: [
        {
          id: 'lead-2',
          slug: 'lead-2',
          name: 'Лидер Тьмы',
          factionSlug: 'dark',
          points: 100,
          isLeader: true,
        },
      ],
      godCards: [],
    },
  },
  events: [],
  score: { player1: 10, player2: 5, winner: 'player1' },
  finishedAt: 1,
};

const priors = analyzeJournals([journal], 'test');
assert(priors.source.battles === 1, 'Партия не учтена');
assert(
  priors.heroes?.['bright:lead-1']?.battles === 1 &&
    priors.heroes['bright:lead-1']?.wins === 1,
  'Приор лидера-победителя не построен',
);
assert(
  priors.heroes?.['dark:lead-2']?.battles === 1 &&
    priors.heroes['dark:lead-2']?.wins === 0,
  'Приор проигравшего лидера не построен',
);
assert(
  priors.equipment?.['Щит']?.battles === 1 &&
    priors.equipment['Щит']?.wins === 1,
  'Приор снаряжения не учтён или не дедуплицирован',
);
assert(
  priors.spells?.['unlife']?.battles === 1 &&
    priors.spells['unlife']?.wins === 1,
  'Приор Карты Богов не построен',
);
assert(
  heroPriorFor(priors, 'Лидер Света', 'bright', 'lead-1')?.wins === 1,
  'Поиск приора лидера по slug не работает',
);
assert(
  spellPriorFor(priors, 'Не-Жизнь', 'unlife')?.wins === 1,
  'Поиск приора Карты Богов не работает',
);
assert(
  equipmentPriorFor(priors, 'Щит')?.wins === 1,
  'Поиск приора снаряжения не работает',
);

const empty = emptyAgentPriors();
assert(
  Boolean(empty.heroes && empty.spells && empty.equipment),
  'Пустые приоры не содержат новые разделы',
);

console.log('agent-priors-smoke: ok');
