import { createWhirlwind, isInWhirlwind } from '../src/lib/whirlwinds';
import { hexsonNeighbors } from '../src/lib/hex';

const whirlwind = createWhirlwind({ q: 0, r: 0 });
if (!isInWhirlwind(whirlwind, { q: 0, r: 0 })) {
  throw new Error('Миниатюра в центре Вихря не считается находящейся в нём');
}
const neighbor = hexsonNeighbors({ q: 0, r: 0 })[0]!;
if (isInWhirlwind(whirlwind, neighbor)) {
  throw new Error('Соседний с Вихрем Гексон ошибочно считается Попаданием в Вихрь');
}
console.log('OK: соседний Гексон не вызывает взаимодействие с Вихрем');
