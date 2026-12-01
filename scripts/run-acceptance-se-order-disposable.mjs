import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const serverDir = fileURLToPath(new URL('../server/', import.meta.url));
const pgBin = process.env.RONCIN_ACCEPTANCE_PG_BIN || '/usr/lib/postgresql/18/bin';
const bootstrap = {
  username: 'acceptance-se-bootstrap',
  password: randomBytes(24).toString('base64url'),
};
// 子进程只接收工具链所需变量和本次生成的配置，避免继承业务库及集成凭据。
const toolEnv = {
  ...Object.fromEntries(
    ['PATH', 'HOME', 'LANG', 'GOCACHE', 'GOMODCACHE', 'GOPATH', 'GOTOOLCHAIN']
      .filter((key) => process.env[key] !== undefined)
      .map((key) => [key, process.env[key]]),
  ),
  PGPASSFILE: '/dev/null',
};

function start(command, args, options = {}) {
  const { capture, input, onLine, env = toolEnv } = options;
  const child = spawn(command, args, {
    cwd: serverDir,
    detached: true,
    env,
    stdio: [input === undefined ? 'ignore' : 'pipe', capture || onLine ? 'pipe' : 'ignore', 'ignore'],
  });
  let output = '';
  if (capture) child.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
  if (onLine) createInterface({ input: child.stdout }).on('line', onLine);
  child.stdin?.on('error', () => {});
  child.stdin?.end(input);
  const done = new Promise((resolve) => {
    child.once('error', (error) => resolve({ error }));
    child.once('close', (code, signal) => resolve({ code, signal, output }));
  });
  return { child, done };
}

function signalGroup(task, signal) {
  if (!task.child.pid) return false;
  try {
    process.kill(-task.child.pid, signal);
    return true;
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
    return false;
  }
}

async function stop(task, signal) {
  signalGroup(task, signal);
  await Promise.race([task.done, delay(8_000, null, { ref: false })]);
  // 进程组可能仍有子进程，即使 leader 已退出也要确认整个组离开。
  signalGroup(task, 'SIGKILL');
  await task.done;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (!signalGroup(task, 0)) return;
    await delay(100);
  }
  throw new Error(`临时进程组 ${task.child.pid} 未退出`);
}

async function waitReady(task, probe, signal, label) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    signal.throwIfAborted();
    if (task.child.exitCode !== null || task.child.signalCode !== null || !task.child.pid) {
      throw new Error(`${label}在就绪前退出`);
    }
    if (await probe()) return;
    await delay(250, null, { signal });
  }
  throw new Error(`${label}就绪超时`);
}

