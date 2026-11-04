/**
 * Опции выбора Гекса в общих окнах способностей.
 *
 * Такие варианты должны выбираться кликом по подсвеченной клетке поля,
 * а не кнопкой с координатами в панели.
 */
export const hexChoiceKey = (optionId: string): string | null => {
  if (/^-?\d+,-?\d+$/.test(optionId)) return optionId;
  if (optionId.startsWith('place:')) {
    const key = optionId.slice('place:'.length);
    return /^-?\d+,-?\d+$/.test(key) ? key : null;
  }
  return null;
};
