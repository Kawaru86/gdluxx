/* Custom gdluxx process controls, GPL-2.0. */
import { readFileSync } from 'node:fs';

export interface ProcessIdentity {
  pid: number;
  startTime: string;
}

type GroupSignal = 'SIGSTOP' | 'SIGCONT' | 'SIGKILL';

export function parseProcessStat(stat: string) {
  // comm may contain spaces and parentheses. Fields after its final ')' start at field 3.
  const end = stat.lastIndexOf(')');
  if (end < 0) throw new Error('Invalid process stat');
  const fields = stat
    .slice(end + 1)
    .trim()
    .split(/\s+/);
  if (fields.length < 20 || !/^\d+$/.test(fields[19])) throw new Error('Invalid process stat');
  return {
    state: fields[0],
    parent: Number(fields[1]),
    group: Number(fields[2]),
    session: Number(fields[3]),
    startTime: fields[19],
  };
}

function ownedGroup(pid: number) {
  if (
    process.platform !== 'linux' ||
    !Number.isSafeInteger(pid) ||
    pid <= 1 ||
    pid === process.pid
  ) {
    throw new Error('Process suspension requires a Linux child process');
  }
  const stat = parseProcessStat(readFileSync(`/proc/${pid}/stat`, 'utf8'));
  if (
    stat.parent !== process.pid ||
    stat.group !== pid ||
    stat.session !== pid ||
    stat.state === 'Z' ||
    stat.state === 'X'
  ) {
    throw new Error('Process is not a live, isolated job group');
  }
  return stat;
}

export function captureProcessIdentity(pid: number): ProcessIdentity | undefined {
  try {
    return { pid, startTime: ownedGroup(pid).startTime };
  } catch {
    // Unsupported platform or a process that already exited: downloads still work.
    return undefined;
  }
}

export function signalJobGroup(identity: ProcessIdentity, signal: GroupSignal): void {
  const stat = ownedGroup(identity.pid);
  if (stat.startTime !== identity.startTime) throw new Error('Job process identity changed');
  // Negative PID targets only the verified process group, including normal FFmpeg children.
  process.kill(-identity.pid, signal);
}
