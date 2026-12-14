import React, { lazy } from 'react';

const RELOAD_GUARD_KEY = 'imss_chunk_reload_at';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('ChunkLoadError')
  );
}

/**
 * Wraps React.lazy with automatic transient retries and a single guarded
 * reload fallback if a deployed chunk hash changed out from under an open tab.
 */
export function lazyWithRetry<T extends React.ComponentType<any>>(
  importer: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    const delays = [250, 750, 1600];
    let lastError: unknown;

    for (let attempt = 0; attempt <= delays.length; attempt++) {
      try {
        const mod = await importer();
        try {
          sessionStorage.removeItem(RELOAD_GUARD_KEY);
        } catch {
          // ignore sessionStorage errors
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
        }
      }
    }

    if (typeof window !== 'undefined' && isChunkLoadError(lastError)) {
      try {
        const lastReload = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || '0');
        const now = Date.now();
        // Only auto-reload once within a 15-second window to prevent reload loops
        if (!lastReload || now - lastReload > 15000) {
          sessionStorage.setItem(RELOAD_GUARD_KEY, String(now));
          window.location.reload();
          // Keep Suspense pending while browser reloads
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // fall through to ErrorBoundary
      }
    }

    throw lastError;
  });
}
