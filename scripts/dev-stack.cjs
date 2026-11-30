const { spawn, spawnSync } = require('node:child_process');
const { existsSync, readFileSync } = require('node:fs');
const { parse } = require('dotenv');
const { resolve } = require('node:path');

const backend = resolve(__dirname, '..');
const frontend = resolve(
  process.env.FRONTEND_PROJECT_DIR ||
    (existsSync(resolve(backend, '..', 'frontend', 'package.json'))
      ? resolve(backend, '..', 'frontend')
      : resolve(backend, '..', '..', 'frontend', 'frontend')),
);
const npm = process.env.npm_execpath;
if (!npm || !existsSync(resolve(frontend, 'package.json'))) {
  console.error(
    'Ejecuta npm run dev:full desde el backend y verifica FRONTEND_PROJECT_DIR.',
  );
  process.exit(1);
}
for (const cwd of [backend, frontend]) {
  if (!existsSync(resolve(cwd, 'node_modules'))) {
    console.error(`Faltan dependencias: ejecuta npm ci en ${cwd}`);
    process.exit(1);
  }
}
const envPath = resolve(backend, '.env');
const backendEnv = existsSync(envPath) ? parse(readFileSync(envPath)) : {};
const backendPort = Number(process.env.PORT || backendEnv.PORT || 3000);
if (!Number.isInteger(backendPort) || backendPort < 1 || backendPort > 65535) {
  console.error('PORT del backend debe ser un puerto válido');
  process.exit(1);
}
const localBackendURL = `http://localhost:${backendPort}`;
const children = [];
let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.pid || child.exitCode !== null) continue;
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else child.kill('SIGTERM');
  }
  process.exitCode = code;
}
process.on('SIGINT', () => stop());
process.on('SIGTERM', () => stop());
console.log(
  `Backend: ${backend}\nFrontend: ${frontend}\nCtrl+C detiene ambos proyectos.`,
);
for (const [cwd, script] of [
  [backend, 'start:dev'],
  [frontend, 'dev'],
]) {
  const child = spawn(process.execPath, [npm, 'run', script], {
    cwd,
    stdio: 'inherit',
    windowsHide: true,
    env:
      cwd === frontend
        ? {
            ...process.env,
            API_URL: localBackendURL,
            PUBLIC_API_URL: localBackendURL,
            PUBLIC_ASSET_URL: localBackendURL,
          }
        : process.env,
  });
  children.push(child);
  child.on('error', (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on('exit', (code) => {
    if (!stopping) stop(code ?? 1);
  });
}
