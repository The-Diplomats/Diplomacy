// Runs the backend and worker tests against docker-compose.test.yaml rather than the dev stack:
// starts it, migrates, tests, and always tears it down. Usage: pnpm test:integration [vitest args]
import { type ChildProcess, spawn } from 'node:child_process';

const COMPOSE = ['compose', '-f', 'docker-compose.test.yaml'];

// Matches the ports in docker-compose.test.yaml. Set here, so the apps' .env files (loaded by
// vitest through dotenv, which never overrides) can't point the tests at the dev database.
const TEST_ENV = {
  ...process.env,
  DATABASE_URL: 'postgres://diplomacy:diplomacy@localhost:5433/diplomacy',
  REDIS_URL: 'redis://localhost:6380',
};

// Under `pnpm test:integration` this is pnpm's own JavaScript entry. Running it with Node needs no
// shell, which on Windows would join a quoted argument like `-t "creates a game"` back into words.
const PNPM_ENTRY = process.env.npm_execpath;

let active: ChildProcess | undefined;
let tearingDown = false;

// Ctrl+C reaches the running step as well; this process waits for it to stop, then tears down.
process.on('SIGINT', () => {});
// A SIGTERM goes to this process alone, so it's passed on to stop the step the same way, but not
// to the teardown, which it would cut short.
process.on('SIGTERM', () => {
  if (!tearingDown) {
    active?.kill('SIGTERM');
  }
});

let status: number | undefined;
try {
  await run('docker', [...COMPOSE, 'up', '--detach', '--wait']);
  await pnpm(['--filter', '@diplomacy/db', 'migrate']);
  status = await pnpm(
    // A path filter usually matches files in only one of the two apps; the other has none to run.
    [
      '--filter',
      'backend',
      '--filter',
      'worker',
      'test',
      '--passWithNoTests',
      ...process.argv.slice(2),
    ],
    { allowFailure: true },
  );
} finally {
  tearingDown = true;
  const teardown = await run('docker', [...COMPOSE, 'down', '--volumes'], { allowFailure: true });
  if (teardown !== 0) {
    console.error('Tearing down docker-compose.test.yaml failed; check `docker ps`.');
    // Passing tests still fail the run if the containers may be left behind.
    if (status === 0) {
      status = teardown;
    }
  }
}
process.exit(status ?? 1);

function pnpm(args: string[], options?: { allowFailure?: boolean }): Promise<number> {
  return PNPM_ENTRY
    ? run(process.execPath, [PNPM_ENTRY, ...args], options)
    : run('pnpm', args, options);
}

function run(
  command: string,
  args: string[],
  { allowFailure = false }: { allowFailure?: boolean } = {},
): Promise<number> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: TEST_ENV, stdio: 'inherit' });
    active = child;
    child.on('error', reject);
    child.on('exit', (code) => {
      active = undefined;
      const exitCode = code ?? 1;
      if (exitCode !== 0 && !allowFailure) {
        reject(new Error(`${command} ${args.join(' ')} exited with ${exitCode}`));
      } else {
        resolve(exitCode);
      }
    });
  });
}
