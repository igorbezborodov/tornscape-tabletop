#!/usr/bin/env node
/**
 * Собирает переносимую версию для Windows x64.
 *
 * Внутри папки release/Tornscape-Tabletop лежат:
 *   node.exe       — портативный Node.js, устанавливать ничего не нужно;
 *   server.mjs     — API и раздача статики;
 *   www/           — production-сборка интерфейса;
 *   prisma/dev.db  — каталог;
 *   node_modules/  — только production-зависимости сервера;
 *   START.bat      — запуск и открытие браузера.
 *
 * Запуск: npm run build:portable
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import {
  access,
  copyFile,
  mkdir,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import path from 'node:path';

const require = createRequire(import.meta.url);
const Database = require('better-sqlite3');

const root = process.cwd();
const releaseDir = path.join(root, 'release');
const network = process.argv.includes('--network');
const appName = network
  ? 'Tornscape-Tabletop-Network'
  : 'Tornscape-Tabletop';
const appDir = path.join(releaseDir, appName);
const stageDir = path.join(root, 'tmp', 'portable-stage');
const zipPath = path.join(releaseDir, `${appName}-Windows-x64.zip`);

const log = message => console.log(`\n[portable] ${message}`);
const exists = async target => {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
};

const run = (command, args, options = {}) => {
  console.log(`$ ${command} ${args.join(' ')}`);
  execFileSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    ...options,
  });
};

const runNpm = (args, cwd) => {
  const npmCli = process.env['npm_execpath'];
  if (npmCli) {
    run(process.execPath, [npmCli, ...args], { cwd });
    return;
  }
  const result = spawnSync(
    process.platform === 'win32' ? 'npm.cmd' : 'npm',
    args,
    { cwd, stdio: 'inherit', shell: process.platform === 'win32' },
  );
  if (result.status !== 0) {
    throw new Error(`npm ${args.join(' ')} завершился с кодом ${result.status}`);
  }
};

const removeUnusedPrismaWasm = async nodeModules => {
  const runtimeDir = path.join(nodeModules, '@prisma', 'client', 'runtime');
  if (!(await exists(runtimeDir))) return;
  const unused = /query_compiler_fast_bg\.(cockroachdb|mysql|postgresql|sqlserver)\.wasm-base64\.(js|mjs)$/;
  for (const entry of await readdir(runtimeDir)) {
    if (unused.test(entry)) {
      await rm(path.join(runtimeDir, entry), { force: true });
    }
  }
};

const keepOnlyWindowsBinding = async prebuildDir => {
  if (!(await exists(prebuildDir))) return;
  for (const entry of await readdir(prebuildDir)) {
    if (entry !== 'win32-x64.node') {
      await rm(path.join(prebuildDir, entry), { force: true });
    }
  }
};

const cleanPortableDatabase = async target => {
  const db = new Database(target);
  try {
    db.pragma('foreign_keys = OFF');
    db.exec(`
      DELETE FROM roster_units;
      DELETE FROM roster_spells;
      DELETE FROM roster_equipment;
      DELETE FROM rosters;
      VACUUM;
    `);
  } finally {
    db.close();
  }
};

// Только ASCII и CRLF: cmd.exe иначе может обрезать строки при UTF-8.
const buildStartBat = isNetwork =>
  [
    '@echo off',
    'chcp 65001 >nul',
    'setlocal',
    'cd /d "%~dp0"',
    isNetwork
      ? 'title Tornscape Tabletop Network'
      : 'title Tornscape Tabletop',
    '',
    'set NODE_ENV=production',
    'set PORT=3417',
    isNetwork ? 'set HOST=0.0.0.0' : 'set HOST=127.0.0.1',
    ...(isNetwork ? ['set NETWORK_MODE=1'] : []),
    'set DATABASE_URL=file:./prisma/dev.db',
    'set OPEN_BROWSER=1',
    '',
    isNetwork
      ? 'echo Starting Tornscape Tabletop (network)...'
      : 'echo Starting Tornscape Tabletop...',
    ...(isNetwork
      ? [
          'echo.',
          'echo Open the Network panel in the game, create a room,',
          'echo and give the guest this PC address and the room code.',
          'echo Allow Node.js through Windows Firewall for LAN play.',
        ]
      : []),
    'echo.',
    '".\\node.exe" ".\\server.mjs"',
    '',
    'echo.',
    'echo Game stopped. Press any key to close this window.',
    'pause >nul',
  ].join('\r\n') + '\r\n';

const buildReadme = (version, isNetwork) => `TORNSCAPE TABLETOP — ${
  isNetwork ? 'СЕТЕВАЯ ' : ''
}ПОРТАТИВНАЯ ВЕРСИЯ (Windows x64)
${version}

Node.js устанавливать не нужно: он уже лежит в этой папке.
Интернет нужен только для загрузки изображений карточек с сайта Tornscape:
без него игра запустится, но часть картинок может не отобразиться.

ЗАПУСК
1. Распакуйте всю папку ${appName} в любое место, куда есть запись
   (например, на Рабочий стол). Не запускайте прямо из ZIP-архива.
2. Откройте START.bat.
3. Браузер сам откроет игру по адресу http://127.0.0.1:3417
${
  isNetwork
    ? `
СЕТЕВАЯ ИГРА (ЛОКАЛЬНАЯ СЕТЬ)
1. Хост запускает START.bat и открывает игру.
2. Хост собирает и начинает локальную партию, затем в панели «Сеть»
   нажимает «Создать комнату из текущей партии».
3. Панель покажет код комнаты и адрес компьютера в локальной сети.
4. Гость открывает этот адрес в браузере (или запускает свою копию
   сетевой сборки), вводит адрес хоста и код комнаты.
5. Оба игрока видят поле; каждый управляет своей стороной.
   Состояние партии хранится на компьютере хоста.

Если гость не подключается, разрешите Node.js в брандмауэре Windows
для частных сетей. Один запущенный сервер обслуживает одну партию.
Публикация в интернет без отдельной защиты не предусмотрена.
`
    : ''
}
ОСТАНОВКА
Закройте чёрное окно с запущенным сервером.

ЧТО ГДЕ ЛЕЖИТ
- prisma\\dev.db       — каталог армий и сохранённые ростеры (SQLite);
- logs\\battle-journal — JSON и Markdown журналов завершённых партий;
- data\\network-rooms.sqlite — сохранённые сетевые комнаты (если есть);
- data\\agent-priors.json — статистика для автоподбора (если есть);
- CHANGELOG.md         — что изменилось в этой сборке.

Если порт 3417 занят, откройте START.bat в блокноте и поменяйте PORT=3417
на другой свободный порт.
`;

log('Проверяю TypeScript');
run(process.execPath, [path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), '-b', '--pretty', 'false']);

log('Собираю интерфейс с относительным API');
await rm(appDir, { recursive: true, force: true });
await mkdir(appDir, { recursive: true });
run(
  process.execPath,
  [
    path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'),
    'build',
    '--outDir',
    path.join(appDir, 'www'),
    '--emptyOutDir',
  ],
  {
    env: {
      ...process.env,
      VITE_API_URL: '/',
      ...(network ? { VITE_NETWORK: '1' } : {}),
    },
  },
);

log('Собираю компактный серверный бандл');
run(process.execPath, [
  path.join(root, 'node_modules', 'esbuild', 'bin', 'esbuild'),
  'server/index.ts',
  '--bundle',
  '--platform=node',
  '--target=node22',
  '--format=esm',
  '--packages=external',
  `--outfile=${path.join(appDir, 'server.mjs')}`,
  '--log-level=warning',
]);

if (network) {
  log('Собираю процесс отдельной сетевой комнаты');
  run(process.execPath, [
    path.join(root, 'node_modules', 'esbuild', 'bin', 'esbuild'),
    'server/network/room-worker.ts',
    '--bundle',
    '--platform=node',
    '--target=node22',
    '--format=esm',
    '--packages=external',
    `--outfile=${path.join(appDir, 'room-worker.mjs')}`,
    '--log-level=warning',
  ]);
}

log('Ставлю только production-зависимости сервера');
await rm(stageDir, { recursive: true, force: true });
await mkdir(stageDir, { recursive: true });
const packageVersion = async name => {
  const manifest = JSON.parse(
    await readFile(
      path.join(root, 'node_modules', ...name.split('/'), 'package.json'),
      'utf8',
    ),
  );
  return manifest.version;
};
const runtimePackages = [
  '@prisma/adapter-better-sqlite3',
  '@prisma/client',
  'better-sqlite3',
  'cors',
  'dotenv',
  'express',
  'ws',
];
const runtimeDependencies = {};
for (const name of runtimePackages) {
  runtimeDependencies[name] = await packageVersion(name);
}
await writeFile(
  path.join(stageDir, 'package.json'),
  `${JSON.stringify(
    {
      name: 'tornscape-portable-runtime',
      private: true,
      type: 'module',
      dependencies: runtimeDependencies,
    },
    null,
    2,
  )}\n`,
  'utf8',
);
// legacy-peer-deps не даёт npm притащить необязательные peer-пакеты
// Prisma (prisma/typescript), которые в портативной сборке не нужны.
// better-sqlite3 скачивает готовый нативный модуль своим install-скриптом;
// остальные runtime-пакеты своих install-скриптов не имеют.
runNpm(
  ['install', '--no-audit', '--no-fund', '--legacy-peer-deps'],
  stageDir,
);

log('Копирую зависимости и убираю лишние платформы');
await rename(path.join(stageDir, 'node_modules'), path.join(appDir, 'node_modules'));
const nodeModules = path.join(appDir, 'node_modules');
// npm может как поднять better-sqlite3 в корень, так и оставить его
// вложенным в адаптер — чистим prebuilds там, где он реально оказался.
for (const relative of [
  'better-sqlite3/prebuilds',
  '@prisma/adapter-better-sqlite3/node_modules/better-sqlite3/prebuilds',
]) {
  await keepOnlyWindowsBinding(path.join(nodeModules, ...relative.split('/')));
}
await removeUnusedPrismaWasm(nodeModules);
await rm(stageDir, { recursive: true, force: true });

log('Кладу Node.js и лицензию');
const nodeExe = process.env['NODE_EXE'] || process.execPath;
await copyFile(nodeExe, path.join(appDir, 'node.exe'));
const nodeLicense = path.join(path.dirname(nodeExe), 'LICENSE');
if (await exists(nodeLicense)) {
  await copyFile(nodeLicense, path.join(appDir, 'Node.js-LICENSE.txt'));
}

log('Готовлю базу каталога без тестовых ростеров');
await mkdir(path.join(appDir, 'prisma'), { recursive: true });
const databasePath = path.join(appDir, 'prisma', 'dev.db');
await copyFile(path.join(root, 'prisma', 'dev.db'), databasePath);
await cleanPortableDatabase(databasePath);

const priorsPath = path.join(root, 'data', 'agent-priors.json');
if (await exists(priorsPath)) {
  await mkdir(path.join(appDir, 'data'), { recursive: true });
  const priors = JSON.parse(await readFile(priorsPath, 'utf8'));
  // Не показываем получателю путь к журналам на машине сборки.
  if (priors.source) priors.source.folder = 'portable';
  await writeFile(
    path.join(appDir, 'data', 'agent-priors.json'),
    `${JSON.stringify(priors, null, 2)}\n`,
    'utf8',
  );
}
await mkdir(path.join(appDir, 'logs', 'battle-journal'), { recursive: true });

let commit = '';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
  }).trim();
} catch {
  // Git может быть недоступен при сборке из архива.
}
const version = `Сборка: ${new Date().toLocaleString('ru-RU')}${
  commit ? `, коммит ${commit}` : ''
}`;
await writeFile(path.join(appDir, 'START.bat'), buildStartBat(network), 'utf8');
await writeFile(
  path.join(appDir, 'ПРОЧТИ-МЕНЯ.txt'),
  buildReadme(version, network),
  'utf8',
);
await writeFile(path.join(appDir, 'version.txt'), `${version}\n`, 'utf8');
const changelogPath = path.join(root, 'CHANGELOG.md');
if (await exists(changelogPath)) {
  await copyFile(changelogPath, path.join(appDir, 'CHANGELOG.md'));
}

log('Пакую ZIP');
await rm(zipPath, { force: true });
run('powershell.exe', [
  '-NoProfile',
  '-Command',
  `$ErrorActionPreference='Stop'; Compress-Archive -LiteralPath '${appDir.replace(/'/g, "''")}' -DestinationPath '${zipPath.replace(/'/g, "''")}' -Force`,
]);

const zipStat = await stat(zipPath);
log(`Готово: ${zipPath}`);
console.log(`Размер ZIP: ${(zipStat.size / 1024 / 1024).toFixed(1)} МБ`);
console.log(`Папка для проверки: ${appDir}`);
