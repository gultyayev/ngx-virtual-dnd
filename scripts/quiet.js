// Keep successful test runs out of agent transcripts. Preserve the runner's
// exit status and the complete log for diagnostics, including startup errors.
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'vdnd-tests-'));
const log = join(dir, 'output.log');
const fd = openSync(log, 'w');
const [command, ...args] = process.argv.slice(2);
const result = spawnSync(
  process.execPath,
  [process.env.npm_execpath, '--silent', 'run', command, '--', ...args],
  { stdio: ['ignore', fd, fd], env: { ...process.env, NO_COLOR: '1' } },
);
closeSync(fd);
if (result.status === 0) {
  rmSync(dir, { recursive: true });
} else {
  const output = readFileSync(log, 'utf8').trimEnd().split(/\r?\n/);
  // Keep the first failure if a browser launch dumped a long stack or many workers failed.
  const first = output.findIndex((line) =>
    /\bFAIL\b|\bError:|\[ERROR\]|error TS\d+|^\s*1\) \[/.test(line),
  );
  const start = first < 0 ? Math.max(0, output.length - 20) : first;
  console.error(
    output
      .slice(start)
      .filter(
        (line) =>
          !/^(?:\s*(?:<launch|Browser logs:|Call log:|at |Serialized Error:|[-·]+$)|\s*- \[pid=)/.test(
            line,
          ),
      )
      .slice(0, 20)
      .map((line) => line.slice(0, 320))
      .join('\n'),
  );
  if (result.error) console.error(result.error.message);
  if (result.signal) console.error(`Stopped by ${result.signal}`);
  console.error(`Full log: ${log}`);
  process.exitCode = result.status ?? 1;
}
