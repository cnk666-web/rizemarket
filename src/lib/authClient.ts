export type UserRole = 'super_admin' | 'orders' | 'catalog' | 'editor' | 'support' | 'customer';

export interface ProviderInfo {
  providerId: string;
  email: string | null;
}

export interface SelfHostedUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId: string | null;
  role: UserRole;
  providerData: ProviderInfo[];
  getIdToken(forceRefresh?: boolean): Promise<string>;
  getIdTokenResult(): Promise<{
    claims: { email: string | null; email_verified: boolean; role: UserRole };
    signInProvider: string;
  }>;
  reload(): Promise<void>;
}

export type User = SelfHostedUser;

export interface AuthStatus {
  adminClaimed: boolean;
  envAdminConfigured: boolean;
  storageMode: 'postgres' | 'local';
  primaryAdminEmailHint: string;
}

interface ServerAuthUser {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  emailVerified: boolean;
}

export type AuthError = Error & { code?: string };

function createAuthError(code: string, message: string): AuthError {
  const err = new Error(message) as AuthError;
  err.code = code;
  return err;
}

// Session token is held strictly in JS memory (never written to localStorage or sessionStorage).
// Persistent login across page refreshes is backed by the server-issued HttpOnly cookie.
let sessionToken: string | null = null;
let currentUser: SelfHostedUser | null = null;
let initialSessionResolved = false;
let initialSessionPromise: Promise<void> | null = null;
const listeners = new Set<(user: SelfHostedUser | null) => void>();

function notifyListeners(): void {
  for (const cb of listeners) {
    try {
      cb(currentUser);
    } catch {
      // Ignore individual subscriber errors
    }
  }
}

async function ensureInitialSessionRestored(): Promise<void> {
  if (initialSessionResolved) return;
  if (initialSessionPromise) return initialSessionPromise;

  initialSessionPromise = (async () => {
    try {
      const headers: Record<string, string> = { 'X-Requested-With': 'fetch' };
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }
      const res = await fetch('/api/auth/me', {
        method: 'GET',
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.ok) {
        const json = (await res.json()) as { user?: ServerAuthUser };
        if (json.user && !currentUser) {
          currentUser = makeUserObject(json.user);
        }
      }
    } catch {
      // Ignore initial restore network error and fall back to signed-out state
    } finally {
      initialSessionResolved = true;
      initialSessionPromise = null;
      notifyListeners();
    }
  })();

  return initialSessionPromise;
}

function makeUserObject(data: ServerAuthUser): SelfHostedUser {
  const userObj: SelfHostedUser = {
    uid: data.uid,
    email: data.email,
    displayName: data.displayName || null,
    photoURL: null,
    emailVerified: Boolean(data.emailVerified),
    isAnonymous: false,
    tenantId: null,
    role: data.role || 'customer',
    providerData: [{ providerId: 'password', email: data.email }],
    async getIdToken(): Promise<string> {
      return sessionToken || '';
    },
    async getIdTokenResult() {
      return {
        claims: {
          email: data.email,
          email_verified: Boolean(data.emailVerified),
          role: data.role || 'customer',
        },
        signInProvider: 'password',
      };
    },
    async reload(): Promise<void> {
      const headers: Record<string, string> = { 'X-Requested-With': 'fetch' };
      if (sessionToken) {
        headers.Authorization = `Bearer ${sessionToken}`;
      }
      const res = await fetch('/api/auth/me', {
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (!res.ok) {
        if (res.status === 401) {
          sessionToken = null;
          currentUser = null;
          notifyListeners();
        }
        return;
      }
      const json = (await res.json()) as { user?: ServerAuthUser };
      if (json.user) {
        currentUser = makeUserObject(json.user);
        notifyListeners();
      }
    },
  };
  return userObj;
}

export interface SelfHostedAuth {
  readonly currentUser: SelfHostedUser | null;
}

export const auth: SelfHostedAuth = {
  get currentUser() {
    return currentUser;
  },
};

export function getAuth(): SelfHostedAuth {
  return auth;
}

export function getAuthToken(): string | null {
  return sessionToken;
}

export function onAuthStateChanged(
  _authInstance: SelfHostedAuth,
  callback: (user: SelfHostedUser | null) => void,
): () => void {
  listeners.add(callback);
  if (initialSessionResolved) {
    callback(currentUser);
  } else {
    void ensureInitialSessionRestored();
  }
  return () => {
    listeners.delete(callback);
  };
}

async function authJsonRequest<T>(
  url: string,
  options: { method?: string; body?: Record<string, unknown>; withAuth?: boolean } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'fetch',
  };
  if (options.withAuth && sessionToken) {
    headers.Authorization = `Bearer ${sessionToken}`;
  }
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    credentials: 'same-origin',
    cache: 'no-store',
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    // Ignore invalid JSON
  }
  if (!res.ok) {
    const code = typeof json.code === 'string' ? json.code : `http-${res.status}`;
    const msg =
      typeof json.error === 'string'
        ? json.error
        : res.status === 404
          ? 'Kimlik doğrulama servisi bulunamadı. Sunucuyu yeniden başlatıp tekrar deneyin.'
          : res.status >= 500
            ? 'Sunucu şu anda yanıt vermiyor. Birkaç saniye sonra tekrar deneyin.'
            : `Kimlik doğrulama işlemi başarısız oldu (HTTP ${res.status}).`;
    throw createAuthError(code, msg);
  }
  return json as T;
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  return authJsonRequest<AuthStatus>('/api/auth/status');
}

