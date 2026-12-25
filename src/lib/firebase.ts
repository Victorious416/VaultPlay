import { Capacitor } from '@capacitor/core';
import { FirebaseAuthentication } from '@capacitor-firebase/authentication';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type Auth,
  type AuthCredential,
  type UserCredential,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { getFunctions, httpsCallable, type Functions } from 'firebase/functions';

export const IGDB_FUNCTIONS_REGION = 'us-central1';
export const IGDB_PROXY_FUNCTION_NAME = 'igdbProxy';

export interface IgdbProxyCallableRequest {
  endpoint: string;
  query: string;
}

function readEnvVar(key: string): string {
  // Prefer Vite compile-time import.meta.env values in browser/Electron/Android builds,
  // falling back to process.env so Node/Vitest imports never crash.
  try {
    const viteEnv = (import.meta as unknown as { env?: Record<string, unknown> }).env;
    const raw = viteEnv?.[key];
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
  } catch {
    // import.meta.env unavailable
  }

  if (typeof process !== 'undefined' && process.env) {
    const raw = process.env[key];
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
  }

  return '';
}

export const firebaseConfig = {
  apiKey: readEnvVar('VITE_FIREBASE_API_KEY'),
  authDomain: readEnvVar('VITE_FIREBASE_AUTH_DOMAIN'),
  projectId: readEnvVar('VITE_FIREBASE_PROJECT_ID'),
  storageBucket: readEnvVar('VITE_FIREBASE_STORAGE_BUCKET'),
  messagingSenderId: readEnvVar('VITE_FIREBASE_MESSAGING_SENDER_ID'),
  appId: readEnvVar('VITE_FIREBASE_APP_ID'),
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

export function isNativeAuthPlatform(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

function initFirestoreWithPersistence(app: FirebaseApp): Firestore {
  try {
    return initializeFirestore(app, {
      ignoreUndefinedProperties: true,
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    try {
      return initializeFirestore(app, {
        ignoreUndefinedProperties: true,
        localCache: persistentLocalCache(),
      });
    } catch {
      return getFirestore(app);
    }
  }
}

let firebaseApp: FirebaseApp | null = null;
let auth: Auth | null = null;
let googleProvider: GoogleAuthProvider | null = null;
let db: Firestore | null = null;
let functions: Functions | null = null;

if (isFirebaseConfigured) {
  firebaseApp = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  auth = getAuth(firebaseApp);
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
  db = initFirestoreWithPersistence(firebaseApp);
  functions = getFunctions(firebaseApp, IGDB_FUNCTIONS_REGION);
}

/**
 * Invokes the deployed Firebase Cloud Function `igdbProxy` (`us-central1`)
 * with `{ endpoint, query }` using the signed-in user's Firebase ID token.
 */
export async function callIgdbProxyCallable(
  payload: IgdbProxyCallableRequest
): Promise<unknown> {
  if (!functions) {
    throw new Error('Firebase Functions is not initialized.');
  }
  const callable = httpsCallable<IgdbProxyCallableRequest, unknown>(
    functions,
    IGDB_PROXY_FUNCTION_NAME
  );
  const response = await callable(payload);
  return response.data;
}

export interface GoogleSignInDeps {
  isNative?: boolean;
  authInstance?: Auth | null;
  provider?: GoogleAuthProvider | null;
  nativeSignInWithGoogle?: () => Promise<{ credential?: { idToken?: string | null } | null }>;
  createGoogleCredential?: (idToken: string) => AuthCredential;
  webSignInWithCredential?: (authObj: Auth, credential: AuthCredential) => Promise<UserCredential>;
  webSignInWithPopup?: (authObj: Auth, provider: GoogleAuthProvider) => Promise<UserCredential>;
  webSignInWithRedirect?: (authObj: Auth, provider: GoogleAuthProvider) => Promise<never>;
}

/**
 * Signs in with Google using native Credential Manager / Google Sign-In on Android
 * (`skipNativeAuth: true`, bridged into the Firebase JS SDK via `signInWithCredential`)
 * and keeps `signInWithPopup` (with redirect fallback) on Web / Electron.
 */
export async function signInWithGoogleFirebase(
  deps: GoogleSignInDeps = {}
): Promise<UserCredential | null> {
  const activeAuth = deps.authInstance !== undefined ? deps.authInstance : auth;
  const activeProvider = deps.provider !== undefined ? deps.provider : googleProvider;
  if (!activeAuth || !activeProvider) {
    throw new Error('Firebase is not configured yet.');
  }

  const isNative = deps.isNative ?? isNativeAuthPlatform();

  if (isNative) {
    const runNative =
      deps.nativeSignInWithGoogle ?? (() => FirebaseAuthentication.signInWithGoogle());
    const result = await runNative();
    const idToken = result.credential?.idToken;
    if (!idToken) {
      throw new Error(
        'Native Google Sign-In did not return an ID token. Check google-services.json and Android SHA-1 setup in Firebase Console.'
      );
    }
    const buildCredential =
      deps.createGoogleCredential ?? ((token: string) => GoogleAuthProvider.credential(token));
    const runSignInWithCredential = deps.webSignInWithCredential ?? signInWithCredential;
    return await runSignInWithCredential(activeAuth, buildCredential(idToken));
  }

  const runPopup = deps.webSignInWithPopup ?? signInWithPopup;
  try {
    return await runPopup(activeAuth, activeProvider);
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err && typeof err.code === 'string'
        ? err.code
        : '';
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      const runRedirect = deps.webSignInWithRedirect ?? signInWithRedirect;
      await runRedirect(activeAuth, activeProvider);
      return null;
    }
    throw err;
  }
}

export interface SignOutDeps {
  isNative?: boolean;
  authInstance?: Auth | null;
  nativeSignOut?: () => Promise<void>;
  webSignOut?: (authObj: Auth) => Promise<void>;
}

/**
 * Clears both native Capacitor Firebase Authentication state (on Android)
 * and Firebase Web JS SDK auth state.
 */
export async function signOutFirebase(deps: SignOutDeps = {}): Promise<void> {
  const isNative = deps.isNative ?? isNativeAuthPlatform();
  const activeAuth = deps.authInstance !== undefined ? deps.authInstance : auth;

  if (isNative) {
    const runNativeSignOut =
      deps.nativeSignOut ?? (() => FirebaseAuthentication.signOut());
    try {
      await runNativeSignOut();
    } catch {
      // Proceed to clear JS auth state even if native sign-out fails
    }
  }

  if (activeAuth) {
    const runWebSignOut = deps.webSignOut ?? signOut;
    await runWebSignOut(activeAuth);
  }
}

export { firebaseApp, auth, googleProvider, db, functions };
