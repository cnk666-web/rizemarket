import { getAuthToken } from './authClient';

export type DbMode = 'postgres' | 'local';
export type DocumentData = Record<string, any>;
export type SelfHostedDb = { __selfHostedDb: true };

interface SentinelServerTimestamp {
  __dbSentinel: 'serverTimestamp';
}
interface SentinelIncrement {
  __dbSentinel: 'increment';
  delta: number;
}
interface SentinelTimestamp {
  __dbSentinel: 'timestamp';
  iso: string;
}

type DbError = Error & { code?: string };

function createDbError(code: string, message: string): DbError {
  const err = new Error(message) as DbError;
  err.code = code;
  return err;
}

export class Timestamp {
  readonly seconds: number;
  readonly nanoseconds: number;

  constructor(seconds: number, nanoseconds: number) {
    this.seconds = Math.floor(seconds);
    this.nanoseconds = Math.floor(nanoseconds);
  }

  toMillis(): number {
    return this.seconds * 1000 + Math.floor(this.nanoseconds / 1_000_000);
  }

  toDate(): Date {
    return new Date(this.toMillis());
  }

  toJSON(): { seconds: number; nanoseconds: number } {
    return { seconds: this.seconds, nanoseconds: this.nanoseconds };
  }

  static fromDate(date: Date): Timestamp {
    const ms = date.getTime();
    const secs = Math.floor(ms / 1000);
    const nanos = (ms - secs * 1000) * 1_000_000;
    return new Timestamp(secs, nanos);
  }

  static fromMillis(milliseconds: number): Timestamp {
    return Timestamp.fromDate(new Date(milliseconds));
  }

  static now(): Timestamp {
    return Timestamp.fromDate(new Date());
  }
}

export interface DocumentSnapshot<T = DocumentData> {
  id: string;
  exists(): this is QueryDocumentSnapshot<T>;
  data(): T | undefined;
  get(fieldPath: string): unknown;
  ref: CompatDocRef;
}

export interface QueryDocumentSnapshot<T = DocumentData> extends DocumentSnapshot<T> {
  data(): T;
}

export interface QuerySnapshot<T = DocumentData> {
  docs: QueryDocumentSnapshot<T>[];
  empty: boolean;
  size: number;
  forEach(callback: (doc: QueryDocumentSnapshot<T>) => void): void;
}

export interface CompatCollectionRef {
  __compatType: 'collection';
  path: string;
}

export interface CompatDocRef {
  __compatType: 'doc';
  collectionPath: string;
  id: string;
  path: string;
}

interface CompatConstraint {
  __constraint: 'where' | 'orderBy' | 'limit' | 'startAfter';
  field?: string;
  op?: '==';
  value?: unknown;
  direction?: 'asc' | 'desc';
  count?: number;
  cursorDoc?: DocumentSnapshot;
}

export interface CompatQuery {
  __compatType: 'query';
  path: string;
  constraints: CompatConstraint[];
}

export interface WriteBatch {
  set(ref: CompatDocRef, data: Record<string, unknown>, options?: { merge?: boolean }): WriteBatch;
  update(ref: CompatDocRef, data: Record<string, unknown>): WriteBatch;
  delete(ref: CompatDocRef): WriteBatch;
  commit(): Promise<void>;
}

const DB_SENTINEL_MARKER = '__compatSentinel';

interface FieldValueSentinel {
  [DB_SENTINEL_MARKER]: 'serverTimestamp' | 'increment';
  delta?: number;
}

export async function getActiveDbMode(): Promise<DbMode> {
  try {
    const res = await fetch('/api/db/health', { cache: 'no-store' });
    if (!res.ok) return 'local';
    const body = (await res.json()) as { mode?: string };
    return body.mode === 'postgres' ? 'postgres' : 'local';
  } catch {
    return 'local';
  }
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'fetch',
  };
  const token = getAuthToken();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function apiRequest<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
  const headers = await buildAuthHeaders();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    // Ignore invalid JSON body
  }
  if (!res.ok) {
    const code = typeof json.code === 'string' ? json.code : `http-${res.status}`;
    const msg =
      typeof json.error === 'string'
        ? json.error
        : `Veritabanı isteği başarısız oldu (${res.status}).`;
    throw createDbError(code, msg);
  }
  return json as T;
}

function generateAutoId(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  const bytes = new Uint8Array(20);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length; i += 1) out += chars[bytes[i] % chars.length];
    return out;
  }
  for (let i = 0; i < 20; i += 1) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function isFieldValueSentinel(val: unknown): val is FieldValueSentinel {
  return (
    Boolean(val) &&
    typeof val === 'object' &&
    !Array.isArray(val) &&
    DB_SENTINEL_MARKER in (val as Record<string, unknown>)
  );
}

