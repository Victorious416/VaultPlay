import {
  createUserWithEmailAndPassword,
  getRedirectResult,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  type User,
} from 'firebase/auth';
import { useCallback, useEffect, useState } from 'react';
import { isNativeCapacitorApp } from '../api/client';
import {
  auth,
  googleProvider,
  isFirebaseConfigured,
  signInWithGoogleFirebase,
  signOutFirebase,
} from '../lib/firebase';

export interface FormatAuthErrorOptions {
  isNativeAndroid?: boolean;
  hostname?: string;
}

function getFirebaseErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    return err.code;
  }
  return '';
}

/**
 * Maps Firebase Auth errors to clear, user-actionable messages for Web, Electron, and Android.
 */
export function formatFirebaseAuthError(
  err: unknown,
  opts: FormatAuthErrorOptions = {}
): string {
  const code = getFirebaseErrorCode(err);
  const rawMessage = err instanceof Error ? err.message : String(err ?? '');
  const lower = rawMessage.toLowerCase();
  const isNativeAndroid = Boolean(opts.isNativeAndroid);
  const hostname = opts.hostname?.trim() || 'localhost';

  if (
    lower.includes('12501') ||
    lower.includes('getcredentialcancellationexception') ||
    lower.includes('sign in canceled') ||
    lower.includes('canceled the sign-in') ||
    lower.includes('cancelled the sign-in')
  ) {
    return 'Google sign-in was cancelled.';
  }

  if (
    lower.includes('apiexception: 10') ||
    lower.includes('developer error') ||
    lower.includes('nocredentialexception') ||
    /\b10:/.test(rawMessage)
  ) {
    return 'Android Google Sign-In configuration error: verify your APK SHA-1 fingerprint is registered in Firebase Console and google-services.json is up to date.';
  }

  if (
    lower.includes('disallowed_useragent') ||
    (isNativeAndroid &&
      (code === 'auth/operation-not-supported-in-this-environment' ||
        code === 'auth/unauthorized-domain'))
  ) {
    return 'Google Sign-In is blocked inside this embedded Android WebView until localhost is authorized and native Android OAuth (SHA-1) is configured. Use Email & Password below to sign in right away and sync with the same account.';
  }

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Please double-check your credentials and try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email. Switch to Sign In instead.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase. Check your internet connection and try again.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing Google authentication.';
    case 'auth/cancelled-popup-request':
      return 'Previous sign-in popup was cancelled. Please try again.';
    case 'auth/popup-blocked':
      return 'Your browser or app blocked the sign-in popup. Try allowing popups or use Email & Password.';
    case 'auth/unauthorized-domain':
      return `This host ("${hostname}") is not authorized for Google Sign-In in Firebase. Add "${hostname}" under Firebase Console → Authentication → Settings → Authorized domains (no http:// or port), or use Email & Password below.`;
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled yet. Enable it in Firebase Console → Authentication → Sign-in method.';
    case 'auth/operation-not-supported-in-this-environment':
      return 'Google Sign-In popup is not supported in this environment. Use Email & Password below instead.';
    default:
      if (rawMessage.trim()) {
        return rawMessage.replace(/^Firebase:\s*/i, '').trim();
      }
      return 'Authentication failed. Please try again.';
  }
}

export function useAuth() {
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isFirebaseConfigured);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const getErrorContext = useCallback((): FormatAuthErrorOptions => {
    return {
      isNativeAndroid: isNativeCapacitorApp(),
      hostname: typeof window !== 'undefined' ? window.location.hostname : 'localhost',
    };
  }, []);

  useEffect(() => {
    if (!isFirebaseConfigured || !auth) {
      setAuthLoading(false);
      return;
    }

    let active = true;

    getRedirectResult(auth).catch((err) => {
      if (!active) return;
      setAuthError(formatFirebaseAuthError(err, getErrorContext()));
    });

    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (!active) return;
      setUser(nextUser);
      setAuthLoading(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [getErrorContext]);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const signInWithEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      if (!auth) {
        setAuthError('Firebase is not configured yet.');
        return false;
      }
      setAuthBusy(true);
      setAuthError(null);
      try {
        await signInWithEmailAndPassword(auth, email.trim(), password);
        return true;
      } catch (err) {
        setAuthError(formatFirebaseAuthError(err, getErrorContext()));
        return false;
      } finally {
        setAuthBusy(false);
      }
    },
    [getErrorContext]
  );

  const signUpWithEmail = useCallback(
    async (email: string, password: string): Promise<boolean> => {
      if (!auth) {
        setAuthError('Firebase is not configured yet.');
        return false;
      }
      setAuthBusy(true);
      setAuthError(null);
      try {
        await createUserWithEmailAndPassword(auth, email.trim(), password);
        return true;
      } catch (err) {
        setAuthError(formatFirebaseAuthError(err, getErrorContext()));
        return false;
      } finally {
        setAuthBusy(false);
      }
    },
    [getErrorContext]
  );

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    if (!auth || !googleProvider) {
      setAuthError('Firebase is not configured yet.');
      return false;
    }
    setAuthBusy(true);
    setAuthError(null);

    try {
      await signInWithGoogleFirebase();
      return true;
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err, getErrorContext()));
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, [getErrorContext]);

  const signOutUser = useCallback(async (): Promise<void> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await signOutFirebase();
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err, getErrorContext()));
    } finally {
      setAuthBusy(false);
    }
  }, [getErrorContext]);

  return {
    user,
    authLoading,
    authBusy,
    authError,
    isFirebaseConfigured,
    clearAuthError,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    signOutUser,
  };
}
