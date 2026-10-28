import { createEmptySelection, rosterReadyForStart } from '../src/lib/rosterRules';
import { useAgentConfigStore } from '../src/agent/configStore';

const empty = createEmptySelection(200);

if (rosterReadyForStart(empty)) {
  throw new Error('Пустой ростер не должен разрешать старт в ручном режиме');
}
for (const mode of ['fill', 'auto'] as const) {
  if (!rosterReadyForStart(empty, mode)) {
    throw new Error(`Режим «${mode}» должен разрешать старт с пустым ростером`);
  }
}

const store = useAgentConfigStore;
const initial = store.getState().rosterModes;
if (initial.player1 !== 'manual' || initial.player2 !== 'manual') {
  throw new Error('По умолчанию оба ростера должны собираться вручную');
}

store.getState().setRosterMode('player1', 'auto');
store.getState().setRosterMode('player2', 'fill');
const selected = store.getState().rosterModes;
if (selected.player1 !== 'auto' || selected.player2 !== 'fill') {
  throw new Error('Режимы сборки ростера не сохраняются в конфигурации');
}

store.getState().resetControllers();
const reset = store.getState().rosterModes;
if (reset.player1 !== 'manual' || reset.player2 !== 'manual') {
  throw new Error('Сброс контроллеров должен возвращать ручную сборку');
}

console.log('OK: режимы сборки ростера и готовность к старту');
