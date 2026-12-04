// Connection status for the shell: shown only when offline or when a new version is ready.
import { useSyncExternalStore } from 'react';
import { WifiOff } from 'lucide-react';
import { Button, Tag, cx } from '../design';
import { applyUpdate, getUpdateReady, subscribeUpdate } from './register';
import './offline.css';

const subscribeOnline = (l: () => void) => {
  window.addEventListener('online', l);
  window.addEventListener('offline', l);
  return () => {
    window.removeEventListener('online', l);
    window.removeEventListener('offline', l);
  };
};

/** True while the browser reports a network connection. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);
}

/** True when a newer version is installed and waiting. */
export function useUpdateReady(): boolean {
  return useSyncExternalStore(subscribeUpdate, getUpdateReady, () => false);
}

export function OfflineBadge({ className }: { className?: string }) {
  const online = useOnline();
  const updateReady = useUpdateReady();
  if (online && !updateReady) return null;
  return (
    <div className={cx('offline-badge', className)} role="status" aria-live="polite">
      {!online && (
        <Tag tone="warn" icon={<WifiOff />}>
          Offline · installed experiments still work
        </Tag>
      )}
      {online && updateReady && (
        <Button size="sm" variant="quiet" onClick={applyUpdate}>
          Update available · Reload
        </Button>
      )}
    </div>
  );
}