function serializeForApi(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (isFieldValueSentinel(val)) {
    if (val[DB_SENTINEL_MARKER] === 'serverTimestamp') {
      return { __dbSentinel: 'serverTimestamp' } satisfies SentinelServerTimestamp;
    }
    if (val[DB_SENTINEL_MARKER] === 'increment') {
      return { __dbSentinel: 'increment', delta: val.delta ?? 0 } satisfies SentinelIncrement;
    }
  }
  if (val instanceof Date) {
    return { __dbSentinel: 'timestamp', iso: val.toISOString() } satisfies SentinelTimestamp;
  }
  if (val instanceof Timestamp) {
    return { __dbSentinel: 'timestamp', iso: val.toDate().toISOString() } satisfies SentinelTimestamp;
  }
  if (Array.isArray(val)) return val.map((item) => serializeForApi(item));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const encoded = serializeForApi(v);
      if (encoded !== undefined) out[k] = encoded;
    }
    return out;
  }
  return val;
}

function hydrateFromApi(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map(hydrateFromApi);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (obj.__dbSentinel === 'timestamp' && typeof obj.iso === 'string') {
      const ms = Date.parse(obj.iso);
      return Number.isFinite(ms) ? Timestamp.fromMillis(ms) : Timestamp.now();
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = hydrateFromApi(v);
    }
    return out;
  }
  return val;
}

function wrapSnapshot(
  ref: CompatDocRef,
  row: { id: string; data: Record<string, unknown>; createdAt?: string; updatedAt?: string } | null,
): DocumentSnapshot {
  const hydrated = row ? (hydrateFromApi(row.data) as Record<string, unknown>) : undefined;
  return {
    id: ref.id,
    ref,
    exists: (() => Boolean(row)) as DocumentSnapshot['exists'],
    data: () => hydrated,
    get: (fieldPath: string) => (hydrated ? hydrated[fieldPath] : undefined),
  };
}

function wrapQuerySnapshot(
  ref: CompatDocRef,
  row: { id: string; data: Record<string, unknown>; createdAt?: string; updatedAt?: string },
): QueryDocumentSnapshot {
  const hydrated = hydrateFromApi(row.data) as Record<string, unknown>;
  return {
    id: ref.id,
    ref,
    exists: (() => true) as QueryDocumentSnapshot['exists'],
    data: () => hydrated,
    get: (fieldPath: string) => hydrated[fieldPath],
  };
}

function splitCollectionAndId(fullPath: string): { collectionPath: string; id: string } {
  const cleaned = fullPath.trim().replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/');
  const id = parts.pop() || '';
  return { collectionPath: parts.join('/'), id };
}

export function getFirestore(): SelfHostedDb {
  return { __selfHostedDb: true };
}

export function collection(_db: SelfHostedDb, path: string, ...pathSegments: string[]): CompatCollectionRef {
  const joined = [path, ...pathSegments].join('/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  return {
    __compatType: 'collection',
    path: joined,
  };
}

