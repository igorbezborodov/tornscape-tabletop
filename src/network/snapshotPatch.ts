/**
 * Патчи снимков сетевой партии. Состояние уже сериализовано в обычный JSON
 * (Map/Set помечены тегами), поэтому для экономии трафика достаточно
 * рекурсивного сравнения объектов и массивов.
 */

export type SnapshotPathSegment = string | number;

export type SnapshotPatchOp =
  | {
      op: 'set';
      path: SnapshotPathSegment[];
      value: unknown;
    }
  | {
      op: 'remove';
      path: SnapshotPathSegment[];
    };

const MAX_PATCH_OPS = 2000;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const isSafeKey = (key: string): boolean =>
  key !== '__proto__' && key !== 'constructor' && key !== 'prototype';

const hasOwn = (value: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(value, key);

/**
 * Возвращает операции, превращающие `before` в `after`, или null, если
 * изменений слишком много и полный снимок дешевле.
 */
export const diffSnapshots = (
  before: unknown,
  after: unknown,
  maxOps = MAX_PATCH_OPS,
): SnapshotPatchOp[] | null => {
  const ops: SnapshotPatchOp[] = [];
  if (!walk(before, after, [], ops, maxOps)) return null;
  return ops;
};

const walk = (
  before: unknown,
  after: unknown,
  path: SnapshotPathSegment[],
  ops: SnapshotPatchOp[],
  maxOps: number,
): boolean => {
  if (Object.is(before, after)) return true;
  if (Array.isArray(before) && Array.isArray(after)) {
    const shared = Math.min(before.length, after.length);
    for (let index = 0; index < shared; index += 1) {
      if (!walk(before[index], after[index], [...path, index], ops, maxOps)) {
        return false;
      }
    }
    for (let index = shared; index < after.length; index += 1) {
      ops.push({ op: 'set', path: [...path, index], value: after[index] });
      if (ops.length > maxOps) return false;
    }
    for (let index = before.length - 1; index >= after.length; index -= 1) {
      ops.push({ op: 'remove', path: [...path, index] });
      if (ops.length > maxOps) return false;
    }
    return true;
  }
  if (isRecord(before) && isRecord(after)) {
    for (const key of Object.keys(before)) {
      if (!isSafeKey(key) || hasOwn(after, key)) continue;
      ops.push({ op: 'remove', path: [...path, key] });
      if (ops.length > maxOps) return false;
    }
    for (const key of Object.keys(after)) {
      if (!isSafeKey(key)) continue;
      if (!hasOwn(before, key)) {
        ops.push({ op: 'set', path: [...path, key], value: after[key] });
        if (ops.length > maxOps) return false;
        continue;
      }
      if (!walk(before[key], after[key], [...path, key], ops, maxOps)) {
        return false;
      }
    }
    return true;
  }
  ops.push({ op: 'set', path, value: after });
  return ops.length <= maxOps;
};

const parentFor = (
  root: unknown,
  path: SnapshotPathSegment[],
): { parent: Record<string, unknown> | unknown[]; key: SnapshotPathSegment } | null => {
  if (path.length === 0) return null;
  let current = root;
  for (let index = 0; index < path.length - 1; index += 1) {
    const segment = path[index]!;
    if (typeof segment === 'number') {
      if (
        !Array.isArray(current) ||
        !Number.isInteger(segment) ||
        segment < 0
      ) {
        return null;
      }
      current = current[segment];
    } else {
      if (!isRecord(current) || !isSafeKey(segment)) return null;
      current = current[segment];
    }
    if (current === null || current === undefined) return null;
  }
  const key = path[path.length - 1]!;
  if (Array.isArray(current)) {
    if (!Number.isInteger(key) || typeof key !== 'number' || key < 0) {
      return null;
    }
  } else if (!isRecord(current)) {
    return null;
  } else if (typeof key !== 'string' || !isSafeKey(key)) {
    return null;
  }
  return {
    parent: current as Record<string, unknown> | unknown[],
    key,
  };
};

/**
 * Применяет патч на месте. Возвращает новое состояние или null, если патч
 * некорректен; вызывающая сторона в этом случае просит полный снимок.
 */
export const applySnapshotPatch = (
  state: Record<string, unknown>,
  patch: SnapshotPatchOp[],
): Record<string, unknown> | null => {
  let root: unknown = state;
  for (const operation of patch) {
    if (
      !operation ||
      (operation.op !== 'set' && operation.op !== 'remove') ||
      !Array.isArray(operation.path)
    ) {
      return null;
    }
    if (operation.path.length === 0) {
      if (operation.op !== 'set') return null;
      root = operation.value;
      if (!isRecord(root)) return null;
      continue;
    }
    const target = parentFor(root, operation.path);
    if (!target) return null;
    const { parent, key } = target;
    if (Array.isArray(parent)) {
      const index = key as number;
      if (operation.op === 'set') {
        if (index > parent.length) return null;
        parent[index] = operation.value;
      } else {
        if (index >= parent.length) return null;
        parent.splice(index, 1);
      }
      continue;
    }
    if (operation.op === 'set') {
      parent[key as string] = operation.value;
    } else {
      delete parent[key as string];
    }
  }
  return isRecord(root) ? root : null;
};
