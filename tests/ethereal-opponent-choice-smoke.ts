import { readFileSync } from 'node:fs';
import { useGameStore } from '../src/store/gameStore';
import { promptFor } from '../src/agent/prompts';
import {
  emptyEtherealState,
  makeEtherealDraw,
} from '../src/lib/etherealPhenomena';
import { hexKey } from '../src/lib/hex';

const fixture = JSON.parse(
  readFileSync('tests/fixtures/investigate-ui.json', 'utf8'),
);
const saved = fixture.state ?? fixture;
// Фикстура хранит Map/Set с тегами сериализации.
saved.terrain = new Map(saved.terrain.__tornscapeMap ?? saved.terrain);
saved.hexsonCenters = new Set(
  saved.hexsonCenters.__tornscapeSet ?? saved.hexsonCenters,
);

const store = useGameStore;
store.getState().hydrateGame(saved);
const base = store.getState();
const unit = base.units.find(item => item.player === 'player1');
const whirlwind = base.whirlwinds[0];
if (!unit || !whirlwind) throw new Error('Фикстура не содержит нужных объектов');

store.setState({
  selectionStack: [],
  ethereal: {
    ...emptyEtherealState(),
    deck: [],
    unreturned: ['portal'],
    draws: [makeEtherealDraw('portal', 'negative')],
    context: {
      unitId: unit.id,
      player: 'player1',
      whirlwindId: whirlwind.id,
      source: 'vortexHit',
      whirlwindPosition: whirlwind.position,
    },
    resolving: true,
  },
});

store.getState().resolveNextEthereal();
const afterOpen = store.getState();
const request = [...afterOpen.selectionStack]
  .reverse()
  .find(item => item.payload?.purpose === 'ethereal');
if (!request) throw new Error('«Портал» не открыл выбор Гекса');
if (request.payload.chosenByOpponent !== true) {
  throw new Error('«Портал» не отметил выбор противника');
}
if (request.payload.player !== 'player2') {
  throw new Error(
    `Выбор «Портала» принадлежит ${String(request.payload.player)}, а не противнику`,
  );
}

const prompt = promptFor(afterOpen);
if (!prompt || prompt.player !== 'player2') {
  throw new Error(
    `Агент получил выбор для ${prompt?.player ?? '—'}, а не для противника`,
  );
}

const option = request.options.find(
  item => item.id !== hexKey(unit.position),
);
if (!option) throw new Error('У выбора «Портала» нет другого Гекса');
afterOpen.chooseEtherealOption(option.id);
const afterChoice = store.getState();
if (afterChoice.selectionStack.some(item => item.payload?.purpose === 'ethereal')) {
  throw new Error('Выбор «Портала» не закрылся после ответа противника');
}
const moved = afterChoice.units.find(item => item.id === unit.id)!;
if (hexKey(moved.position) !== option.id) {
  throw new Error(
    `«Портал» не переместил исследователя в ${option.id}: остался в ${hexKey(moved.position)}`,
  );
}

console.log('OK: «Портал» — выбор противника принадлежит противнику и перемещает цель');
