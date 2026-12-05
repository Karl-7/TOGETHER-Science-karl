// A button that opens the firmware installer: one click picks the board's port and writes Lab Base to it.
import { useState, type ReactNode } from 'react';
import { Cpu } from 'lucide-react';
import { Button, Sheet } from '../design';
import { useT } from '../i18n';
import { releaseSerial } from '../props/kitLink';
import { useBoardChoice, portCount } from './board';
import { firmwareFor, flashSupported, installFirmware, type FlashProgress } from './flash';
import { firmwareMessages } from './messages';
import './firmware.css';

export function FirmwareInstall({ className, iconOnly }: { className?: string; iconOnly?: boolean }) {
  const t = useT(firmwareMessages);
  const [open, setOpen] = useState(false);
  const [progress, setProgress] = useState<FlashProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const board = useBoardChoice((s) => s.board);
  const firmware = firmwareFor(board);
  const busy = !!progress && progress.stage !== 'done';
  const start = async () => {
    setError(null);
    setProgress(null);
    try {
      await installFirmware(setProgress, releaseSerial, firmware);
    } catch (e) {
      setProgress(null);
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  let status: ReactNode = null;
  if (progress?.stage === 'connect') status = t('fw.connect');
  if (progress?.stage === 'write') status = t('fw.write', { pct: String(Math.round(100 * (progress.written ?? 0))) });
  if (progress?.stage === 'restart') status = t('fw.restart');
  if (progress?.stage === 'done') status = t('fw.done');
  return (
    <>
      <button type="button" className={className} aria-label={t('fw.open')} title={t('fw.open')} onClick={() => setOpen(true)}>
        <Cpu size={18} strokeWidth={1.75} aria-hidden="true" />
        {!iconOnly && <span>{t('fw.open')}</span>}
      </button>
      <Sheet
        open={open}
        onClose={() => !busy && setOpen(false)}
        title={t('fw.title')}
        desktop="dialog"
        size="sm"
        footer={
          <Button variant="primary" disabled={busy || !flashSupported()} onClick={() => void start()}>
            {progress?.stage === 'done' ? t('fw.again') : t('fw.install')}
          </Button>
        }
      >
        <div className="fw">
          <p>{t('fw.about')}</p>
          <p>{t('fw.board', { n: portCount(board) })}</p>
          <p>{flashSupported() ? t('fw.steps') : t('fw.unsupported')}</p>
          <p className="fw-meta">{t('fw.version', { chip: firmware.manifest.chip.toUpperCase(), kb: String(Math.round(firmware.manifest.bytes / 1024)), sdk: firmware.manifest.sdk })}</p>
          {progress && (
            <div className="fw-progress" data-stage={progress.stage}>
              <progress max={1} value={progress.stage === 'write' ? progress.written : progress.stage === 'connect' ? undefined : 1} />
              <p role="status">{status}</p>
            </div>
          )}
          {error && (
            <p className="fw-error" role="alert">
              {error}
            </p>
          )}
        </div>
      </Sheet>
    </>
  );
}