export function doc(
  parent: SelfHostedDb | CompatCollectionRef,
  path?: string,
  ...pathSegments: string[]
): CompatDocRef {
  if (parent && typeof parent === 'object' && '__compatType' in parent && parent.__compatType === 'collection') {
    const id = path && path.trim() ? path.trim() : generateAutoId();
    return {
      __compatType: 'doc',
      collectionPath: parent.path,
      id,
      path: `${parent.path}/${id}`,
    };
  }
  const segments = [path || '', ...pathSegments].join('/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  const { collectionPath, id } = splitCollectionAndId(segments);
  return {
    __compatType: 'doc',
    collectionPath,
    id,
    path: segments,
  };
}

export function where(fieldPath: string, opStr: '==', value: unknown): CompatConstraint {
  return {
    __constraint: 'where',
    field: fieldPath,
    op: opStr,
    value,
  };
}

export function orderBy(fieldPath: string, directionStr: 'asc' | 'desc' = 'asc'): CompatConstraint {
  return {
    __constraint: 'orderBy',
    field: fieldPath,
    direction: directionStr,
  };
}

export function limit(n: number): CompatConstraint {
  return {
    __constraint: 'limit',
    count: n,
  };
}

export function startAfter(snapshotOrValue: DocumentSnapshot): CompatConstraint {
  return {
    __constraint: 'startAfter',
    cursorDoc: snapshotOrValue,
  };
}

export function query(
  target: CompatCollectionRef | CompatQuery,
  ...constraints: CompatConstraint[]
): CompatQuery {
  const combinedConstraints =
    target.__compatType === 'query' ? [...target.constraints, ...constraints] : constraints;
  return {
    __compatType: 'query',
    path: target.path,
    constraints: combinedConstraints,
  };
}

export function serverTimestamp(): FieldValueSentinel {
  return {
    [DB_SENTINEL_MARKER]: 'serverTimestamp',
  };
}

export function increment(n: number): FieldValueSentinel {
  return {
    [DB_SENTINEL_MARKER]: 'increment',
    delta: n,
  };
}

export async function getDoc(ref: CompatDocRef): Promise<DocumentSnapshot> {
  const res = await apiRequest<{
    exists: boolean;
    doc: { id: string; data: Record<string, unknown>; createdAt: string; updatedAt: string } | null;
  }>('/api/db/get', {
    collectionPath: ref.collectionPath,
    docId: ref.id,
  });
  return wrapSnapshot(ref, res.exists ? res.doc : null);
}

export async function getDocFromServer(ref: CompatDocRef): Promise<DocumentSnapshot> {
  return getDoc(ref);
}

function buildQueryPayload(target: CompatCollectionRef | CompatQuery): Record<string, unknown> {
  const constraints = target.__compatType === 'query' ? target.constraints : [];
  const filters = constraints
    .filter((c) => c.__constraint === 'where')
    .map((c) => ({ field: c.field, op: c.op, value: c.value }));
  const orderSpecs = constraints
    .filter((c) => c.__constraint === 'orderBy')
    .map((c) => ({ field: c.field, direction: c.direction || 'asc' }));
  const limitSpec = [...constraints].reverse().find((c) => c.__constraint === 'limit');
  const startAfterSpec = [...constraints].reverse().find((c) => c.__constraint === 'startAfter');

  return {
    collectionPath: target.path,
    filters,
    orderBy: orderSpecs,
    ...(limitSpec?.count ? { limitCount: limitSpec.count } : {}),
    ...(startAfterSpec?.cursorDoc
      ? { startAfter: { id: startAfterSpec.cursorDoc.id, orderValues: [] } }
      : {}),
  };
}

export async function getDocs(target: CompatCollectionRef | CompatQuery): Promise<QuerySnapshot> {
  const res = await apiRequest<{
    docs: Array<{ id: string; collection: string; data: Record<string, unknown>; createdAt: string; updatedAt: string }>;
  }>('/api/db/query', buildQueryPayload(target));
  const docs = res.docs.map((row) => {
    const ref: CompatDocRef = {
      __compatType: 'doc',
      collectionPath: row.collection || target.path,
      id: row.id,
      path: `${row.collection || target.path}/${row.id}`,
    };
    return wrapQuerySnapshot(ref, row);
  });
  return {
    docs,
    empty: docs.length === 0,
    size: docs.length,
    forEach: (cb) => docs.forEach(cb),
  };
}

export async function getCountFromServer(
  target: CompatCollectionRef | CompatQuery,
): Promise<{ data(): { count: number } }> {
  const res = await apiRequest<{ count: number }>('/api/db/count', buildQueryPayload(target));
  return { data: () => ({ count: res.count }) };
}

export async function setDoc(
  ref: CompatDocRef,
  data: Record<string, unknown>,
  options?: { merge?: boolean },
): Promise<void> {
  await apiRequest('/api/db/write', {
    ops: [
      {
        type: 'set',
        collectionPath: ref.collectionPath,
        docId: ref.id,
        data: serializeForApi(data),
        merge: Boolean(options?.merge),
      },
    ],
  });
}

export async function updateDoc(ref: CompatDocRef, data: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/db/write', {
    ops: [
      {
        type: 'update',
        collectionPath: ref.collectionPath,
        docId: ref.id,
        data: serializeForApi(data),
      },
    ],
  });
}

export async function deleteDoc(ref: CompatDocRef): Promise<void> {
  await apiRequest('/api/db/write', {
    ops: [
      {
        type: 'delete',
        collectionPath: ref.collectionPath,
        docId: ref.id,
      },
    ],
  });
}

export async function addDoc(
  colRef: CompatCollectionRef,
  data: Record<string, unknown>,
): Promise<CompatDocRef> {
  const newId = generateAutoId();
  const docRef: CompatDocRef = {
    __compatType: 'doc',
    collectionPath: colRef.path,
    id: newId,
    path: `${colRef.path}/${newId}`,
  };
  await setDoc(docRef, data);
  return docRef;
}

export function writeBatch(_db: SelfHostedDb): WriteBatch {
  const ops: Array<
    | { type: 'set'; ref: CompatDocRef; data: Record<string, unknown>; merge?: boolean }
    | { type: 'update'; ref: CompatDocRef; data: Record<string, unknown> }
    | { type: 'delete'; ref: CompatDocRef }
  > = [];

  const batch: WriteBatch = {
    set(ref, data, options) {
      ops.push({ type: 'set', ref, data, merge: Boolean(options?.merge) });
      return batch;
    },
    update(ref, data) {
      ops.push({ type: 'update', ref, data });
      return batch;
    },
    delete(ref) {
      ops.push({ type: 'delete', ref });
      return batch;
    },
    async commit() {
      if (ops.length === 0) return;
      await apiRequest('/api/db/write', {
        ops: ops.map((op) => {
          if (op.type === 'delete') {
            return { type: 'delete', collectionPath: op.ref.collectionPath, docId: op.ref.id };
          }
          return {
            type: op.type,
            collectionPath: op.ref.collectionPath,
            docId: op.ref.id,
            data: serializeForApi(op.data),
            ...(op.type === 'set' ? { merge: Boolean(op.merge) } : {}),
          };
        }),
      });
    },
  };
  return batch;
}
