// Runs the backend and worker tests against docker-compose.test.yaml rather than the dev stack:
// starts it, migrates, tests, and always tears it down. Usage: pnpm test:integration [vitest args]
import { spawn } from 'node:child_process';

const COMPOSE = ['compose', '-f', 'docker-compose.test.yaml'];

// Matches the ports in docker-compose.test.yaml. Set here, so the apps' .env files (loaded by
// vitest through dotenv, which never overrides) can't point the tests at the dev database.
const TEST_ENV = {
  ...process.env,
  DATABASE_URL: 'postgres://diplomacy:diplomacy@localhost:5433/diplomacy',
  REDIS_URL: 'redis://localhost:6380',
};

// Ctrl+C reaches the running step as well; this process waits for it to stop, then tears down.
process.on('SIGINT', () => {});

let status: number;
try {
  await run('docker', [...COMPOSE, 'up', '--detach', '--wait']);
  await run('pnpm', ['--filter', '@diplomacy/db', 'migrate']);
  status = await run(
    'pnpm',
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
  await run('docker', [...COMPOSE, 'down', '--volumes'], { allowFailure: true });
}
process.exit(status);

function run(
  command: string,
  args: string[],
  { allowFailure = false }: { allowFailure?: boolean } = {},
): Promise<number> {
  return new Promise((resolve, reject) => {
    // pnpm is a .cmd shim on Windows, which only runs through a shell.
    const child = spawn(command, args, {
      env: TEST_ENV,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      const exitCode = code ?? 1;
      if (exitCode !== 0 && !allowFailure) {
        reject(new Error(`${command} ${args.join(' ')} exited with ${exitCode}`));
      } else {
        resolve(exitCode);
      }
    });
  });
}
