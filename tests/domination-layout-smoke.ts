import { generateHexsonGrid, hexKey, hexsonOf } from '../src/lib/hex';
import { prepareScenarioField } from '../src/lib/setup';

const { hexes, hexsonCenters } = generateHexsonGrid(7);
const centers = [...hexsonCenters].map(key => {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
});

const field = prepareScenarioField('domination', hexes, centers);

const expectCenters = (label: string, actual: string[], expected: string[]) => {
  const got = [...actual].sort().join(' | ');
  const want = [...expected].sort().join(' | ');
  if (got !== want) {
    throw new Error(`${label}: ожидались Гексоны ${want}, получены ${got}`);
  }
};

// Официальная схема: Вихрь, Маркер, Укрытие, Маркер, Укрытие, Маркер,
// Укрытие занимают весь средний ряд Гексонов слева направо.
const coverCenters = new Set(
  [...field.terrain.keys()].map(key => {
    const [q, r] = key.split(',').map(Number);
    return hexKey(hexsonOf({ q, r }, hexsonCenters));
  }),
);
expectCenters('укрытия', [...coverCenters], ['9,-3', '11,1', '13,5']);

expectCenters(
  'вихри',
  field.whirlwinds.map(whirlwind => hexKey(whirlwind.position)),
  ['7,-7', '13,-2', '7,0'],
);

expectCenters(
  'маркеры',
  field.markers.map(marker => hexKey(marker.position)),
  ['8,-5', '10,-1', '12,3'],
);

if (field.markers.some(marker => marker.kind !== 'common')) {
  throw new Error('в сценарии «Господство» все стартовые маркеры должны быть общими');
}

console.log('OK: сценарий 13 расставлен по официальной схеме');
