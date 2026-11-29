/* Custom gdluxx process controls, GPL-2.0. */
import { resolve } from '$app/paths';

export interface ProcessControlState {
  supported: boolean;
  allHeld: boolean;
  queuePaused: boolean;
  pausedIds: string[];
  controllableIds: string[];
  pendingIds: string[];
  unpausedIds: string[];
  failedIds: string[];
}

type ControlRequest = { all: true; paused: boolean } | { jobId: string; paused: boolean };

export async function readProcessControls(change?: ControlRequest): Promise<ProcessControlState> {
  const response = await fetch(
    resolve('/api/jobs/process-control'),
    change
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(change),
          cache: 'no-store',
        }
      : { cache: 'no-store' },
  );
  const data = await response.json();
  if (!response.ok) {
    throw new Error(
      typeof data?.error === 'string' ? data.error : `Process control failed (${response.status})`,
    );
  }
  if (
    !data ||
    typeof data.supported !== 'boolean' ||
    typeof data.allHeld !== 'boolean' ||
    typeof data.queuePaused !== 'boolean' ||
    !['pausedIds', 'controllableIds', 'pendingIds', 'unpausedIds', 'failedIds'].every(
      (key) => Array.isArray(data[key]) && data[key].every((id: unknown) => typeof id === 'string'),
    )
  )
    throw new Error('Invalid process control response');
  return data as ProcessControlState;
}
