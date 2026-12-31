/**
 * Варианты юнитов у отдельных лидеров используют ту же карточку, что и
 * базовый юнит: отличаются только цена и доступность, но не профиль.
 * Явная таблица не даёт им остаться без карточных данных при сиде.
 */
export const CARD_SLUG_ALIASES: Record<string, string> = {
  virmgling_lavenna: 'virmgling',
  "na'atly_unit_lavenna": "na'atly_unit",
  hronk_grrokh: 'grrokh',
  hronk_zur_tank: 'zur_tank',
  hronk_zurbag_shooter: 'zurbag_shooter',
  hronk_zurbag_wing_bomb: 'zurbag_wing_bomb',
  hronk_zurbag_wing_swords: 'zurbag_wing_swords',
  hronk_zurbag_conqueror: 'zurbag_conqueror',
  hronk_zurbag_conqueror_twohanded: 'zurbag_conqueror_twohanded',
  hronk_zurbag_devastator: 'zurbag_devastator',
  hronk_zurbag_cook: 'zurbag_cook',
  hronk_zurbag_engineer: 'zurbag_engineer',
  hronk_zurbag_engineer_grenade: 'zurbag_engineer_grenade',
  hronk_zurbag_engineer_sniper: 'zurbag_engineer_sniper',
  hronk_zurbag_butcher: 'zurbag_butcher',
  chazz_imp_grenade: 'imp_grenade',
  chazz_imp_sword: 'imp_sword',
  chazz_catimp: 'catimp',
  chazz_catimp_gun: 'catimp_gun',
  ayris_servidim_shooter: 'servidim_shooter',
  ayris_servidim_swords: 'servidim_swords',
  ayris_servidim_sword_shield: 'servidim_sword_shield',
  hronk_hrumm: 'hrumm',
};

/** Слаг карточки для юнита: собственный или базовый вариант. */
export const cardSlugForUnit = (unitSlug: string): string =>
  CARD_SLUG_ALIASES[unitSlug] ?? unitSlug;
