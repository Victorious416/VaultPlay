import {
  CheckCircle2,
  FolderOpen,
  HardDrive,
  Info,
  KeyRound,
  Loader2,
  X,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { IgdbStatusResponse, SetupStatusResponse } from '../../shared/types';
import { apiClient } from '../api/client';

interface OnboardingModalProps {
  step: 'storage' | 'igdb' | null;
  setupStatus: SetupStatusResponse | null;
  onSelectStorage: (mode: 'portable' | 'appdata') => Promise<void>;
  onStatusUpdated: (status: IgdbStatusResponse) => void;
  onSkipIgdb: () => void;
}

export function OnboardingModal({
  step,
  setupStatus,
  onSelectStorage,
  onStatusUpdated,
  onSkipIgdb,
}: OnboardingModalProps) {
  const [selectedMode, setSelectedMode] = useState<'portable' | 'appdata'>('portable');
  const [savingStorage, setSavingStorage] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);

  const [testingCreds, setTestingCreds] = useState(false);
  const [igdbFeedback, setIgdbFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  if (!step) return null;

  const handleConfirmStorage = async () => {
    setSavingStorage(true);
    setStorageError(null);
    try {
      await onSelectStorage(selectedMode);
    } catch (err) {
      setStorageError(
        err instanceof Error ? err.message : 'Failed to initialize selected storage folder.'
      );
    } finally {
      setSavingStorage(false);
    }
  };

  const handleTestIgdb = async () => {
    setTestingCreds(true);
    setIgdbFeedback(null);
    try {
      const res = await apiClient.testIgdbConnection();
      setIgdbFeedback({ ok: res.ok, text: res.message });
      onStatusUpdated(res.status);
    } catch (err) {
      setIgdbFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingCreds(false);
    }
  };

  if (step === 'storage') {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
        role="dialog"
        aria-modal="true"
        aria-label="Choose Where to Store Your Data"
      >
        <div className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#FF2E97]/30 bg-[#120C21] shadow-[0_24px_70px_rgba(0,0,0,0.85)]">
          <div className="h-[2px] w-full bg-gradient-to-r from-[#FF2E97] via-[#FF9F43] to-[#00F0FF]" />
          <div className="border-b border-white/[0.08] px-6 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/15 text-[#00F0FF]">
                <FolderOpen className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">
                  Choose Where to Store Your Data
                </h2>
                <p className="text-xs text-slate-400">
                  No existing VaultPlay data was found. Pick where to save your library and settings.
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-3">
            <button
              type="button"
              onClick={() => setSelectedMode('portable')}
              className={`w-full text-left rounded-2xl border p-4 transition-all ${
                selectedMode === 'portable'
                  ? 'border-[#00F0FF]/70 bg-[#00F0FF]/10 shadow-[0_0_20px_rgba(0,240,255,0.12)]'
                  : 'border-white/[0.1] bg-[#171029] hover:border-white/25'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                    selectedMode === 'portable'
                      ? 'border-[#00F0FF]/50 bg-[#00F0FF]/15 text-[#00F0FF]'
                      : 'border-white/[0.1] bg-white/[0.05] text-slate-300'
                  }`}
                >
                  <HardDrive className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-white">
                      Next to VaultPlay.exe (Portable)
                    </span>
                    <span className="rounded-full border border-[#00F0FF]/40 bg-[#00F0FF]/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#00F0FF]">
                      Recommended
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Keeps your library and settings in a <code className="text-slate-300">VaultPlay-data</code> folder beside the app so you can easily move or back it up on a USB drive.
                  </p>
                  {setupStatus?.portableDataDir && (
                    <p className="mt-1 truncate rounded-lg border border-white/[0.08] bg-[#090612] px-2.5 py-1.5 font-mono text-[11px] text-slate-300" title={setupStatus.portableDataDir}>
                      {setupStatus.portableDataDir}
                    </p>
                  )}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setSelectedMode('appdata')}
              className={`w-full text-left rounded-2xl border p-4 transition-all ${
                selectedMode === 'appdata'
                  ? 'border-[#FF2E97]/70 bg-[#FF2E97]/10 shadow-[0_0_20px_rgba(255,46,151,0.12)]'
                  : 'border-white/[0.1] bg-[#171029] hover:border-white/25'
              }`}
            >
              <div className="flex items-start gap-3">
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border ${
                    selectedMode === 'appdata'
                      ? 'border-[#FF2E97]/50 bg-[#FF2E97]/15 text-[#FF4DA6]'
                      : 'border-white/[0.1] bg-white/[0.05] text-slate-300'
                  }`}
                >
                  <FolderOpen className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <span className="block text-sm font-semibold text-white">
                    Windows AppData Folder
                  </span>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Stores your library and settings inside your Windows user profile so the folder containing <code className="text-slate-300">VaultPlay.exe</code> stays completely clean.
                  </p>
                  {setupStatus?.appDataDir && (
                    <p className="mt-1 truncate rounded-lg border border-white/[0.08] bg-[#090612] px-2.5 py-1.5 font-mono text-[11px] text-slate-300" title={setupStatus.appDataDir}>
                      {setupStatus.appDataDir}
                    </p>
                  )}
                </div>
              </div>
            </button>

            {storageError && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{storageError}</span>
              </div>
            )}

            <div className="flex items-center justify-end pt-2">
              <button
                type="button"
                disabled={savingStorage}
                onClick={() => void handleConfirmStorage()}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-5 py-2.5 text-xs font-semibold text-white shadow-[0_0_20px_rgba(255,46,151,0.3)] hover:brightness-110 disabled:opacity-50 transition-all"
              >
                {savingStorage && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Continue</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label="Connect IGDB Catalog"
    >
      <div className="flex w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#FF2E97]/30 bg-[#120C21] shadow-[0_24px_70px_rgba(0,0,0,0.85)]">
        <div className="h-[2px] w-full bg-gradient-to-r from-[#FF2E97] via-[#FF9F43] to-[#00F0FF]" />
        <div className="flex items-center justify-between border-b border-white/[0.08] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/15 text-[#00F0FF]">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">
                Connect IGDB Catalog (Optional)
              </h2>
              <p className="text-xs text-slate-400">
                Unlock full IGDB v4 search, box art, trailers, and game descriptions.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onSkipIgdb}
            aria-label="Skip IGDB setup"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-xs text-slate-300 leading-relaxed">
            To keep your credentials strictly server-side, VaultPlay reads{' '}
            <code className="text-slate-100">IGDB_CLIENT_ID</code> and{' '}
            <code className="text-slate-100">IGDB_CLIENT_SECRET</code> from your local{' '}
            <code className="text-slate-100">.env</code> file (see{' '}
            <code className="text-slate-100">.env.example</code>). Secrets are never sent to or
            stored in the browser.
          </p>

          <div className="rounded-xl border border-white/[0.08] bg-[#090612] px-3.5 py-2.5 font-mono text-[11px] text-slate-300 leading-relaxed">
            <div>IGDB_CLIENT_ID=your_twitch_client_id_here</div>
            <div>IGDB_CLIENT_SECRET=your_twitch_client_secret_here</div>
          </div>

          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100 leading-relaxed">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-[#FF9F43]" />
            <span>
              No IGDB key yet? Click <strong>Skip for now</strong> to launch with the default
              zero-config CheapShark fallback (you can add keys to <code className="text-amber-50">.env</code>{' '}
              and restart anytime).
            </span>
          </div>

          {igdbFeedback && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                igdbFeedback.ok
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
              }`}
            >
              {igdbFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{igdbFeedback.text}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <button
              type="button"
              disabled={testingCreds}
              onClick={onSkipIgdb}
              className="rounded-xl border border-white/[0.1] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06] hover:text-white disabled:opacity-50 transition-colors"
            >
              Skip for now
            </button>

            <button
              type="button"
              disabled={testingCreds}
              onClick={() => void handleTestIgdb()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-4 py-2 text-xs font-semibold text-white hover:brightness-110 disabled:opacity-50 transition-all"
            >
              {testingCreds && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Test IGDB Connection</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
