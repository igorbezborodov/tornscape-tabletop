/**
 * Общий стек выборов для Карт Богов и будущих многошаговых эффектов.
 *
 * Запрос описывает один шаг выбора. Стек позволяет строить цепочки
 * «миниатюра → гекс → карта из руки» без отдельных полей под каждый случай.
 */
export type SelectionKind = 'unit' | 'hex' | 'hexson' | 'option' | 'card';

export type SelectionOption = {
  id: string;
  label: string;
  disabled?: boolean;
  /** Подсказка/описание для наведения на вариант. */
  detail?: string;
  /** Изображение карты для превью. */
  imageUrl?: string | null;
};

export type SelectionRequest = {
  id: string;
  kind: SelectionKind;
  title: string;
  options: SelectionOption[];
  selectedId?: string;
  required?: boolean;
  /** Произвольные данные шага: слаг карты, тип эффекта и т.п. */
  payload?: Record<string, unknown>;
};

export const makeSelectionRequest = (
  request: Omit<SelectionRequest, 'id'> & { id?: string },
): SelectionRequest => ({
  ...request,
  id: request.id ?? `sel-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
});

export const currentSelection = (
  stack: SelectionRequest[],
): SelectionRequest | undefined => stack[stack.length - 1];

export const selectOption = (
  stack: SelectionRequest[],
  optionId: string,
): SelectionRequest[] =>
  stack.map((request, index) =>
    index === stack.length - 1 ? { ...request, selectedId: optionId } : request,
  );

export const pushSelection = (
  stack: SelectionRequest[],
  request: SelectionRequest,
): SelectionRequest[] => [...stack, request];

export const popSelection = (stack: SelectionRequest[]): SelectionRequest[] =>
  stack.slice(0, -1);
