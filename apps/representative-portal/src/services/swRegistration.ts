/**
 * Service Worker & Background Sync API registration helper.
 * Falls back safely when Service Worker or Background Sync APIs are unavailable.
 */

export const BG_SYNC_TAG = 'project-arrow-offline-sync';

interface SyncManagerLike {
  register: (tag: string) => Promise<void>;
}

interface SyncCapableRegistration extends ServiceWorkerRegistration {
  sync?: SyncManagerLike;
}

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

/** Check whether the browser exposes the Background Sync API. */
export function isBackgroundSyncSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'SyncManager' in window
  );
}

/** Register `/sw.js` once for offline shell caching and Background Sync support. */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }

  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js', { scope: '/' })
      .catch(() => null);
  }

  return swRegistrationPromise;
}

/** Ask the Service Worker to schedule a Background Sync flush when connectivity returns. */
export async function requestBackgroundSync(tag: string = BG_SYNC_TAG): Promise<boolean> {
  if (!isBackgroundSyncSupported()) return false;
  try {
    const registration = (await navigator.serviceWorker.ready) as SyncCapableRegistration;
    if (registration?.sync) {
      await registration.sync.register(tag);
      return true;
    }
  } catch {
    // Graceful fallback: online/health-check listeners in App.tsx will still flush the queue
  }
  return false;
}

/** Listen for Background Sync wake-up messages posted from `/sw.js`. */
export function subscribeToServiceWorkerSync(onTrigger: () => void): () => void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return () => {};
  }

  const handler = (event: MessageEvent) => {
    if (event.data && event.data.type === 'ARROW_BG_SYNC_TRIGGER') {
      onTrigger();
    }
  };

  navigator.serviceWorker.addEventListener('message', handler);
  return () => {
    navigator.serviceWorker.removeEventListener('message', handler);
  };
}
