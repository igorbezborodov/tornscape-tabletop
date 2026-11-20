/**
 * Матрица окон Карт Богов: к какому моменту движка относится условие карты.
 *
 * Реестр эффектов отвечает на вопрос «что карта делает», а эта матрица —
 * «когда её вообще можно разыграть». Тест сверяет с ней весь каталог,
 * чтобы карта не осталась с эффектом, но без окна розыгрыша.
 */
import type { GodCardInput } from '../types/game';

export type GodCardTiming =
  | 'activationStartEnemy'
  | 'activationStartAlly'
  | 'activationStartAny'
  | 'activationEndEnemy'
  | 'activationEndAlly'
  | 'activationEndAny'
  | 'turnStart'
  | 'turnStartInitiative'
  | 'turnEnd'
  | 'moveEnd'
  | 'damage'
  | 'beforeAttackRoll'
  | 'afterAttackRoll'
  | 'beforeDefenseRoll'
  | 'afterDefenseRoll'
  | 'actionRoll'
  | 'actionRollAfter'
  | 'allyRoll'
  | 'responseToCard'
  | 'unlife'
  | 'allyDeath'
  | 'attackDamageStep';

export const GOD_CARD_TIMING_LABEL: Record<GodCardTiming, string> = {
  activationStartEnemy: 'Начало Активации вражеской миниатюры',
  activationStartAlly: 'Начало Активации союзной миниатюры',
  activationStartAny: 'Начало Активации любой миниатюры',
  activationEndEnemy: 'Конец Активации вражеской миниатюры',
  activationEndAlly: 'Конец Активации союзной миниатюры',
  activationEndAny: 'Конец Активации любой миниатюры',
  turnStart: 'Начало Хода',
  turnStartInitiative: 'Начало Хода до Броска Инициативы',
  turnEnd: 'Конец Хода',
  moveEnd: 'Конец Шага/Бега',
  damage: 'Перед получением урона',
  beforeAttackRoll: 'Перед броском Атаки',
  afterAttackRoll: 'После Броска Атаки',
  beforeDefenseRoll: 'Перед Броском Защиты',
  afterDefenseRoll: 'После бросков Защиты',
  actionRoll: 'Перед броском Действия',
  actionRollAfter: 'После броска Действия',
  allyRoll: 'Перед броском союзной миниатюры',
  responseToCard: 'Ответ на Карту Бога оппонента',
  unlife: 'Бросок Не-Жизни/Сыворотки',
  allyDeath: 'Смерть союзной Пехоты',
  attackDamageStep: 'Шаг 11 атаки Ближнего Боя',
};

/** Какие моменты подходят карте по её conditionText. */
export const godCardTimingsFor = (
  card: Pick<GodCardInput, 'conditionText'>,
): GodCardTiming[] => {
  const text = card.conditionText ?? '';
  const timings: GodCardTiming[] = [];
  const add = (timing: GodCardTiming) => {
    if (!timings.includes(timing)) timings.push(timing);
  };
  if (/в начале активации вражеской/i.test(text)) add('activationStartEnemy');
  if (/в начале активации союзной/i.test(text)) add('activationStartAlly');
  if (/в начале активации любой/i.test(text)) add('activationStartAny');
  if (/в конце активации вражеской/i.test(text)) add('activationEndEnemy');
  if (/в конце активации союзной/i.test(text)) add('activationEndAlly');
  if (/в конце активации любой/i.test(text)) add('activationEndAny');
  if (/в начале (?:или в конце )?хода/i.test(text)) {
    add('turnStart');
    if (/инициатив/i.test(text)) add('turnStartInitiative');
  }
  if (/в конце хода/i.test(text)) add('turnEnd');
  if (/после совершения действия шаг или бег/i.test(text)) add('moveEnd');
  if (/перед получением урона/i.test(text)) add('damage');
  if (/после (?:совершения )?броска кубиков.*атак/i.test(text)) {
    add('afterAttackRoll');
  }
  if (/перед совершением броска кубиков атаки/i.test(text)) {
    add('beforeAttackRoll');
  }
  if (/перед совершением броска кубиков защиты/i.test(text)) {
    add('beforeDefenseRoll');
  }
  if (/после совершения бросков кубиков защиты/i.test(text)) {
    add('afterDefenseRoll');
  }
  if (/перед совершением броска кубиков для определения успеха/i.test(text)) {
    add('actionRoll');
  }
  if (/после совершения броска кубиков для определения успеха/i.test(text)) {
    add('actionRollAfter');
  }
  if (
    /действия или защиты союзной миниатюрой/i.test(text) ||
    /броска кубиков союзной миниатюрой/i.test(text)
  ) {
    add('allyRoll');
  }
  if (/после заявления оппонентом/i.test(text)) add('responseToCard');
  if (/сыворотка не-жизни|способности зомби/i.test(text)) add('unlife');
  if (/в момент смерти союзной/i.test(text)) add('allyDeath');
  if (/в конце шага 11/i.test(text)) add('attackDamageStep');
  return timings;
};