export async function withDisposablePostgres(run, stages) {
  assert(process.platform === 'linux' && userInfo().uid !== 0, '请使用 Linux 非 root 用户运行 PostgreSQL 18 验收');
  const controller = new AbortController();
  const { signal } = controller;
  const tasks = new Map();
  const abort = (name) => controller.abort(new Error(`收到 ${name}，验收中止`));
  const onInterrupt = () => abort('SIGINT');
  const onTerminate = () => abort('SIGTERM');
  process.on('SIGINT', onInterrupt);
  process.on('SIGTERM', onTerminate);

  let directory;
  let failure;
  stages.environment = { result: 'RUNNING' };

  async function command(label, executable, args, options) {
    signal.throwIfAborted();
    const task = start(executable, args, options);
    tasks.set(task, 'SIGTERM');
    let cancel;
    const cancellation = new Promise((resolve) => { cancel = resolve; });
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const result = await Promise.race([task.done, cancellation]);
      signal.throwIfAborted();
      if (result.error || result.code !== 0) {
        throw new Error(`${label}失败（${result.error?.code ?? result.signal ?? result.code}）`);
      }
      return result.output?.trim();
    } finally {
      signal.removeEventListener('abort', cancel);
      if (!signal.aborted) tasks.delete(task);
    }
  }

  try {
    const version = await command('读取 PostgreSQL 版本', join(pgBin, 'postgres'), ['--version'], { capture: true });
    assert.match(version, /^postgres \(PostgreSQL\) 18\./, '验收要求 PostgreSQL 18');
    directory = await mkdtemp(join(tmpdir(), 'roncin-se-'));
    await chmod(directory, 0o700);
    const pgData = join(directory, 'pg');
    await command('初始化临时 PostgreSQL', join(pgBin, 'initdb'), [
      '-D', pgData, '-U', 'roncin_se', '-A', 'trust', '--no-locale', '-E', 'UTF8',
    ]);

    const pg = start(join(pgBin, 'postgres'), [
      '-D', pgData, '-c', 'listen_addresses=', '-c', `unix_socket_directories=${directory}`,
      '-c', 'unix_socket_permissions=0700',
    ]);
    tasks.set(pg, 'SIGINT');
    const pgArgs = ['-h', directory, '-U', 'roncin_se', '-d', 'postgres'];
    await waitReady(pg, async () => {
      try {
        await command('探测 PostgreSQL', join(pgBin, 'pg_isready'), [...pgArgs, '-q']);
        return true;
      } catch {
        signal.throwIfAborted();
        return false;
      }
    }, signal, 'PostgreSQL');
    const psql = (sql) => command('执行临时库夹具 SQL', join(pgBin, 'psql'), [
      '-XqAt', '-v', 'ON_ERROR_STOP=1', ...pgArgs,
    ], { capture: true, input: sql });
    const env = {
      ...toolEnv,
      DATABASE_SOURCE: `postgresql://roncin_se@/postgres?host=${encodeURIComponent(directory)}&sslmode=disable`,
    };

    // 将直接运行的二进制放在临时目录，关闭服务时可等待实际进程退出。
    for (const entry of ['migrate', 'bootstrap-admin', 'server']) {
      await command(`构建 ${entry}`, 'go', ['build', '-o', join(directory, entry), `./cmd/${entry}`]);
    }
    await command('执行正式 SQL 迁移', join(directory, 'migrate'), ['-dir', 'migrations'], { env });
    await command('初始化临时系统管理员', join(directory, 'bootstrap-admin'), [], {
      env: {
        ...env,
        BOOTSTRAP_ADMIN_USERNAME: bootstrap.username,
        BOOTSTRAP_ADMIN_PASSWORD: bootstrap.password,
        BOOTSTRAP_ADMIN_DISPLAY_NAME: '海运验收夹具管理员',
        BOOTSTRAP_ORGANIZATION_CODE: 'SYSTEM',
      },
    });

    const config = join(directory, 'config.json');
    await writeFile(config, JSON.stringify({
      server: {
        http: { addr: '127.0.0.1:0', timeout: '5s' },
        grpc: { addr: '127.0.0.1:0', timeout: '5s' },
      },
      logging: { level: 'info' },
      data: { database: { driver: 'postgres', source: env.DATABASE_SOURCE, auto_migrate: false } },
      security: {
        session: { cookie_name: 'roncin_se_session', ttl: '2592000s', secure: false, same_site: 'lax' },
      },
    }), { mode: 0o600 });
    let port;
    let startupError;
    // 只使用当前子进程报告的已绑定地址，避免探测或写入其他本地服务。
    const server = start(join(directory, 'server'), ['-conf', config], {
      onLine(line) {
        if (port || !line.includes('"msg":"[HTTP] server listening"')) return;
        try {
          const { addr } = JSON.parse(line);
          const match = /^127\.0\.0\.1:([1-9]\d*)$/u.exec(addr);
          if (!match) throw new Error('Go 服务未绑定 IPv4 回环地址');
          port = Number(match[1]);
        } catch (error) {
          startupError = error;
        }
      },
    });
    tasks.set(server, 'SIGTERM');
    await waitReady(server, async () => {
      if (startupError) throw new Error('无法确认 Go 服务的回环监听地址');
      if (!port) return false;
      try {
        const response = await fetch(`http://127.0.0.1:${port}/health/ready`, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(1_000)]),
        });
        await response.body?.cancel();
        return response.ok;
      } catch {
        signal.throwIfAborted();
        return false;
      }
    }, signal, 'Go 服务');

    stages.environment = { result: 'PASS', postgres: version, formalMigrations: true, loopbackPort: port };
    await run({ baseURL: `http://127.0.0.1:${port}`, signal, bootstrap, psql });
  } catch (error) {
    failure = error;
    if (stages.environment.result === 'RUNNING') {
      stages.environment = { result: 'FAIL', error: error.message };
    }
  } finally {
    const cleanupErrors = [];
    for (const [task, stopSignal] of [...tasks].reverse()) {
      try {
        await stop(task, stopSignal);
      } catch (error) {
        cleanupErrors.push(error);
      }
    }
    try {
      if (directory && cleanupErrors.length === 0) await rm(directory, { recursive: true });
    } catch (error) {
      cleanupErrors.push(error);
    }
    process.off('SIGINT', onInterrupt);
    process.off('SIGTERM', onTerminate);
    stages.cleanup = { result: cleanupErrors.length ? 'FAIL' : 'PASS', temporaryDirectory: directory };
    if (cleanupErrors.length) {
      failure = new AggregateError([...(failure ? [failure] : []), ...cleanupErrors], '临时资源清理失败');
    }
  }
  if (failure) throw failure;
}
