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

- Дуэль, 300 партий: hard 165 : normal 125, 10 ничьих, 0 сбоев.
- Тактика, 300 партий после координации: hard 158 : normal 129,
  13 ничьих, 0 сбоев. До координации было 145:142.
- Большие + Техника: 71:46 на 120 партиях; после координации 38:22 на 60.
- Дуэль после координации: 68:48 на 120 партиях (до — 65:51).
- Огромные/Крупные + болото, 40 партий: 23 : 12, 5 ничьих, 0 сбоев.
- Дуэль по сценариям: meetingEngagement 33:24, sabotage 27:14,
  bloodAndFlame 31:26 (по 60 партий); rescue 40:39/43:32/37:34 на seed 1/2/3
  (120 партий); portals после градиента к порталам 40:24 (seed 1, 120),
  18:9 и 17:15 (seed 2/3, по 60).
- Тактический ростер: portals 25:16, rescue 21:22 (по 60 партий).
- UI-smoke: подтверждение атаки, защита, окно Карт Богов, автосохранение и
  загрузка боя — 10/10.

Ситуативные карты закреплены харнессом `tests/situational-god-cards-harness-smoke.ts`:
каждая из 10 карт привязана к моменту окна и подготовленному тесту.

Перед изменением оценок обязательны `npx tsc -b`, `npm run lint`,
`npm test` и регрессия на сопоставимой выборке.
