import React, { useEffect, useState } from 'react';
import { Download, ExternalLink, RefreshCw, ShieldAlert, X } from 'lucide-react';
import type { AppUpdateInfo } from '../services/updater';
import { formatBytes } from '../services/storage';
import {
  canInstallNativeUpdates,
  downloadNativeUpdate,
  installNativeDownloadedUpdate,
  isNativeAndroid,
  listenNativeUpdateProgress,
  openNativeInstallPermissionSettings,
} from '../services/notifications';

interface UpdateModalProps {
  update: AppUpdateInfo;
  onDismiss: () => void;
  onLater: () => void;
  onToast: (msg: string) => void;
}

type UpdatePhase = 'idle' | 'downloading' | 'needs-permission' | 'ready' | 'error';

export const UpdateModal: React.FC<UpdateModalProps> = ({
  update,
  onDismiss,
  onLater,
  onToast,
}) => {
  const [phase, setPhase] = useState<UpdatePhase>('idle');
  const [percent, setPercent] = useState(0);
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [totalBytes, setTotalBytes] = useState(update.sizeBytes || 0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let unsub: (() => void) | null = null;
    void listenNativeUpdateProgress((ev) => {
      setReceivedBytes(ev.received);
      if (ev.total > 0) setTotalBytes(ev.total);
      setPercent(Math.max(0, Math.min(100, ev.percent)));
    }).then((fn) => {
      unsub = fn;
    });
    return () => {
      unsub?.();
    };
  }, []);

  // Automatically detect when user returns from Android "Install unknown apps" Settings
  useEffect(() => {
    if (phase !== 'needs-permission' || !isNativeAndroid()) return;
    const recheck = () => {
      void canInstallNativeUpdates().then((allowed) => {
        if (allowed) {
          setPhase('ready');
          void installNativeDownloadedUpdate().then((res) => {
            if (res.launched) {
              onToast('Opening Android installer…');
            }
          });
        }
      });
    };
    window.addEventListener('textify-resume', recheck);
    const onVis = () => {
      if (!document.hidden) recheck();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('textify-resume', recheck);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [phase, onToast]);

  const launchInstall = async () => {
    const res = await installNativeDownloadedUpdate();
    if (res.needsPermission) {
      setPhase('needs-permission');
      return;
    }
    if (!res.launched) {
      setPhase('error');
      setErrorMsg(res.error || 'Could not launch Android installer.');
      return;
    }
    setPhase('ready');
    onToast('Opening Android installer…');
  };

  const handlePrimary = async () => {
    if (!isNativeAndroid()) {
      window.open(update.downloadUrl, '_blank', 'noopener,noreferrer');
      onDismiss();
      return;
    }

    if (phase === 'needs-permission') {
      await openNativeInstallPermissionSettings();
      return;
    }

    if (phase === 'ready') {
      await launchInstall();
      return;
    }

    setErrorMsg(null);
    setPhase('downloading');
    setPercent(0);
    setReceivedBytes(0);
    setTotalBytes(update.sizeBytes || 0);

    try {
      const dl = await downloadNativeUpdate(update.downloadUrl, update.sizeBytes || 0);
      setPercent(100);
      if (!dl.canInstall) {
        setPhase('needs-permission');
        return;
      }
      await launchInstall();
    } catch (err) {
      setPhase('error');
      setErrorMsg(err instanceof Error ? err.message : 'Download failed. Please try again.');
    }
  };

  const sizeLabel = totalBytes > 0 ? formatBytes(totalBytes) : 'APK';

  return (
    <div
      className="sheet-backdrop absolute inset-0 z-[70] flex items-center justify-center bg-black/40 p-5 backdrop-blur-[2px]"
      onClick={() => {
        if (phase !== 'downloading') onDismiss();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-pop w-full max-w-[340px] rounded-3xl bg-[var(--bg-surface)] p-5 shadow-2xl ring-1 ring-[var(--border-subtle)]"
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-peach)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--ink-brand)]">
              Update available · {sizeLabel}
            </span>
            <h2 className="mt-2 text-[20px] font-extrabold text-[var(--ink-brand)] leading-tight">
              Textify {update.tag}
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[var(--ink-secondary)]">
              You have v{update.installedVersion} — updates in place without losing chats
            </p>
          </div>
          {phase !== 'downloading' && (
            <button
              type="button"
              onClick={onDismiss}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] shrink-0"
              aria-label="Close update dialog"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {update.notes && (
          <div className="mt-3 max-h-32 overflow-y-auto rounded-2xl bg-[var(--bg-card)] px-3.5 py-2.5 text-[12.5px] leading-relaxed text-[var(--ink-secondary)] whitespace-pre-wrap">
            {update.notes}
          </div>
        )}

        {phase === 'downloading' && (
          <div className="mt-4 space-y-2">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--bg-peach)]">
              <div
                className="h-full rounded-full bg-[var(--accent)] transition-all duration-150"
                style={{ width: `${Math.max(4, percent)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[12px] font-semibold text-[var(--ink-secondary)] tabular-nums">
              <span>Downloading… {percent}%</span>
              <span>
                {formatBytes(receivedBytes)}
                {totalBytes > 0 ? ` / ${formatBytes(totalBytes)}` : ''}
              </span>
            </div>
          </div>
        )}

        {phase === 'needs-permission' && (
          <div className="mt-3 flex items-start gap-2 rounded-2xl bg-[var(--bg-peach)] px-3 py-2.5 text-[12px] text-[var(--ink-brand)]">
            <ShieldAlert size={16} className="mt-0.5 shrink-0" />
            <span>
              Download complete! Enable <strong>Install unknown apps</strong> for Textify once, then return here to install.
            </span>
          </div>
        )}

        {errorMsg && (
          <p className="mt-3 rounded-xl bg-[var(--bg-danger-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
            {errorMsg}
          </p>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={phase === 'downloading'}
            onClick={onLater}
            className="rounded-xl bg-[var(--bg-card)] py-2.5 text-[14px] font-bold text-[var(--ink-primary)] disabled:opacity-50 pressable"
          >
            Later
          </button>
          <button
            type="button"
            disabled={phase === 'downloading'}
            onClick={() => void handlePrimary()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--accent)] py-2.5 text-[14px] font-bold text-white shadow-sm disabled:opacity-60 pressable"
          >
            {phase === 'downloading' ? (
              <>
                <RefreshCw size={15} className="animate-spin" />
                <span>{percent}%</span>
              </>
            ) : phase === 'needs-permission' ? (
              <>
                <ExternalLink size={15} />
                <span>Allow &amp; Install</span>
              </>
            ) : phase === 'ready' ? (
              <>
                <Download size={15} />
                <span>Install now</span>
              </>
            ) : (
              <>
                <Download size={15} />
                <span>{phase === 'error' ? 'Retry' : 'Update now'}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
