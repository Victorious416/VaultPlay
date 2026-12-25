import { AlertCircle, Loader2, Lock, Mail } from 'lucide-react';
import { useState } from 'react';

interface AuthGateProps {
  authBusy: boolean;
  authError: string | null;
  onClearError: () => void;
  onSignInEmail: (email: string, password: string) => Promise<boolean>;
  onSignUpEmail: (email: string, password: string) => Promise<boolean>;
  onSignInGoogle: () => Promise<boolean>;
}

function VaultPlayBadgeLogo() {
  return (
    <svg viewBox="0 0 64 64" className="h-11 w-11 shrink-0" aria-hidden="true">
      <defs>
        <linearGradient id="auth-vp-border" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF2E97" />
          <stop offset="50%" stopColor="#FF9F43" />
          <stop offset="100%" stopColor="#00F0FF" />
        </linearGradient>
        <linearGradient id="auth-vp-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#240D3A" />
          <stop offset="55%" stopColor="#120922" />
          <stop offset="100%" stopColor="#0B192E" />
        </linearGradient>
        <linearGradient id="auth-vp-pad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#FF4DA6" />
          <stop offset="52%" stopColor="#FF9F43" />
          <stop offset="100%" stopColor="#00F0FF" />
        </linearGradient>
      </defs>
      <rect
        x="2"
        y="2"
        width="60"
        height="60"
        rx="15"
        fill="url(#auth-vp-bg)"
        stroke="url(#auth-vp-border)"
        strokeWidth="3.5"
      />
      <path
        d="M19.5 22.5h25a9 9 0 0 1 8.8 10.9l-1.7 7.6a5.4 5.4 0 0 1-9.2 2.6l-4.5-4.9h-11.8l-4.5 4.9a5.4 5.4 0 0 1-9.2-2.6l-1.7-7.6a9 9 0 0 1 8.8-10.9Z"
        fill="#1C1033"
        stroke="url(#auth-vp-pad)"
        strokeWidth="3.2"
        strokeLinejoin="round"
      />
      <path
        d="M19.5 31.5h7.6M23.3 27.7v7.6"
        stroke="#00F0FF"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <circle cx="39.5" cy="29.5" r="2.6" fill="#FF2E97" />
      <circle cx="44.8" cy="33.5" r="2.6" fill="#FFE600" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

export function AuthGate({
  authBusy,
  authError,
  onClearError,
  onSignInEmail,
  onSignUpEmail,
  onSignInGoogle,
}: AuthGateProps) {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const displayedError = localError ?? authError;

  const switchMode = (nextMode: 'signin' | 'signup') => {
    setMode(nextMode);
    setLocalError(null);
    onClearError();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    onClearError();

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setLocalError('Please enter your email address.');
      return;
    }
    if (password.length < 6) {
      setLocalError('Password must be at least 6 characters.');
      return;
    }

    if (mode === 'signin') {
      await onSignInEmail(trimmedEmail, password);
    } else {
      await onSignUpEmail(trimmedEmail, password);
    }
  };

  return (
    <div className="min-h-screen vice-backdrop vp-safe-top vp-safe-bottom flex items-center justify-center p-4">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-[#FF2E97]/25 bg-[#120C21]/95 shadow-2xl backdrop-blur-md">
        {/* Accent Top Bar */}
        <div className="h-1 w-full bg-gradient-to-r from-[#FF2E97] via-[#FF9F43] to-[#00F0FF]" />

        <div className="p-6 space-y-5">
          {/* Branding */}
          <div className="flex flex-col items-center text-center gap-2">
            <VaultPlayBadgeLogo />
            <div>
              <h1 className="text-lg font-bold tracking-[0.14em] text-white">
                VAULTPLAY
              </h1>
              <p className="mt-1 text-xs text-slate-400">
                Sign in to sync your library live across Windows &amp; Android
              </p>
            </div>
          </div>

          {/* Google Sign-In */}
          <div className="space-y-2">
            <button
              type="button"
              disabled={authBusy}
              onClick={() => {
                setLocalError(null);
                void onSignInGoogle();
              }}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-white/[0.14] bg-white/[0.06] px-4 py-2.5 text-sm font-medium text-white hover:bg-white/[0.12] disabled:opacity-50 transition-colors"
            >
              {authBusy ? (
                <Loader2 className="h-4 w-4 animate-spin text-[#00F0FF]" />
              ) : (
                <GoogleIcon />
              )}
              <span>Continue with Google</span>
            </button>
          </div>

          {/* Divider */}
          <div className="relative flex items-center">
            <div className="flex-1 border-t border-white/[0.08]" />
            <span className="px-3 text-[11px] uppercase tracking-wider text-slate-500">
              or continue with email
            </span>
            <div className="flex-1 border-t border-white/[0.08]" />
          </div>

          {/* Sign In / Create Account Toggle */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="grid grid-cols-2 rounded-xl border border-white/[0.08] bg-[#0B0716] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signin'}
              onClick={() => switchMode('signin')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                mode === 'signin'
                  ? 'bg-gradient-to-r from-[#FF2E97]/85 to-[#FF9F43]/85 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors ${
                mode === 'signup'
                  ? 'bg-gradient-to-r from-[#FF2E97]/85 to-[#FF9F43]/85 text-white shadow'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Create Account
            </button>
          </div>

          {/* Error Banner */}
          {displayedError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-xs leading-relaxed text-rose-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <span>{displayedError}</span>
            </div>
          )}

          {/* Email/Password Form */}
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            <div className="space-y-1">
              <label htmlFor="auth-email" className="block text-[11px] font-medium text-slate-300">
                Email
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-white/[0.12] bg-[#0B0716] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/40"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="auth-password"
                className="block text-[11px] font-medium text-slate-300"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'signin' ? 'Enter password' : 'At least 6 characters'}
                  className="w-full rounded-xl border border-white/[0.12] bg-[#0B0716] py-2.5 pl-9 pr-3 text-sm text-white placeholder:text-slate-500 focus:border-[#00F0FF]/60 focus:outline-none focus:ring-1 focus:ring-[#00F0FF]/40"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={authBusy}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF2E97] via-[#FF5E7E] to-[#FF9F43] px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-[#FF2E97]/20 hover:brightness-110 disabled:opacity-50 transition-all"
            >
              {authBusy && <Loader2 className="h-4 w-4 animate-spin" />}
              <span>{mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
