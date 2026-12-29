import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Loader2,
  LogOut,
  Minus,
  Plus,
  RotateCcw,
  Server,
  Sparkles,
  Upload,
  X,
  XCircle,
  ZoomIn,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  GAME_STATUSES,
  LAYOUT_MODES,
  RATING_SYSTEMS,
  type GameStatus,
  type IgdbStatusResponse,
  type LayoutMode,
  type RatingSystem,
} from '../../shared/types';
import {
  apiClient,
  getStoredApiBaseUrl,
  getUseLocalBackendOverride,
  isNativeCapacitorApp,
  setStoredApiBaseUrl,
  setUseLocalBackendOverride,
  validateApiBaseUrl,
} from '../api/client';
import {
  DEFAULT_UI_ZOOM,
  MAX_UI_ZOOM,
  MIN_UI_ZOOM,
  stepUiZoomPercent,
} from '../utils/preferences';

export interface SettingsAuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
}

interface SettingsModalProps {
  open: boolean;
  igdbStatus: IgdbStatusResponse | null;
  activeDataDir?: string | null;
  hasSampleGames: boolean;
  authUser?: SettingsAuthUser | null;
  cloudSyncEnabled?: boolean;
  layoutMode: LayoutMode;
  ratingSystem: RatingSystem;
  hiddenCategories: GameStatus[];
  autoHideEmptyCategories: boolean;
  showRecommendations: boolean;
  uiZoomPercent: number;
  onChangeLayoutMode: (mode: LayoutMode) => void;
  onChangeRatingSystem: (system: RatingSystem) => void;
  onToggleCategoryVisibility: (status: GameStatus) => void;
  onChangeAutoHideEmptyCategories: (enabled: boolean) => void;
  onChangeShowRecommendations: (enabled: boolean) => void;
  onChangeUiZoomPercent: (percent: number) => void;
  onSignOut?: () => Promise<void>;
  onImportLocalLibrary?: () => Promise<{ importedCount: number; source: 'server' | 'localStorage' }>;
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
  authUser = null,
  cloudSyncEnabled = false,
  layoutMode,
  ratingSystem,
  hiddenCategories,
  autoHideEmptyCategories,
  showRecommendations,
  uiZoomPercent,
  onChangeLayoutMode,
  onChangeRatingSystem,
  onToggleCategoryVisibility,
  onChangeAutoHideEmptyCategories,
  onChangeShowRecommendations,
  onChangeUiZoomPercent,
  onSignOut,
  onImportLocalLibrary,
  onClose,
  onStatusUpdated,
  onExportLibrary,
  onImportLibrary,
  onClearSamples,
  onRestoreSamples,
}: SettingsModalProps) {
  const isNative = isNativeCapacitorApp();
  const [testingCreds, setTestingCreds] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [migratingLocal, setMigratingLocal] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [importFeedback, setImportFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [urlInput, setUrlInput] = useState('');
  const [savedUrl, setSavedUrl] = useState('');
  const [useLocalOverride, setUseLocalOverride] = useState(() => getUseLocalBackendOverride());
  const isUsingCloudProxy = Boolean(cloudSyncEnabled && authUser && !useLocalOverride);
  const [advancedOpen, setAdvancedOpen] = useState(
    () => (isNative && !cloudSyncEnabled) || getUseLocalBackendOverride()
  );
  const [savingUrl, setSavingUrl] = useState(false);
  const [urlFeedback, setUrlFeedback] = useState<{
    tone: 'ok' | 'warn' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const current = getStoredApiBaseUrl();
    const override = getUseLocalBackendOverride();
    setSavedUrl(current);
    setUrlInput(current);
    setUseLocalOverride(override);
    setUrlFeedback(null);
    if ((isNative && !cloudSyncEnabled) || override) {
      setAdvancedOpen(true);
    }
  }, [open, isNative, cloudSyncEnabled]);

  if (!open) return null;

  const handleSaveBackendUrl = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setUrlFeedback(null);

    const validation = validateApiBaseUrl(urlInput);
    if (!validation.ok) {
      setUrlFeedback({ tone: 'error', text: validation.error });
      return;
    }

    setSavingUrl(true);
    try {
      const normalized = setStoredApiBaseUrl(validation.normalized);
      setSavedUrl(normalized);
      setUrlInput(normalized);

      if (!normalized) {
        setUrlFeedback({
          tone: 'ok',
          text: 'Reset to default local /api backend.',
        });
        return;
      }

      try {
        await apiClient.checkHealth();
        try {
          const status = await apiClient.getSettingsStatus();
          onStatusUpdated(status);
        } catch {
          // health succeeded even if status endpoint fails
        }
        setUrlFeedback({
          tone: 'ok',
          text: `Saved and connected to ${normalized}.`,
        });
      } catch {
        setUrlFeedback({
          tone: 'warn',
          text: `Saved ${normalized}, but could not reach /api/health yet. Make sure VaultPlay's server is running on your PC (PORT=3001) on the same Wi-Fi network.`,
        });
      }
    } catch (err) {
      setUrlFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to save Backend Server URL.',
      });
    } finally {
      setSavingUrl(false);
    }
  };

  const handleResetBackendUrl = () => {
    setStoredApiBaseUrl('');
    setSavedUrl('');
    setUrlInput('');
    setUrlFeedback({
      tone: 'ok',
      text: 'Reset to default local /api backend.',
    });
  };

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

  const handleSignOutClick = async () => {
    if (!onSignOut) return;
    setSigningOut(true);
    try {
      await onSignOut();
      onClose();
    } finally {
      setSigningOut(false);
    }
  };

  const handleImportLocalLibraryClick = async () => {
    if (!onImportLocalLibrary) return;
    setMigratingLocal(true);
    setImportFeedback(null);
    try {
      const result = await onImportLocalLibrary();
      const sourceLabel =
        result.source === 'server' ? 'local server (/api/library)' : 'local browser cache';
      setImportFeedback({
        ok: true,
        text:
          result.importedCount > 0
            ? `Synced ${result.importedCount} game${result.importedCount === 1 ? '' : 's'} from ${sourceLabel} to Cloud Firestore.`
            : `All games from ${sourceLabel} are already in your cloud library.`,
      });
    } catch (err) {
      setImportFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Failed to import local library.',
      });
    } finally {
      setMigratingLocal(false);
    }
  };

  const handleToggleLocalOverride = (checked: boolean) => {
    setUseLocalOverride(checked);
    setUseLocalBackendOverride(checked);
    setFeedback(null);
    setUrlFeedback({
      tone: 'ok',
      text: checked
        ? 'Local Express IGDB testing override enabled (port 3001 / Backend Server URL).'
        : 'Switched back to Firebase Cloud Function (igdbProxy, us-central1).',
    });
  };

  const backendUrlForm = (
    <form onSubmit={(e) => void handleSaveBackendUrl(e)} className="space-y-3">
      {cloudSyncEnabled && authUser && (
        <label className="flex items-start gap-2.5 rounded-xl border border-white/[0.08] bg-[#0B0716]/70 p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={useLocalOverride}
            onChange={(e) => handleToggleLocalOverride(e.target.checked)}
            className="mt-0.5 h-3.5 w-3.5 rounded border-white/20 bg-[#120C21] accent-[#00F0FF]"
          />
          <span className="text-xs leading-relaxed text-slate-300">
            <strong className="font-semibold text-white">
              Use local Backend Server for IGDB testing
            </strong>
            <br />
            <span className="text-slate-400">
              Overrides the deployed <code className="text-slate-300">igdbProxy</code> Cloud Function and routes IGDB calls to port 3001 below.
            </span>
          </span>
        </label>
      )}

      <p className="text-xs text-slate-400 leading-relaxed">
        {cloudSyncEnabled && authUser
          ? 'Optional fallback for local testing when signed out or when the override toggle above is enabled. Cloud Sync and igdbProxy require no Backend Server URL.'
          : isNative
            ? 'Enter your PC’s local-network VaultPlay server URL so this Android app reaches your local server over Wi-Fi.'
            : 'Override the default local /api backend with a custom LAN or remote VaultPlay server URL.'}
      </p>

      <div className="space-y-1.5">
        <label
          htmlFor="backend-server-url"
          className="block text-[11px] font-medium text-slate-300"
        >
          Backend Server URL
        </label>
        <input
          id="backend-server-url"
          type="url"
          inputMode="url"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="http://192.168.x.x:3001"
          className="w-full rounded-xl border border-white/[0.12] bg-[#0B0716] px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/40"
        />
      </div>

      {urlFeedback && (
        <div
          className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs ${
            urlFeedback.tone === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : urlFeedback.tone === 'warn'
                ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
                : 'border-rose-500/30 bg-rose-500/10 text-rose-200'
          }`}
        >
          {urlFeedback.tone === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{urlFeedback.text}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          disabled={savingUrl}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#00F0FF]/35 bg-[#00F0FF]/15 px-3.5 py-2 text-xs font-medium text-[#7CF7FF] hover:bg-[#00F0FF]/25 disabled:opacity-50 transition-colors"
        >
          {savingUrl && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          <span>Save URL</span>
        </button>

        {(savedUrl || urlInput) && (
          <button
            type="button"
            disabled={savingUrl}
            onClick={handleResetBackendUrl}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 py-2 text-xs font-medium text-slate-300 hover:bg-white/[0.08] disabled:opacity-50 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset</span>
          </button>
        )}
      </div>
    </form>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-4 backdrop-blur-sm"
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

        <div className="flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-5 sm:space-y-6">
          {/* Display, Layout & Ratings Section */}
          <section className="space-y-4 rounded-2xl border border-[#00F0FF]/20 bg-[#171029] p-3.5 sm:p-4">
            <div className="flex items-center gap-2">
              <LayoutGrid className="w-4 h-4 text-[#00F0FF]" />
              <h3 className="text-sm font-semibold text-white">Display, Layout &amp; Ratings</h3>
            </div>

            {/* Layout Mode (scoped independently per device) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Layout Mode
                </label>
                <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-slate-400">
                  This device
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/[0.08] bg-[#0B0716] p-1">
                {LAYOUT_MODES.map((opt) => {
                  const active = layoutMode === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeLayoutMode(opt.key)}
                      className={`min-w-0 overflow-hidden rounded-lg px-2 py-2 text-center transition-all ${
                        active
                          ? 'bg-gradient-to-r from-[#FF2E97]/85 to-[#FF9F43]/85 text-white shadow'
                          : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
                      }`}
                    >
                      <div className="w-full max-w-full truncate text-xs font-semibold">{opt.label}</div>
                      <div className={`w-full max-w-full text-[10px] ${active ? 'text-white/85' : 'text-slate-500'}`}>
                        {opt.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Rating System */}
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Rating System
              </label>
              <div className="grid grid-cols-3 gap-1 sm:gap-1.5 rounded-xl border border-white/[0.08] bg-[#0B0716] p-1">
                {RATING_SYSTEMS.map((opt) => {
                  const active = ratingSystem === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onChangeRatingSystem(opt.key)}
                      className={`flex h-full min-w-0 flex-col items-center justify-center gap-0.5 overflow-hidden rounded-lg border px-1.5 sm:px-3 py-2 text-center transition-all ${
                        active
                          ? 'border-[#00F0FF]/45 bg-[#00F0FF]/20 text-white shadow'
                          : 'border-transparent text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
                      }`}
                    >
                      <div className="w-full max-w-full truncate text-xs sm:text-sm font-semibold leading-tight">
                        {opt.label}
                      </div>
                      <div
                        className={`w-full max-w-full text-[11px] sm:text-xs leading-snug line-clamp-2 ${
                          active ? 'text-cyan-100/85' : 'text-slate-500'
                        }`}
                      >
                        {opt.description}
                      </div>
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500">
                Each rating type saves separately — switching modes never erases previous ratings.
              </p>
            </div>

            {/* Card & Layout Size Resizer (Desktop + Mobile, saved per device) */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0B0716]/70 px-3.5 py-2.5">
              <div className="space-y-0.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  <ZoomIn className="w-3.5 h-3.5 text-[#00F0FF]" />
                  <span>Card &amp; Layout Size</span>
                </div>
                <p className="text-[10.5px] text-slate-400">
                  <span className="hidden lg:inline">
                    This device &middot; Shortcuts: <kbd className="rounded bg-white/[0.08] px-1">Ctrl</kbd>+
                    <kbd className="rounded bg-white/[0.08] px-1">-</kbd> /{' '}
                    <kbd className="rounded bg-white/[0.08] px-1">=</kbd> /{' '}
                    <kbd className="rounded bg-white/[0.08] px-1">0</kbd>
                  </span>
                  <span className="lg:hidden">Saved independently on this device</span>
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Decrease card and layout size"
                  disabled={uiZoomPercent <= MIN_UI_ZOOM}
                  onClick={() => onChangeUiZoomPercent(stepUiZoomPercent(uiZoomPercent, -1))}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.05] text-slate-200 hover:bg-white/[0.12] disabled:opacity-40 transition-colors"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="min-w-[46px] text-center text-xs font-bold tabular-nums text-[#9CF7FF]">
                  {uiZoomPercent}%
                </span>
                <button
                  type="button"
                  aria-label="Increase card and layout size"
                  disabled={uiZoomPercent >= MAX_UI_ZOOM}
                  onClick={() => onChangeUiZoomPercent(stepUiZoomPercent(uiZoomPercent, 1))}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-white/[0.1] bg-white/[0.05] text-slate-200 hover:bg-white/[0.12] disabled:opacity-40 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={uiZoomPercent === DEFAULT_UI_ZOOM}
                  onClick={() => onChangeUiZoomPercent(DEFAULT_UI_ZOOM)}
                  className="ml-1 rounded-lg border border-white/[0.1] bg-white/[0.05] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/[0.12] disabled:opacity-40 transition-colors"
                >
                  Reset
                </button>
              </div>
            </div>
          </section>

          {/* Category & Section Visibility Section */}
          <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#171029] p-4">
            <div className="flex items-center gap-2">
              <Eye className="w-4 h-4 text-[#FF5CAD]" />
              <h3 className="text-sm font-semibold text-white">Category &amp; Section Visibility</h3>
            </div>

            <div className="flex flex-wrap gap-2">
              {GAME_STATUSES.map((status) => {
                const isHidden = hiddenCategories.includes(status.key);
                return (
                  <button
                    key={status.key}
                    type="button"
                    aria-pressed={!isHidden}
                    onClick={() => onToggleCategoryVisibility(status.key)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                      isHidden
                        ? 'border-white/[0.06] bg-[#0B0716]/60 text-slate-500 line-through'
                        : 'border-white/[0.12] bg-[#0B0716] text-slate-100 hover:border-white/[0.25]'
                    }`}
                  >
                    <span
                      className="h-2 w-2 rounded-full shrink-0"
                      style={{
                        backgroundColor: status.accent,
                        opacity: isHidden ? 0.35 : 1,
                      }}
                    />
                    <span>{status.label}</span>
                    {isHidden ? (
                      <EyeOff className="w-3 h-3 text-slate-500" />
                    ) : (
                      <Eye className="w-3 h-3 text-[#00F0FF]" />
                    )}
                  </button>
                );
              })}
            </div>

            <div className="space-y-2 pt-1">
              <label className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0B0716]/70 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-white">Auto-hide empty categories</div>
                  <div className="text-[10.5px] text-slate-400">
                    Automatically collapse categories with 0 visible games (restored while dragging).
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={autoHideEmptyCategories}
                  onChange={(e) => onChangeAutoHideEmptyCategories(e.target.checked)}
                  className="h-4 w-4 shrink-0 rounded border-white/20 bg-[#120C21] accent-[#FF2E97]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0B0716]/70 px-3.5 py-2.5 cursor-pointer">
                <div>
                  <div className="text-xs font-semibold text-white">
                    Show Recommendations Spotlight
                  </div>
                  <div className="text-[10.5px] text-slate-400">
                    Display the rotating IGDB discovery card above your game lists (saved per device).
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={showRecommendations}
                  onChange={(e) => onChangeShowRecommendations(e.target.checked)}
                  className="h-4 w-4 shrink-0 rounded border-white/20 bg-[#120C21] accent-[#00F0FF]"
                />
              </label>
            </div>
          </section>

          {/* Account & Cloud Sync Section */}
          {cloudSyncEnabled && authUser && (
            <section className="space-y-3 rounded-2xl border border-[#FF2E97]/25 bg-[#171029] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Cloud className="w-4 h-4 text-[#FF5CAD]" />
                  <h3 className="text-sm font-semibold text-white">Account &amp; Cloud Sync</h3>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  Cloud Firestore Live
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#0B0716]/70 px-3.5 py-2.5">
                <div className="min-w-0">
                  {authUser.displayName && (
                    <p className="truncate text-xs font-semibold text-white">
                      {authUser.displayName}
                    </p>
                  )}
                  <p className="truncate text-[11px] text-slate-400">
                    {authUser.email ?? authUser.uid}
                  </p>
                </div>

                {onSignOut && (
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleSignOutClick()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-rose-500/15 hover:border-rose-500/35 hover:text-rose-200 disabled:opacity-50 transition-colors"
                  >
                    {signingOut ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <LogOut className="w-3.5 h-3.5" />
                    )}
                    <span>Sign Out</span>
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Native Android without Firebase Cloud Sync: always-visible Backend Server URL at top */}
          {isNative && !cloudSyncEnabled && (
            <section className="space-y-3 rounded-2xl border border-[#00F0FF]/25 bg-[#171029] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#00F0FF]" />
                  <h3 className="text-sm font-semibold text-white">Backend Server URL</h3>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                    savedUrl
                      ? 'bg-emerald-500/15 text-emerald-300'
                      : 'bg-amber-500/15 text-amber-300'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      savedUrl ? 'bg-emerald-400' : 'bg-amber-400'
                    }`}
                  />
                  {savedUrl ? 'Configured' : 'Not Set'}
                </span>
              </div>
              {backendUrlForm}
            </section>
          )}

          {/* IGDB API Section */}
          <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#171029] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#00F0FF]" />
                <h3 className="text-sm font-semibold text-white">
                  {igdbStatus?.credentialSource === 'cloud_function'
                    ? 'IGDB v4 Cloud Proxy'
                    : 'IGDB v4 / Twitch OAuth Credentials'}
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
                  ? igdbStatus.credentialSource === 'cloud_function'
                    ? igdbStatus.connectionState === 'error'
                      ? 'Cloud Proxy Error'
                      : 'IGDB Connected (Cloud Proxy)'
                    : `IGDB (${igdbStatus.credentialSource === 'ui_config' ? 'Saved' : '.env'}${
                        igdbStatus.maskedClientId ? ` · ${igdbStatus.maskedClientId}` : ''
                      })`
                  : 'CheapShark Fallback Active'}
              </span>
            </div>

            {isUsingCloudProxy || igdbStatus?.credentialSource === 'cloud_function' ? (
              <p className="text-xs text-slate-400 leading-relaxed">
                Search, recommendations, and preview trailers route automatically through the
                authenticated Firebase Cloud Function{' '}
                <code className="text-slate-300">igdbProxy</code> (
                <code className="text-slate-300">us-central1</code>). No Backend Server URL or
                local <code className="text-slate-300">.env</code> setup is required.
              </p>
            ) : (
              <p className="text-xs text-slate-400 leading-relaxed">
                Credentials are loaded strictly on the server from{' '}
                <code className="text-slate-300">.env</code> (
                <code className="text-slate-300">IGDB_CLIENT_ID</code> and{' '}
                <code className="text-slate-300">IGDB_CLIENT_SECRET</code>) and are never sent to
                or exposed in the browser. Restart VaultPlay after updating{' '}
                <code className="text-slate-300">.env</code>.
              </p>
            )}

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
            {cloudSyncEnabled && authUser ? (
              <p className="text-xs text-slate-400">
                Your library syncs in real time to Cloud Firestore under{' '}
                <code className="text-slate-300 break-all">
                  users/{authUser.uid.slice(0, 8)}…/games
                </code>{' '}
                with offline caching. You can also import your existing local{' '}
                <code className="text-slate-300">vaultplay-library.json</code> or export a backup.
              </p>
            ) : (
              <p className="text-xs text-slate-400">
                Your library persists locally on the server in{' '}
                <code className="text-slate-300 break-all">
                  {activeDataDir
                    ? `${activeDataDir.replace(/[\\/]+$/, '')}${activeDataDir.includes('\\') ? '\\' : '/'}vaultplay-library.json`
                    : 'data/vaultplay-library.json'}
                </code>{' '}
                and syncs with browser storage.
              </p>
            )}

            <div className="flex flex-wrap gap-2.5">
              {cloudSyncEnabled && onImportLocalLibrary && (
                <button
                  type="button"
                  disabled={migratingLocal}
                  onClick={() => void handleImportLocalLibraryClick()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#FF2E97]/35 bg-[#FF2E97]/15 px-3.5 py-2 text-xs font-medium text-pink-200 hover:bg-[#FF2E97]/25 disabled:opacity-50 transition-colors"
                >
                  {migratingLocal ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 text-[#FF5CAD]" />
                  )}
                  <span>Import Local Library</span>
                </button>
              )}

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

          {/* Collapsed Advanced section for Local Backend Server (Fallback / Testing) */}
          {(!isNative || cloudSyncEnabled) && (
            <section className="rounded-2xl border border-white/[0.08] bg-[#171029]">
              <button
                type="button"
                onClick={() => setAdvancedOpen((prev) => !prev)}
                aria-expanded={advancedOpen}
                className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left text-sm font-semibold text-slate-200 hover:text-white transition-colors"
              >
                <span className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#00F0FF]" />
                  <span>Advanced &middot; Local Backend Server (Fallback / Testing)</span>
                </span>
                <span className="flex items-center gap-2">
                  {useLocalOverride && (
                    <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                      Override On
                    </span>
                  )}
                  {!useLocalOverride && savedUrl && (
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                      Custom
                    </span>
                  )}
                  {advancedOpen ? (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  )}
                </span>
              </button>
              {advancedOpen && (
                <div className="border-t border-white/[0.08] p-4">{backendUrlForm}</div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