export async function loginWithEmail(email: string, password: string): Promise<SelfHostedUser> {
  const json = await authJsonRequest<{ token: string; user: ServerAuthUser }>('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  sessionToken = json.token;
  currentUser = makeUserObject(json.user);
  initialSessionResolved = true;
  notifyListeners();
  return currentUser;
}

export async function registerWithEmail(
  fullName: string,
  email: string,
  password: string,
): Promise<SelfHostedUser> {
  const json = await authJsonRequest<{ token: string; user: ServerAuthUser }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: { fullName, email, password },
    },
  );
  sessionToken = json.token;
  currentUser = makeUserObject(json.user);
  initialSessionResolved = true;
  notifyListeners();
  return currentUser;
}

export async function bootstrapAdminAccount(
  fullName: string,
  email: string,
  password: string,
): Promise<SelfHostedUser> {
  const json = await authJsonRequest<{ token: string; user: ServerAuthUser }>(
    '/api/auth/bootstrap-admin',
    {
      method: 'POST',
      body: { fullName, email, password },
    },
  );
  sessionToken = json.token;
  currentUser = makeUserObject(json.user);
  initialSessionResolved = true;
  notifyListeners();
  return currentUser;
}

export async function signOut(_authInstance?: SelfHostedAuth): Promise<void> {
  const tok = sessionToken;
  sessionToken = null;
  currentUser = null;
  initialSessionResolved = true;
  notifyListeners();
  const headers: Record<string, string> = { 'X-Requested-With': 'fetch' };
  if (tok) {
    headers.Authorization = `Bearer ${tok}`;
  }
  await fetch('/api/auth/logout', {
    method: 'POST',
    headers,
    credentials: 'same-origin',
  }).catch(() => {});
}

export async function updateAccountProfile(payload: {
  displayName?: string;
  currentPassword?: string;
  newPassword?: string;
}): Promise<SelfHostedUser> {
  const json = await authJsonRequest<{ user: ServerAuthUser }>('/api/auth/profile', {
    method: 'POST',
    withAuth: true,
    body: payload,
  });
  currentUser = makeUserObject(json.user);
  notifyListeners();
  return currentUser;
}

export async function sendEmailVerification(_user?: SelfHostedUser): Promise<void> {
  // Self-hosted accounts are verified directly on the server without external email services.
  if (currentUser) {
    await currentUser.reload();
  }
}

export interface RegisteredUserAccount {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  emailVerified: boolean;
  createdAt: string;
}

export async function fetchRegisteredUsers(): Promise<RegisteredUserAccount[]> {
  const json = await authJsonRequest<{ users?: RegisteredUserAccount[] }>('/api/admin/users', {
    method: 'GET',
    withAuth: true,
  });
  return Array.isArray(json.users) ? json.users : [];
}

export async function assignAdminRole(payload: {
  uid?: string;
  email?: string;
  displayName?: string;
  role: 'super_admin' | 'orders' | 'catalog' | 'editor';
}): Promise<RegisteredUserAccount> {
  const json = await authJsonRequest<{ user: RegisteredUserAccount }>('/api/admin/roles', {
    method: 'POST',
    withAuth: true,
    body: payload,
  });
  return json.user;
}

export async function removeAdminRole(uid: string): Promise<void> {
  await authJsonRequest<{ ok: boolean }>(`/api/admin/roles/${encodeURIComponent(uid)}`, {
    method: 'DELETE',
    withAuth: true,
  });
}
