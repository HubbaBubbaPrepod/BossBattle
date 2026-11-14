import { spawn } from 'node:child_process';

const environment = { ...process.env };
if (process.platform === 'win32') {
  const windowsRoot = process.env.SystemRoot ?? 'C:\\Windows';
  environment.PATH = `${windowsRoot}\\System32;${process.env.PATH ?? ''}`;
}

const preparation = spawn(
  process.execPath,
  [
    'node_modules/turbo/bin/turbo',
    'run',
    'build',
    '--filter=@boss-battle/domain',
    '--filter=@boss-battle/twitch',
    '--filter=@boss-battle/database',
  ],
  { env: environment, stdio: 'inherit' },
);

preparation.on('error', (error) => {
  console.error('Failed to prepare shared packages for development:', error);
  process.exit(1);
});

preparation.on('exit', (code, signal) => {
  if (signal !== null) process.kill(process.pid, signal);
  if (code !== 0) process.exit(code ?? 1);

  const child = spawn(
    process.execPath,
    ['node_modules/turbo/bin/turbo', 'run', 'dev', '--env-mode=loose'],
    { env: environment, stdio: 'inherit' },
  );
  child.on('error', (error) => {
    console.error('Failed to start development services:', error);
    process.exit(1);
  });
  child.on('exit', (childCode, childSignal) => {
    if (childSignal !== null) process.kill(process.pid, childSignal);
    else process.exit(childCode ?? 1);
  });
});
