import { useEffect, useState, type CSSProperties } from 'react';
import {
  fetchNetworkInfo,
  savedSessionInfo,
  useNetworkStore,
  type SavedSessionInfo,
} from '../network/client';
import type { ScenarioId } from '../lib/scenarios';
import type { HazardTerrainChoice } from '../lib/setup';
import { SCENARIO_LIST } from '../lib/scenarios';

const HAZARD_OPTIONS: Array<{
  id: HazardTerrainChoice;
  label: string;
}> = [
  { id: 'none', label: 'Без Опасного Ландшафта' },
  { id: 'flame', label: 'Пламенная Земля' },
  { id: 'swamp', label: 'Губительная Топь' },
  { id: 'quicksand', label: 'Зыбучие Пески' },
];

type NetworkInfo = Awaited<ReturnType<typeof fetchNetworkInfo>>;

const panelStyle: CSSProperties = {
  position: 'fixed',
  top: 12,
  right: 16,
  zIndex: 2100,
  width: 330,
  maxWidth: 'calc(100vw - 32px)',
  padding: 14,
  borderRadius: 12,
  border: '1px solid #3d6a8a',
  background: 'rgba(18, 30, 43, 0.98)',
  color: '#fff',
  boxShadow: '0 18px 50px rgba(0,0,0,0.5)',
  fontSize: 13,
};

const inputStyle: CSSProperties = {
  boxSizing: 'border-box',
  width: '100%',
  padding: '7px 8px',
  marginBottom: 6,
  borderRadius: 6,
  border: '1px solid #3a5068',
  background: '#19293a',
  color: '#fff',
  fontSize: 13,
};

const buttonStyle = (primary = false): CSSProperties => ({
  padding: '7px 10px',
  borderRadius: 6,
  border: primary ? '1px solid #c9a227' : '1px solid #55708a',
  background: primary ? '#4a3f1f' : '#33506d',
  color: '#fff',
  cursor: 'pointer',
  fontSize: 13,
  fontWeight: primary ? 600 : 400,
});

const infoStyle: CSSProperties = {
  marginTop: 8,
  padding: 8,
  borderRadius: 6,
  background: '#162534',
  border: '1px solid #2f465c',
  fontFamily: 'monospace',
  fontSize: 12,
  wordBreak: 'break-all',
  userSelect: 'all',
};

