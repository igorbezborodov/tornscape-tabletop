import { useGameStore } from '../src/store/gameStore';
import { SCENARIO_LAYOUTS } from '../src/lib/scenarioLayouts';
import {
  whirlwindDirectionIndex,
  type WhirlwindSymbolPair,
} from '../src/lib/whirlwinds';
import type { ScenarioId } from '../src/lib/scenarios';

const expected = Object.entries(SCENARIO_LAYOUTS) as [ScenarioId, (typeof SCENARIO_LAYOUTS)[ScenarioId]][];
for (const [id, layout] of expected) {
  useGameStore.getState().startGameWithRosters([], [], { scenario: id });
  const whirlwinds = useGameStore.getState().whirlwinds;
  const got = whirlwinds.map(w => w.orientation);
  const want = layout.whirlwinds.map(w => w.orientation);
  if (whirlwinds.length !== layout.whirlwinds.length) {
    throw new Error(`${id}: whirlwind count ${whirlwinds.length}, expected ${layout.whirlwinds.length}`);
  }
  if (got.some(o => o === undefined || o < 0 || o > 5)) {
    throw new Error(`${id}: invalid orientations ${JSON.stringify(got)}`);
  }
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`${id}: orientations ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  }
  console.log(id, got.join(','));
}
const meeting = expected.find(([id]) => id === 'meetingEngagement')![1];
if (JSON.stringify(meeting.whirlwinds.map(w => w.orientation)) !== '[2,1,1,4]') {
  throw new Error('Meeting Engagement orientations should be SE,E,E,W');
}
console.log('OK whirlwind start orientations');

// Стрелка на подложке при orientation 0 смотрит вверх-вправо (направление
// HEXSON_DIRS[2]); при повороте плитки успех+успех идёт вслед за стрелкой.
const successPair: WhirlwindSymbolPair = {
  key: 'successSuccess',
  label: 'Успех + Успех',
  offset: 0,
};
const expectedDirections = [2, 1, 0, 5, 4, 3];
for (let orientation = 0; orientation < 6; orientation += 1) {
  const direction = whirlwindDirectionIndex(orientation, successPair);
  if (direction !== expectedDirections[orientation]) {
    throw new Error(
      `Направление «Успех + Успех» при orientation ${orientation}: ${direction}, ожидалось ${expectedDirections[orientation]}`,
    );
  }
}
console.log('OK движение совпадает со стрелкой на подложке');
