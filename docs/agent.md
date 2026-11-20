# Бот Tornscape Tabletop

## Состав

- `src/agent/runner.ts` — headless-цикл: получает окно из `promptFor`, команды из
  `legalCommandsFor`, применяет их через `applyAgentCommand`.
- `src/agent/prompts.ts`, `src/agent/legal.ts` — описывают окна ввода и
  допустимые команды для человека и бота.
- `src/agent/policy/heuristic.ts` — базовая эвристика: действия, цели,
  расстановка, Карты Богов и снаряжение.
- `src/agent/evaluate.ts` — оценка позиции, движения, цели и Действия;
  подключает поиск серий атак.
- `src/agent/sequence.ts` — `planAttackSequence`: перебор всех целей и ударов
  в пределах Маркеров Времени, выбор порядка, добиваний и учёт ответа.
- `src/agent/tactics.ts` — угроза Гексу и профиль видимого ростера.

## Чем отличается hard

- Движение оценивается не одной атакой, а лучшей серией ударов из новой
  позиции с учётом ответа выживших врагов.
- Выбор цели и Действия проверяет серию с зафиксированным первым ударом:
  добивание, порядок целей и урон в единицу времени.
- Урон считается по арке Защиты Больших миниатюр; раненые отходят из
  контакта, стрелки держат дистанцию, сбалансированный профиль тянется к
  Маркерам Сценария.
- При выборе активной миниатюры hard поднимает ту, которая уже может
  начать серию ударов.

Веса находятся в `src/agent/evaluate.ts` (`HARD_*`); базовые параметры
поиска — в `src/agent/sequence.ts` (`SEQUENCE_*`). Менять их следует только
после регрессии на 100+ партиях.

## Команды

```bash
npm run agent:selfplay -- --games 10 --seed 1 --god-cards --vary
npm run agent:selfplay -- --games 64 --seed 1000 --all-spells --vary --max-steps 2000
npm run agent:selfplay -- --games 64 --seed 3000 --random-decks --deck-size 24 --vary
npm run agent:selfplay -- --games 16 --seed 7000 --focus-situational --tribal --vary
npm run agent:regression -- --games 120 --seed 1 --matchup "hard vs normal" --roster duel
npm run agent:regression -- --games 120 --seed 1 --matchup "hard vs normal" --roster duel --scenario sabotage
npm run agent:regression -- --games 120 --seed 1 --matchup "hard vs normal (tactical)" --roster tactical
npm run agent:regression -- --games 40 --seed 1 --matchup "hard vs normal (huge)" --roster huge
npm run agent:plan-bench
```

`--focus-situational --tribal` держит 13 редких карт в руках и даёт ростеру
ключевые слова Брумгар/Зурбаг/Дриадинт. С обычной политикой стабильно
разрешаются 3 карты, с `--easy` — 5 (`feast_of_zurbags`, `hungry_twin`,
`feast`, `vargat_gift`, `belly_emptying`). Остальные требуют смерти, защиты
или Резерва и проверяются точечными тестами (`god-window-*`,
`battle-window-*`, `declarative-trigger-smoke`).


При сбое self-play печатает `REPRO`, сид, сценарий, опасность и обе деки.
Для точечного разбора регрессии есть `--trace-game <index>` (индекс с нуля):
он печатает последние решения и состояние окна.

## Контрольные ориентиры

- Дуэль, 300 партий: hard 164 : normal 127, 9 ничьих, 0 сбоев.
- Тактика, 300 партий: hard 158 : normal 129, 13 ничьих, 0 сбоев.
- Большие + Техника, 120 партий: 68:48, 4 ничьих, 0 сбоев.
- Огромные/Крупные + болото: seed 1 58:54, seed 2 58:49 (по 120);
  суммарно 116:103 при 21 ничьей. Модель мобильности следов для huge
  ухудшила 58:54 → 52:59 и для huge отключена; для big/largeInfantry
  Большие остаются 68:48.
- Дуэль по сценариям, seed 1: meetingEngagement 35:23, sabotage 29:15,
  bloodAndFlame 32:25 (по 60); rescue после захвата пленников 48:48
  (120 партий, 24 ничьих вместо 41); portals 23:10 (60, 27 ничьих).
  Проверены и отклонены усиление градиента (34:35/51), turn-aware
  (39:27/54), градиент 0.8 (37:28/55) и camper только в последнем Ходу
  (36:27/57). Сценарный план распределяет одного дежурного на отряд и разные Порталы:
  seed 1 43:26/51 на 120, seed 2–3 17:10/18:11, тактический 23:20.
- Тактический ростер: portals 25:16; rescue после захвата пленников 27:22
  (seed 1). Дуэль rescue seed 2 — 25:16 на 60 партиях.
- Ситуативные карты: 10 закреплены поведенческим харнессом
  `tests/situational-god-cards-harness-smoke.ts`: он запускает подготовленные
  тесты. Для shield_of_fire, return, will_of_light, restlessness и strike_from_the_shadows
  проверяется эффект/постановка; для остальных — окно/выбор или эффект в
  существующем сценарии.
- UI-smoke: расстановка, движение с autosave, бой, Защита, окно Карт Богов,
  автосохранение — 12/12.

Перед изменением оценок обязательны `npx tsc -b`, `npm run lint`,
`npm test` и регрессия на сопоставимой выборке.
