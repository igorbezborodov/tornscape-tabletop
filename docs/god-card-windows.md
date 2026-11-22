# Окна Карт Богов

Матрица ведётся в `src/lib/godCardWindowMatrix.ts` и проверяется тестом
`tests/god-card-window-matrix-smoke.ts`. Она отвечает на вопрос «когда карту
можно разыграть»; реестр эффектов (`godCardEffects.ts`) — «что она делает».

## Моменты розыгрыша

| Момент | Карт | Представители |
| --- | ---: | --- |
| Начало Активации вражеской миниатюры | 21 | lightning, poison_vine, despair |
| Начало Активации союзной миниатюры | 17 | healing, inspiration, foretell |
| Начало Активации любой миниатюры | 20 | teleport, call_of_the_aether, feast |
| Конец Активации вражеской миниатюры | 8 | word_of_death, extinction, seeds_of_death |
| Конец Активации союзной миниатюры | 3 | masters_word, ritual_of_pain, spur |
| Конец Активации любой миниатюры | 1 | strike_from_the_shadows |
| Начало Хода | 3 | spoilage, word_of_war, providence |
| Начало Хода до Броска Инициативы | 2 | word_of_war, providence |
| Конец Хода | 2 | return, spoilage |
| Конец Шага/Бега | 1 | flaming_earth |
| Перед получением урона | 2 | flesh_into_light, shield_of_faith |
| Перед броском Атаки | 2 | sun_mark, enchant_weapon |
| После Броска Атаки | 3 | punishment, interference, shield_of_fire |
| Перед Броском Защиты | 2 | will_of_light, strengthen_the_armor |
| После бросков Защиты | 1 | counterattack |
| Перед броском Действия | 3 | agility, champion_of_death, battle_rage |
| После броска Действия | 3 | luck, interference, break_the_armor |
| Перед броском союзной миниатюры | 2 | agility, champion_of_death |
| Ответ на Карту Бога оппонента | 1 | denial |
| Бросок Не-Жизни/Сыворотки | 1 | unlife |
| Смерть союзной Пехоты | 1 | restlessness |
| Шаг 11 атаки Ближнего Боя | 1 | vengeance_of_thorns |

Одна карта может относиться к нескольким моментам (например, «Порча» — к
началу и концу Хода). Тест падает, если карта не попала ни в один момент или
целый момент остался без карт: это сигнал, что условие карты и окно движка
разошлись.

## Окно «в момент смерти» (Шаг 11)

- Владелец приоритета — игрок, чья миниатюра погибает (`pendingStep11.godPlayer`),
  а не `currentPlayer`. Атакующий бот не закрывает окно: он ждёт карту
  защищающегося или передачу приоритета (`passStep11GodWindow`).
- В окне можно разыграть карты с условием «в момент смерти» или «в конце
  Шага 11»; после передачи приоритета окно завершает текущий игрок.
- «Неупокоение» доступно только для союзной Пехотной миниатюры [Живой]
  из `dyingIds`; трансформация создаёт миниатюру по шаблону
  «Возвратившийся Мод.1» с 1 Жизнью.
- Смерть вне Атаки тоже открывает это окно, если у владельца есть
  подходящая карта. Смерть откладывается до `finishStep11`, поэтому
  посмертные эффекты не срабатывают раньше карты. Окно не открывается
  внутри текущей Атаки — там его открывает собственный Шаг 11.

## Где открываются окна

- `godCardsForWindow` и `openMoveEndGodWindow` — Активация и Шаг/Бег.
- `openTurnBoundaryGodWindow` — начало/конец Хода.
- `godCombatWindowFor` — этапы атаки, включая новое окно `preAttack`
  («Перед броском Атаки»: sun_mark, enchant_weapon).
- `openAreaDamageGodWindow` — урон по площади и Шаг 11.
- `passGodReactionWindow` — пропуск окна; для `preAttack` он возвращает
  атаку к подтверждению, второй confirm запускает броски.

## Проверки

- `tests/god-card-window-matrix-smoke.ts` — классификация всех 94 заклинаний.
- `tests/god-card-registry-coverage-smoke.ts` — поддержка и наличие эффекта.
- `tests/god-window-*-smoke.ts` — конкретные окна: атака, защита, конец
  движения, рубежи Хода, площадь, вложенная атака Карты Бога.
- `tests/god-window-pre-attack-smoke.ts` — окно перед броском Атаки.
- `tests/god-hex-choice-cards-smoke.ts` — «Призыв Эфира» и «Ритуал Боли».
