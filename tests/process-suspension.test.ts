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

test.skipIf(process.platform !== 'linux')(
  'suspends a real node-pty job and its child',
  async () => {
    const { spawn: spawnPty } = await import('@homebridge/node-pty-prebuilt-multiarch');
    const { readFileSync } = await import('node:fs');
    const script = `const {spawn}=require('node:child_process');
    const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});
    console.log('CHILD_PID='+child.pid); setInterval(()=>{},1000);`;
    const pty = spawnPty(process.execPath, ['-e', script], {
      name: 'xterm',
      cols: 80,
      rows: 24,
      cwd: process.cwd(),
      env: process.env,
    });
    let output = '';
    let childPid: number | undefined;
    let identity: ReturnType<typeof captureProcessIdentity>;
    const dataListener = pty.onData((data) => {
      output += data;
    });
    const exited = new Promise<void>((resolve) => pty.onExit(() => resolve()));
    const readStat = (pid: number) => parseProcessStat(readFileSync(`/proc/${pid}/stat`, 'utf8'));
    try {
      await vi.waitFor(
        () => {
          childPid = Number(output.match(/CHILD_PID=(\d+)/)?.[1]);
          expect(childPid).toBeGreaterThan(1);
        },
        { timeout: 3000 },
      );
      identity = captureProcessIdentity(pty.pid);
      expect(identity).toBeDefined();
      expect(readStat(childPid!).group).toBe(pty.pid);
      signalJobGroup(identity!, 'SIGSTOP');
      await vi.waitFor(() => {
        expect(readStat(pty.pid).state).toBe('T');
        expect(readStat(childPid!).state).toBe('T');
      });
      signalJobGroup(identity!, 'SIGCONT');
      await vi.waitFor(() => {
        expect(readStat(pty.pid).state).not.toBe('T');
        expect(readStat(childPid!).state).not.toBe('T');
      });
    } finally {
      dataListener.dispose();
      try {
        if (identity) signalJobGroup(identity, 'SIGKILL');
        else {
          if (childPid && Number.isSafeInteger(childPid)) {
            try {
              if (readStat(childPid).parent === pty.pid) process.kill(childPid, 'SIGKILL');
            } catch {
              /* exited */
            }
          }
          pty.kill('SIGKILL');
        }
      } catch {
        /* process may have already exited */
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          exited,
          new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error('PTY did not exit after cleanup')), 2000);
          }),
        ]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
  },
  10000,
);
