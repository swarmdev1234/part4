import { spawn } from 'node:child_process';

const processes = [
  spawn('npm', ['run', 'dev', '--workspace=@swarmdev/bff'], { stdio: 'inherit', shell: true }),
  spawn('npm', ['run', 'dev', '--workspace=@swarmdev/web'], { stdio: 'inherit', shell: true }),
];

const shutdown = () => {
  for (const child of processes) {
    child.kill('SIGTERM');
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
