// Runs `next build`. On Linux build machines (AWS Amplify) it first raises the open-file limit
// to the allowed maximum and prints both values, because the default limit there was too low
// for this app ("EMFILE: too many open files"). On Windows/macOS it just runs `next build`.
import { spawnSync } from 'node:child_process';

const result =
  process.platform === 'linux'
    ? spawnSync(
        'sh',
        [
          '-c',
          [
            'echo "[build] open-file limit before: soft=$(ulimit -Sn) hard=$(ulimit -Hn)"',
            'ulimit -n "$(ulimit -Hn)" 2>/dev/null || ulimit -n 65536 2>/dev/null || ulimit -n 8192 2>/dev/null || true',
            'echo "[build] open-file limit now: soft=$(ulimit -Sn)"',
            'exec next build',
          ].join('; '),
        ],
        { stdio: 'inherit' },
      )
    : spawnSync('next', ['build'], { stdio: 'inherit', shell: true });

if (result.error) {
  console.error(result.error);
  process.exit(1);
}
process.exit(result.status ?? 1);