const NetworkPanel = () => {
  const {
    status,
    role,
    seat,
    serverUrl,
    error,
    lastActionError,
    peers,
    urls,
    createLobby,
    joinGame,
    restoreSession,
    leaveGame,
    clearError,
  } = useNetworkStore();
  const [address, setAddress] = useState('');
  const [scenario, setScenario] = useState<ScenarioId>('meetingEngagement');
  const [hazard, setHazard] = useState<HazardTerrainChoice>('none');
  const [formatPoints, setFormatPoints] = useState(200);
  const [hostName, setHostName] = useState('');
  const [guestName, setGuestName] = useState('');
  const [collapsed, setCollapsed] = useState(false);
  const [info, setInfo] = useState<NetworkInfo>(null);
  const [saved] = useState<SavedSessionInfo | null>(() =>
    savedSessionInfo(),
  );
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const value = await fetchNetworkInfo();
      if (!cancelled) setInfo(value);
    };
    void load();
    const timer = setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!lastActionError) return;
    const timer = setTimeout(() => clearError(), 6000);
    return () => clearTimeout(timer);
  }, [lastActionError, clearError]);

  const shownUrls = urls.length > 0 ? urls : info?.urls ?? [];
  const guestUrl =
    shownUrls.find(url => !url.includes('127.0.0.1')) ??
    shownUrls[0] ??
    '';
  const hostReady = Boolean(info?.hosted);
  const joiningOwnServer = address.trim().length === 0;
  const localGameMissing = joiningOwnServer && info !== null && !hostReady;

  const copyInvite = async () => {
    if (!guestUrl) return;
    try {
      await navigator.clipboard.writeText(
        `Tornscape: ${guestUrl} — откройте адрес и нажмите «Присоединиться».`,
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Буфер обмена может быть недоступен — адрес показан рядом.
    }
  };

  if (collapsed) {
    return (
      <button
        type="button"
        onClick={() => setCollapsed(false)}
        title="Открыть сетевую панель"
        style={{
          ...buttonStyle(),
          position: 'fixed',
          top: 12,
          right: 16,
          zIndex: 2100,
          boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
        }}
      >
        Сеть
        {status === 'joined'
          ? ` · ${seat === 'player1' ? 'И1' : 'И2'}`
          : ''}
      </button>
    );
  }

  return (
    <div style={panelStyle}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          gap: 8,
          marginBottom: 8,
        }}
      >
        <b style={{ fontSize: 16 }}>Сетевая игра</b>
        <button
          type="button"
          onClick={() => setCollapsed(true)}
          style={{ ...buttonStyle(), padding: '3px 8px' }}
        >
          Свернуть
        </button>
      </div>

      {status === 'idle' && (
        <>
          <div style={{ opacity: 0.8, marginBottom: 10 }}>
            Хост создаёт игру, оппонент открывает адрес хоста в браузере и
            нажимает «Присоединиться». Код комнаты не нужен. Дальше каждый
            собирает или загружает свой ростер.
          </div>

          <div
            style={{
              padding: 8,
              borderRadius: 8,
              border: '1px solid #2f465c',
              background: '#162534',
              marginBottom: 10,
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 6 }}>
              1. Хост: создать игру
            </div>
            <select
              value={scenario}
              onChange={event => setScenario(event.target.value as ScenarioId)}
              style={inputStyle}
            >
              {SCENARIO_LIST.map(item => (
                <option key={item.id} value={item.id}>
                  {item.number}. {item.name}
                </option>
              ))}
            </select>
            <select
              value={hazard}
              onChange={event =>
                setHazard(event.target.value as HazardTerrainChoice)
              }
              style={inputStyle}
            >
              {HAZARD_OPTIONS.map(item => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </select>
            <select
              value={formatPoints}
              onChange={event => setFormatPoints(Number(event.target.value))}
              style={inputStyle}
            >
              {[100, 200, 300, 400].map(points => (
                <option key={points} value={points}>
                  {points} очков
                </option>
              ))}
            </select>
            <input
              style={inputStyle}
              value={hostName}
              onChange={event => setHostName(event.target.value)}
              placeholder="ваше имя (необязательно)"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={() =>
                createLobby({
                  scenario,
                  hazard,
                  formatPoints,
                  name: hostName.trim() || undefined,
                })
              }
              style={{ ...buttonStyle(true), width: '100%' }}
            >
              Создать игру
            </button>
          </div>

          {saved && (
            <button
              type="button"
              onClick={() => restoreSession()}
              style={{
                ...buttonStyle(),
                width: '100%',
                marginBottom: 10,
                borderColor: '#c9a227',
              }}
            >
              Вернуться в партию (
              {saved.role === 'host' ? 'хост' : 'гость'})
            </button>
          )}

          <div
            style={{
              padding: 8,
              borderRadius: 8,
              border: '1px solid #2f465c',
              background: '#162534',
            }}
          >
            <div style={{ fontWeight: 600, marginBottom: 6 }}>
              2. Оппонент: подключиться
            </div>
            <div style={{ opacity: 0.75, marginBottom: 6, fontSize: 12 }}>
              Откройте адрес хоста в браузере. Если игра запущена локально,
              введите IP хоста.
            </div>
            <input
              style={inputStyle}
              value={guestName}
              onChange={event => setGuestName(event.target.value)}
              placeholder="ваше имя (необязательно)"
              autoComplete="off"
            />
            <input
              style={inputStyle}
              value={address}
              onChange={event => setAddress(event.target.value)}
              placeholder="IP хоста или HTTPS-ссылка туннеля"
              autoComplete="off"
            />
            <button
              type="button"
              onClick={() =>
                joinGame(
                  address,
                  '',
                  undefined,
                  guestName.trim() || undefined,
                )
              }
              disabled={localGameMissing}
              style={{
                ...buttonStyle(),
                width: '100%',
                opacity: localGameMissing ? 0.55 : 1,
                cursor: localGameMissing ? 'not-allowed' : 'pointer',
              }}
            >
              Присоединиться
            </button>
            {localGameMissing && (
              <div style={{ opacity: 0.65, marginTop: 6, fontSize: 12 }}>
                На этом сервере пока нет игры. Если игра запущена на другом
                компьютере, введите его IP в поле выше.
              </div>
            )}
          </div>

          {guestUrl && (
            <div style={infoStyle}>
              Адрес для оппонента: {guestUrl}
              <div style={{ marginTop: 4 }}>Код комнаты не нужен.</div>
              <button
                type="button"
                onClick={copyInvite}
                style={{ ...buttonStyle(), marginTop: 6 }}
              >
                {copied ? 'Скопировано' : 'Скопировать адрес'}
              </button>
            </div>
          )}
        </>
      )}

      {status === 'connecting' && (
        <div>
          <b>Подключение…</b>
          <div style={{ opacity: 0.75, marginTop: 6 }}>
            {role === 'host'
              ? 'Создаём сетевую игру.'
              : 'Ищем игру на сервере хоста.'}
          </div>
          {error && (
            <div style={{ color: '#e0a0a0', marginTop: 8 }}>{error}</div>
          )}
          <button
            type="button"
            onClick={leaveGame}
            style={{ ...buttonStyle(), marginTop: 10 }}
          >
            Отменить
          </button>
        </div>
      )}

      {status === 'joined' && (
        <div>
          <div style={{ marginBottom: 6 }}>
            Вы в сетевой партии ·{' '}
            <b>{seat === 'player1' ? 'Игрок 1 (Синие)' : 'Игрок 2 (Красные)'}</b>
          </div>
          <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 8 }}>
            Соперник:{' '}
            {peers[seat === 'player1' ? 'player2' : 'player1']
              ? 'подключён'
              : 'ожидается'}
            . Соберите или загрузите ростер и нажмите «Готов».
          </div>
          {guestUrl && (
            <div style={infoStyle}>
              Адрес игры: {guestUrl}
            </div>
          )}
          <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
            <button type="button" onClick={copyInvite} style={buttonStyle()}>
              {copied ? 'Скопировано' : 'Скопировать адрес'}
            </button>
            <button type="button" onClick={leaveGame} style={buttonStyle()}>
              Выйти
            </button>
          </div>
        </div>
      )}

      {status === 'error' && (
        <div>
          <div style={{ color: '#ffb3a7', marginBottom: 8 }}>
            {error ?? 'Не удалось подключиться.'}
          </div>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => {
                clearError();
                useNetworkStore.setState({ status: 'idle' });
              }}
              style={buttonStyle()}
            >
              Закрыть сообщение
            </button>
            {saved && (
              <button
                type="button"
                onClick={() => restoreSession()}
                style={buttonStyle(true)}
              >
                Повторить
              </button>
            )}
          </div>
        </div>
      )}

      {lastActionError && (
        <div style={{ marginTop: 8, color: '#ffcc99', fontSize: 12 }}>
          {lastActionError}
        </div>
      )}

      {status !== 'joined' && (
        <div style={{ marginTop: 8, opacity: 0.55, fontSize: 11 }}>
          {serverUrl || 'Сервер: этот адрес'}
        </div>
      )}
    </div>
  );
};

export default NetworkPanel;
