/**
 * Патчи снимков: прямой и обратный проход, удаление/добавление ключей,
 * массивы, ограничение размера и отказ от повреждённых путей.
 */
import {
  applySnapshotPatch,
  diffSnapshots,
  type SnapshotPatchOp,
} from '../src/network/snapshotPatch';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

const assertEqual = (label: string, left: unknown, right: unknown): void => {
  if (JSON.stringify(left) !== JSON.stringify(right)) {
    throw new Error(
      `${label}: не совпало\n${JSON.stringify(left)}\n${JSON.stringify(right)}`,
    );
  }
};

const before = {
  units: [
    {
      id: 'u1',
      hp: 5,
      position: { q: 0, r: 0 },
      statuses: ['poisoned'],
      attack: { dice: 2, target: null },
    },
    { id: 'u2', hp: 3, position: { q: 1, r: 0 }, statuses: [], attack: null },
  ],
  logs: ['start'],
  nested: { value: 1, removeMe: true },
  numbers: [1, 2, 3],
  empty: {},
};
const after = {
  units: [
    {
      id: 'u1',
      hp: 2,
      position: { q: 0, r: 1 },
      statuses: ['poisoned', 'burning'],
      attack: { dice: 2, target: 'u2' },
    },
    { id: 'u3', hp: 4, position: { q: 2, r: 0 }, statuses: [], attack: null },
  ],
  logs: ['start', 'attack', 'damage'],
  nested: { value: 9, added: { deep: true } },
  numbers: [1],
  newKey: 'value',
};

const patch = diffSnapshots(before, after);
if (!patch || patch.length === 0) throw new Error('Патч не построен');
const applied = applySnapshotPatch(clone(before), patch);
if (!applied) throw new Error('Патч не применился');
assertEqual('round-trip', applied, after);

const noChanges = diffSnapshots(before, clone(before));
if (!noChanges || noChanges.length !== 0) {
  throw new Error('Одинаковые снимки дали патч');
}

const oversized = diffSnapshots(before, after, 1);
if (oversized !== null) {
  throw new Error('Ограничение размера патча не сработало');
}

const corruptPaths: SnapshotPatchOp[] = [
  { op: 'set', path: ['missing', 'value'], value: 1 },
  { op: 'remove', path: ['numbers', 10] },
  { op: 'set', path: ['__proto__', 'polluted'], value: true },
  { op: 'remove', path: [] },
];
for (const operation of corruptPaths) {
  if (applySnapshotPatch(clone(before), [operation]) !== null) {
    throw new Error(`Повреждённый путь принят: ${JSON.stringify(operation)}`);
  }
}

const rootReplacement: SnapshotPatchOp[] = [
  { op: 'set', path: [], value: { replaced: true } },
];
const replaced = applySnapshotPatch(clone(before), rootReplacement);
assertEqual('root replacement', replaced, { replaced: true });

const proto = applySnapshotPatch(clone(before), [
  { op: 'set', path: ['nested', '__proto__', 'polluted'], value: true },
]);
if (proto !== null) throw new Error('Prototype pollution не отклонён');

console.log('network-snapshot-delta-smoke: ok');
