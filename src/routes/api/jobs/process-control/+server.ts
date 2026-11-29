/* Custom gdluxx process controls, GPL-2.0. */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createApiError, handleApiError } from '$lib/server/api-utils';
import { requireUser } from '$lib/server/auth/requireUser';
import { jobManager } from '$lib/server/jobs/jobManager';
import { serverLogger as logger } from '$lib/server/logger';

function stateResponse(failedIds: string[] = []): Response {
  return json(
    { ...jobManager.getProcessControlState(), failedIds },
    {
      headers: { 'Cache-Control': 'no-store' },
    },
  );
}

export const GET: RequestHandler = async ({ locals }) => {
  requireUser(locals);
  try {
    await jobManager.whenReady();
    return stateResponse();
  } catch (error) {
    return handleApiError(error as Error);
  }
};

export const POST: RequestHandler = async ({ request, locals, url }) => {
  requireUser(locals);
  try {
    if (process.platform !== 'linux')
      return createApiError('Process suspension requires Linux.', 409);
    const origin = request.headers.get('origin');
    if (origin !== null && origin !== url.origin)
      return createApiError('Invalid request origin.', 403);
    if (request.headers.get('content-type')?.split(';')[0].trim() !== 'application/json') {
      return createApiError('Expected application/json.', 415);
    }
    const body: unknown = await request.json().catch(() => null);
    if (
      !body ||
      typeof body !== 'object' ||
      !('paused' in body) ||
      typeof body.paused !== 'boolean'
    ) {
      return createApiError('Expected a boolean paused field.', 400);
    }
    const all = 'all' in body && body.all === true;
    const jobId = 'jobId' in body && typeof body.jobId === 'string' ? body.jobId : undefined;
    if ((all && 'jobId' in body) || (!all && (!jobId || 'all' in body))) {
      return createApiError('Specify either all: true or a jobId.', 400);
    }
    await jobManager.whenReady();
    if (all) return stateResponse(jobManager.setAllJobsSuspended(body.paused));
    if (!body.paused && jobManager.isAllJobsHeld()) {
      return createApiError('Use Resume All to release the global download hold.', 409);
    }
    try {
      if (!jobManager.setJobSuspended(jobId!, body.paused)) {
        return createApiError('Job is not running or its process cannot be controlled yet.', 409);
      }
    } catch (error) {
      logger.warn('Could not signal job process group:', error);
      return createApiError(
        'Could not control the job process. Refresh and check its status.',
        409,
      );
    }
    return stateResponse();
  } catch (error) {
    return handleApiError(error as Error);
  }
};
