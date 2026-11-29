/*
 * Queue controls for the custom gdluxx fork (GPL-2.0).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { createApiError, handleApiError } from '$lib/server/api-utils';
import { requireUser } from '$lib/server/auth/requireUser';
import { jobManager } from '$lib/server/jobs/jobManager';
import { jobQueue } from '$lib/server/jobs/jobQueue';

function queueResponse(): Response {
  return json({ paused: jobQueue.isPaused() }, { headers: { 'Cache-Control': 'no-store' } });
}

export const GET: RequestHandler = async ({ locals }) => {
  requireUser(locals);
  try {
    await jobManager.whenReady();
    return queueResponse();
  } catch (error) {
    return handleApiError(error as Error);
  }
};

export const POST: RequestHandler = async ({ request, locals }) => {
  requireUser(locals);
  try {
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
    await jobManager.whenReady();
    if (body.paused) {
      jobQueue.pause();
    } else {
      jobQueue.resume();
    }
    return queueResponse();
  } catch (error) {
    return handleApiError(error as Error);
  }
};
