import {
  CheckCircle2,
  Download,
  KeyRound,
  Loader2,
  RotateCcw,
  Sparkles,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useRef, useState } from 'react';
import type { IgdbStatusResponse } from '../../shared/types';
import { apiClient } from '../api/client';

interface SettingsModalProps {
  open: boolean;
  igdbStatus: IgdbStatusResponse | null;
  activeDataDir?: string | null;
  hasSampleGames: boolean;
  onClose: () => void;
  onStatusUpdated: (status: IgdbStatusResponse) => void;
  onExportLibrary: () => void;
  onImportLibrary: (payload: unknown) => Promise<void>;
  onClearSamples: () => Promise<void>;
  onRestoreSamples: () => Promise<void>;
}

export function SettingsModal({
  open,
  igdbStatus,
  activeDataDir,
  hasSampleGames,
  onClose,
  onStatusUpdated,
  onExportLibrary,
  onImportLibrary,
  onClearSamples,
  onRestoreSamples,
}: SettingsModalProps) {
  const [testingCreds, setTestingCreds] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleTestConnection = async () => {
    setTestingCreds(true);
    setFeedback(null);
    try {
      const res = await apiClient.testIgdbConnection();
      onStatusUpdated(res.status);
      setFeedback({ ok: res.ok, text: res.message });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Connection test failed.',
      });
    } finally {
      setTestingCreds(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportFeedback(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      await onImportLibrary(parsed);
      setImportFeedback({ ok: true, text: `Imported "${file.name}" successfully.` });
    } catch (err) {
      setImportFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to import JSON file.',
      });
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Settings and Backup"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#FF2E97]/25 bg-[#120C21] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-4">
          <h2 className="text-base font-semibold text-white">Settings &amp; Library Backup</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings modal"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-white/[0.08] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* IGDB API Section */}
          <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#171029] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#00F0FF]" />
                <h3 className="text-sm font-semibold text-white">
                  IGDB v4 / Twitch OAuth Credentials
                </h3>
              </div>

              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  igdbStatus?.activeProvider === 'igdb'
                    ? igdbStatus.connectionState === 'error'
                      ? 'bg-rose-500/15 text-rose-300'
                      : 'bg-emerald-500/15 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    igdbStatus?.activeProvider === 'igdb'
                      ? igdbStatus.connectionState === 'error'
                        ? 'bg-rose-400'
                        : 'bg-emerald-400'
                      : 'bg-amber-400'
                  }`}
                />
                {igdbStatus?.activeProvider === 'igdb'
                  ? `IGDB (${igdbStatus.credentialSource === 'ui_config' ? 'Saved' : '.env'}${
                      igdbStatus.maskedClientId ? ` · ${igdbStatus.maskedClientId}` : ''
                    })`
                  : 'CheapShark Fallback Active'}
              </span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Credentials are loaded strictly on the server from{' '}
              <code className="text-slate-300">.env</code> (
              <code className="text-slate-300">IGDB_CLIENT_ID</code> and{' '}
              <code className="text-slate-300">IGDB_CLIENT_SECRET</code>) and are never sent to or
              exposed in the browser. Restart VaultPlay after updating{' '}
              <code className="text-slate-300">.env</code>.
            </p>

            {feedback && (
              <div
                className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
                  feedback.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {feedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                disabled={testingCreds}
                onClick={handleTestConnection}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-white/[0.1] disabled:opacity-50"
              >
                {testingCreds && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Test IGDB Connection</span>
              </button>
            </div>
          </section>

          {/* Data Portability Section */}
          <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#171029] p-4">
            <h3 className="text-sm font-semibold text-white">Library Portability &amp; Sample Data</h3>
            <p className="text-xs text-slate-400">
              Your library persists locally on the server in{' '}
              <code className="text-slate-300 break-all">
                {activeDataDir
                  ? `${activeDataDir.replace(/[\\/]+$/, '')}${activeDataDir.includes('\\') ? '\\' : '/'}vaultplay-library.json`
                  : 'data/vaultplay-library.json'}
              </code>{' '}
              and syncs with browser storage.
            </p>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={onExportLibrary}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-white/[0.1] transition-colors"
              >
                <Download className="w-3.5 h-3.5 text-[#00F0FF]" />
                <span>Export JSON</span>
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-slate-100 hover:bg-white/[0.1] transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-400" />
                <span>Import JSON</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />

              {hasSampleGames ? (
                <button
                  type="button"
                  onClick={() => void onClearSamples()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3.5 py-2 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Clear sample data</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onRestoreSamples()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.06] transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore sample games</span>
                </button>
              )}
            </div>

            {importFeedback && (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs ${
                  importFeedback.ok
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {importFeedback.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{importFeedback.text}</span>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
