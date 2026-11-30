import { BackendClient } from '../domain/ports';
import { MockBackendClient } from './mock_client';
import { TauriBackendClient } from './tauri_client';

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

/**
 * Resolves the appropriate `BackendClient` for the current runtime environment.
 *
 * @returns `TauriBackendClient` inside Tauri desktop, or `MockBackendClient` in browser dev/test.
 */
export function createBackendClient(): BackendClient {
  const isTauri = typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
  return isTauri ? new TauriBackendClient() : new MockBackendClient();
}
