export type ErrorLogSource = 'database' | 'firestore' | 'upload' | 'api' | 'validation' | 'runtime';

export interface ErrorLogEntry {
  id: string;
  timestamp: string;
  source: ErrorLogSource;
  code: string;
  message: string;
  path?: string;
  operation?: string;
  details?: Record<string, unknown>;
}

const STORAGE_KEY = 'rizeden_error_logs_v1';
const UPDATE_EVENT = 'rizeden:error-logs-updated';
const MAX_ENTRIES = 200;

function readStorage(): ErrorLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is ErrorLogEntry =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.timestamp === 'string' &&
        typeof item.message === 'string',
    );
  } catch {
    return [];
  }
}

function writeStorage(entries: ErrorLogEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_ENTRIES)));
    window.dispatchEvent(new CustomEvent(UPDATE_EVENT));
  } catch {
    // Ignore storage quota errors so error logging never crashes the app
  }
}

export function extractErrorCode(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code;
    if (typeof code === 'string' && code.trim()) return code.trim();
  }
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return 'permission-denied';
  }
  if (lower.includes('unauthenticated')) return 'unauthenticated';
  if (lower.includes('resource-exhausted') || lower.includes('quota')) return 'resource-exhausted';
  if (lower.includes('invalid-argument')) return 'invalid-argument';
  if (lower.includes('not-found')) return 'not-found';
  if (lower.includes('deadline-exceeded')) return 'deadline-exceeded';
  if (lower.includes('unavailable')) return 'unavailable';
  return 'unknown';
}

export function getErrorLogs(): ErrorLogEntry[] {
  return readStorage();
}

export function recordErrorLog(input: {
  source: ErrorLogSource;
  code?: string;
  message: string;
  path?: string;
  operation?: string;
  details?: Record<string, unknown>;
}): ErrorLogEntry {
  const entry: ErrorLogEntry = {
    id: `err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    source: input.source,
    code: (input.code || 'unknown').slice(0, 80),
    message: (input.message || 'Bilinmeyen hata').slice(0, 1200),
    ...(input.path ? { path: input.path.slice(0, 240) } : {}),
    ...(input.operation ? { operation: input.operation.slice(0, 80) } : {}),
    ...(input.details ? { details: input.details } : {}),
  };

  const current = readStorage();
  writeStorage([entry, ...current]);
  return entry;
}

export function removeErrorLog(id: string): void {
  const next = readStorage().filter((item) => item.id !== id);
  writeStorage(next);
}

export function clearErrorLogs(): void {
  writeStorage([]);
}

export function subscribeErrorLogs(listener: (entries: ErrorLogEntry[]) => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = () => listener(readStorage());
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) listener(readStorage());
  };
  window.addEventListener(UPDATE_EVENT, handler);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(UPDATE_EVENT, handler);
    window.removeEventListener('storage', onStorage);
  };
}

let listenersInstalled = false;

export function installGlobalErrorListeners(): () => void {
  if (typeof window === 'undefined' || listenersInstalled) return () => {};
  listenersInstalled = true;

  const onError = (event: ErrorEvent) => {
    const message = event.message || event.error?.message || 'Beklenmeyen çalışma zamanı hatası';
    if (message.includes('ResizeObserver loop')) return;
    recordErrorLog({
      source: 'runtime',
      code: event.error?.name || 'window-error',
      message,
      path: window.location.pathname,
      details: {
        filename: event.filename || undefined,
        lineno: event.lineno || undefined,
        colno: event.colno || undefined,
      },
    });
  };

  const onRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;
    const rawMessage = reason instanceof Error ? reason.message : String(reason || '');
    // Skip JSON-serialized Firestore errors already captured by handleFirestoreError
    if (rawMessage.startsWith('{"error":') && rawMessage.includes('"operationType"')) {
      return;
    }
    recordErrorLog({
      source: 'runtime',
      code: extractErrorCode(reason),
      message: rawMessage || 'İşlenmemiş Promise hatası',
      path: window.location.pathname,
    });
  };

  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
    listenersInstalled = false;
  };
}
