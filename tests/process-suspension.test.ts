/* Custom gdluxx process controls, GPL-2.0. */
import { describe, expect, test, vi } from 'vitest';
import {
  parseProcessStat,
  captureProcessIdentity,
  signalJobGroup,
} from '../src/lib/server/jobs/processSuspension';
import { spawn } from 'node:child_process';

function statLine() {
  return '42 (name with ) inside) S 1 42 42 ' + Array(15).fill('0').join(' ') + ' 12345';
}

describe('process suspension', () => {
  test('parses group, session and start time even with parentheses in the name', () => {
    expect(parseProcessStat(statLine())).toEqual({
      state: 'S',
      parent: 1,
      group: 42,
      session: 42,
      startTime: '12345',
    });
  });
  test('rejects truncated stat records', () => {
    expect(() => parseProcessStat('42 (bad) S')).toThrow();
  });
  test('never captures the server process or PID 1', () => {
    expect(captureProcessIdentity(process.pid)).toBeUndefined();
    expect(captureProcessIdentity(1)).toBeUndefined();
  });
  test.skipIf(process.platform !== 'linux')(
    'suspends and resumes an isolated child group',
    async () => {
      const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
        detached: true,
        stdio: 'ignore',
      });
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()));
      try {
        const identity = captureProcessIdentity(child.pid!);
        expect(identity).toBeDefined();
        signalJobGroup(identity!, 'SIGSTOP');
        const { readFileSync } = await import('node:fs');
        await vi.waitFor(() =>
          expect(parseProcessStat(readFileSync(`/proc/${child.pid}/stat`, 'utf8')).state).toBe('T'),
        );
        expect(() => signalJobGroup({ ...identity!, startTime: '-1' }, 'SIGCONT')).toThrow();
        signalJobGroup(identity!, 'SIGCONT');
        await vi.waitFor(() =>
          expect(parseProcessStat(readFileSync(`/proc/${child.pid}/stat`, 'utf8')).state).not.toBe(
            'T',
          ),
        );
      } finally {
        child.kill('SIGKILL');
        await exited;
      }
    },
  );
});
