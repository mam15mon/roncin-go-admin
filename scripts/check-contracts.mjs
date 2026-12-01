import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

// 只复制正式生成流程所需的源文件，避免将本地配置或旧产物带入临时目录。
const generationInputs = [
  'package.json',
  'scripts/generate-permission-keys.mjs',
  'scripts/generate-proto-constants.mjs',
  'server/Makefile',
  'server/go.mod',
  'server/go.sum',
  'server/buf.lock',
  'server/buf*.yaml',
  'server/api/**/*.proto',
  'server/internal/**/*.proto',
  'server/cmd/generate-access-rules/*.go',
  'server/cmd/export-permission-manifest/*.go',
  'server/internal/access/*.go',
  'server/internal/server/access_rules.go',
  'web/package.json',
  'web/scripts/generate-openapi-input.mjs',
  'web/scripts/generate-services.mjs',
];

const contractOutputs = [
  'server/api/**/*.pb.go',
  'server/internal/**/*.pb.go',
  'server/internal/server/access_rules_gen.go',
  'server/openapi.yaml',
  'web/config/openapi.generated.json',
  'web/src/services/roncin/**/*.ts',
  'web/src/enums.generated.ts',
  'web/src/errorReasons.generated.ts',
  'web/src/permissions.generated.ts',
];

function copyFiles(from, to, patterns) {
  for (const entry of globSync(patterns, { cwd: from, withFileTypes: true })) {
    const source = join(entry.parentPath, entry.name);
    const path = relative(from, source);
    if (!entry.isFile()) throw new Error(`契约文件必须是普通文件：${path}`);
    const target = join(to, path);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(source, target);
  }
}

function run(command, args, options, allowedStatuses = [0]) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (!allowedStatuses.includes(result.status)) {
    const status = result.signal ?? result.status;
    const stderr = result.stderr ? `\n${result.stderr.trim()}` : '';
    throw new Error(`${command} ${args.join(' ')} 执行失败（${status}）${stderr}`);
  }
  return result;
}

function checkContracts() {
  const capture = { cwd: repoRoot, stdio: 'pipe', encoding: 'utf8' };
  const expectedBuf = run(
    'make',
    ['-s', '-C', 'server', 'buf-version'],
    capture,
  ).stdout.trim();
  const installedBuf = spawnSync('buf', ['--version'], capture);
  const installedVersion = installedBuf.stdout?.trim() || '不可用';
  if (installedBuf.status !== 0 || installedVersion !== expectedBuf) {
    throw new Error(
      `需要 Buf ${expectedBuf}（当前 ${installedVersion}）。请运行 make -C server init，并确认安装位置在 PATH 中。`,
    );
  }

  const temporaryRoot = mkdtempSync(join(tmpdir(), 'roncin-contracts-'));
  try {
    const source = join(temporaryRoot, 'source');
    const current = join(temporaryRoot, 'current');
    const regenerated = join(temporaryRoot, 'regenerated');
    mkdirSync(current);
    mkdirSync(regenerated);
    copyFiles(repoRoot, current, contractOutputs);
    copyFiles(repoRoot, source, generationInputs);

    for (const directory of [
      'server/api',
      'server/internal',
      'web/config',
      'web/src/services',
    ]) {
      mkdirSync(join(source, directory), { recursive: true });
    }
    symlinkSync(
      realpathSync(join(repoRoot, 'web/node_modules')),
      join(source, 'web/node_modules'),
      'dir',
    );

    run('pnpm', ['run', 'generate:contracts'], {
      cwd: source,
      env: { ...process.env, GOFLAGS: '-mod=readonly', GOWORK: 'off' },
    });
    copyFiles(source, regenerated, contractOutputs);
    const diff = run(
      'git',
      [
        '--no-pager', 'diff', '--no-index', '--no-ext-diff', '--no-textconv',
        '--no-color', '--', 'current', 'regenerated',
      ],
      { cwd: temporaryRoot },
      [0, 1],
    );
    if (diff.status === 1) {
      console.error('发现契约生成物差异。请运行 pnpm run generate:contracts 并检查上述差异。');
    } else {
      console.log('全链路契约生成一致，未发现差异。');
    }
    return diff.status;
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
}

try {
  process.exitCode = checkContracts();
} catch (error) {
  console.error(`契约生成一致性校验失败：${error.message}`);
  process.exitCode = 1;
}
