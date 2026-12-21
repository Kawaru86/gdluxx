/*
 * Copyright (C) 2025 jsouthgb
 *
 * This file is part of gdluxx.
 *
 * gdluxx is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 2 (GPL-2.0),
 * as published by the Free Software Foundation.
 */

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Validate before any authenticated server request, including background jobs. */
export function normalizeServerUrl(value: string): string {
  const input = value.trim();
  if (!input) throw new Error('Server URL is required');
  if (!/^https?:\/\/[^/]/i.test(input)) {
    throw new Error('Enter a full HTTP or HTTPS server URL (including the scheme)');
  }
  if (/[\u0000-\u0020\u007f\\]/.test(input)) {
    throw new Error('Invalid server URL format');
  }

  let parsed: URL;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error('Invalid server URL format');
  }
  if (parsed.username || parsed.password || (input.split('/')[2] ?? '').includes('@')) {
    throw new Error('Do not include credentials in the server URL; use the API key field');
  }
  if (input.includes('?') || input.includes('#')) {
    throw new Error('Server URL must not contain a query or fragment');
  }
  if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error('HTTPS is required for remote gdluxx servers, including LAN and NAS addresses');
  }
  return parsed.href.replace(/\/+$/, '');
}
