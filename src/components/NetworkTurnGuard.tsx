import { useGameStore } from '../store/gameStore';
import { promptFor } from '../agent/prompts';
import { useNetworkStore } from '../network/client';

const PROMPT_LABEL: Record<string, string> = {
  attackStage: 'идёт атака',
  attackConfirm: 'подтверждение атаки',
  godCard: 'Карты Богов',
  step11: 'Шаг 11',
  deathSave: 'спасение от смерти',
  areaTarget: 'урон по площади',
  externalDamage: 'внешний урон',
};

/**
 * В сетевой партии локальный игрок не должен нажимать кнопки в окне
 * соперника. Сервер всё равно отклонит чужие команды, но интерфейс
 * честно показывает, что сейчас ход другого игрока.
 */
const NetworkTurnGuard = () => {
  const state = useGameStore();
  const { status, seat, promptPlayer, promptKind, peers, error } =
    useNetworkStore();
  if (status !== 'joined' || !seat || state.matchFinished) return null;
  const opponent = seat === 'player1' ? 'player2' : 'player1';
  const waitingForPeer = !peers[opponent];
  const localPrompt = promptFor(state);
  const actor = promptPlayer ?? localPrompt?.player ?? null;
  const idleOpponentTurn =
    !actor &&
    state.setupStage === 'complete' &&
    state.currentPlayer !== seat;
  if (!waitingForPeer && actor === seat && !idleOpponentTurn) return null;
  if (!waitingForPeer && !actor && !idleOpponentTurn) return null;
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1210,
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: 84,
        background: 'rgba(5, 9, 14, 0.12)',
        cursor: 'not-allowed',
      }}
      title="Сейчас очередь соперника"
    >
      <div
        style={{
          padding: '10px 18px',
          borderRadius: 999,
          border: '1px solid #55708a',
          background: 'rgba(34, 50, 68, 0.97)',
          fontSize: 14,
          fontWeight: 600,
          pointerEvents: 'none',
          boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
        }}
      >
        {waitingForPeer
          ? 'Ожидание второго игрока'
          : 'Ход соперника'}
        {!waitingForPeer && promptKind && PROMPT_LABEL[promptKind]
          ? ` · ${PROMPT_LABEL[promptKind]}`
          : ''}
        {error ? ` · ${error}` : ''}
      </div>
    </div>
  );
};

export default NetworkTurnGuard;
