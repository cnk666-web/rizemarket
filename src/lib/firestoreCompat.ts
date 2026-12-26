import { getAuth } from 'firebase/auth';
import {
  Timestamp as FirestoreTimestamp,
  addDoc as fsAddDoc,
  collection as fsCollection,
  deleteDoc as fsDeleteDoc,
  doc as fsDoc,
  getCountFromServer as fsGetCountFromServer,
  getDoc as fsGetDoc,
  getDocFromServer as fsGetDocFromServer,
  getDocs as fsGetDocs,
  getFirestore as fsGetFirestore,
  increment as fsIncrement,
  limit as fsLimit,
  orderBy as fsOrderBy,
  query as fsQuery,
  serverTimestamp as fsServerTimestamp,
  setDoc as fsSetDoc,
  startAfter as fsStartAfter,
  updateDoc as fsUpdateDoc,
  where as fsWhere,
  writeBatch as fsWriteBatch,
  type DocumentData,
  type DocumentSnapshot as FsDocumentSnapshot,
  type Firestore,
  type QueryConstraint,
} from 'firebase/firestore';

export type DbMode = 'postgres' | 'firestore';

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

// Re-exported Timestamp class compatible with both Firestore and PostgreSQL backends
export class Timestamp extends FirestoreTimestamp {
  static override fromDate(date: Date): Timestamp {
    const ms = date.getTime();
    const secs = Math.floor(ms / 1000);
    const nanos = (ms - secs * 1000) * 1_000_000;
    return new Timestamp(secs, nanos);
  }
  static override fromMillis(milliseconds: number): Timestamp {
    return Timestamp.fromDate(new Date(milliseconds));
  }
  static override now(): Timestamp {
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
  _raw: unknown;
}

export interface CompatDocRef {
  __compatType: 'doc';
  collectionPath: string;
  id: string;
  path: string;
  _raw: unknown;
}

interface CompatConstraint {
  __constraint: 'where' | 'orderBy' | 'limit' | 'startAfter';
  field?: string;
  op?: '==';
  value?: unknown;
  direction?: 'asc' | 'desc';
  count?: number;
  cursorDoc?: DocumentSnapshot;
  _raw: QueryConstraint;
}

export interface CompatQuery {
  __compatType: 'query';
  path: string;
  constraints: CompatConstraint[];
  _raw: unknown;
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
  _raw: unknown;
}

let modePromise: Promise<DbMode> | null = null;
let resolvedMode: DbMode | null = null;

function isPostgresEnvOverride(): DbMode | null {
  const raw = String(import.meta.env.VITE_DB_BACKEND || '').trim().toLowerCase();
  if (raw === 'postgres' || raw === 'postgresql' || raw === 'pg') return 'postgres';
  if (raw === 'firestore' || raw === 'firebase') return 'firestore';
  return null;
}

export async function getActiveDbMode(): Promise<DbMode> {
  if (resolvedMode) return resolvedMode;
  const override = isPostgresEnvOverride();
  if (override) {
    resolvedMode = override;
    return override;
  }
  if (!modePromise) {
    modePromise = fetch('/api/db/health', { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) return 'firestore' as DbMode;
        const body = (await res.json()) as {
          mode?: string;
          configured?: boolean;
          connected?: boolean;
          strict?: boolean;
        };
        // Route to PostgreSQL when connected, or when strict PostgreSQL mode is enforced.
        // In non-strict preview environments without a reachable PostgreSQL instance, use Firestore.
        return body.mode === 'postgres' && (body.connected === true || body.strict === true)
          ? ('postgres' as DbMode)
          : ('firestore' as DbMode);
      })
      .catch(() => 'firestore' as DbMode)
      .then((mode) => {
        resolvedMode = mode;
        return mode;
      });
  }
  return modePromise;
}

async function buildAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const auth = getAuth();
    if (auth.currentUser) {
      const token = await auth.currentUser.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // Public unauthenticated request
  }
  return headers;
}

async function pgRequest<T>(endpoint: string, body: Record<string, unknown>): Promise<T> {
  const headers = await buildAuthHeaders();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers,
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

function serializeForPg(val: unknown): unknown {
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
  if (val instanceof FirestoreTimestamp) {
    return { __dbSentinel: 'timestamp', iso: val.toDate().toISOString() } satisfies SentinelTimestamp;
  }
  if (Array.isArray(val)) return val.map((item) => serializeForPg(item));
  if (typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const encoded = serializeForPg(v);
      if (encoded !== undefined) out[k] = encoded;
    }
    return out;
  }
  return val;
}

function serializeForFirestore(val: unknown): unknown {
  if (val === undefined) return undefined;
  if (val === null) return null;
  if (isFieldValueSentinel(val)) return val._raw;
  if (Array.isArray(val)) return val.map((item) => serializeForFirestore(item));
  if (val && typeof val === 'object' && !(val instanceof Date) && !(val instanceof FirestoreTimestamp)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      const encoded = serializeForFirestore(v);
      if (encoded !== undefined) out[k] = encoded;
    }
    return out;
  }
  return val;
}

function hydrateFromPg(val: unknown): unknown {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map(hydrateFromPg);
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (obj.__dbSentinel === 'timestamp' && typeof obj.iso === 'string') {
      const ms = Date.parse(obj.iso);
      return Number.isFinite(ms) ? Timestamp.fromMillis(ms) : Timestamp.now();
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = hydrateFromPg(v);
    }
    return out;
  }
  return val;
}

function wrapFsSnapshot(
  snap: FsDocumentSnapshot<unknown, DocumentData>,
  ref: CompatDocRef,
): DocumentSnapshot {
  return {
    id: snap.id,
    ref,
    exists: (() => snap.exists()) as DocumentSnapshot['exists'],
    data: () => snap.data() as DocumentData | undefined,
    get: (fieldPath: string) => snap.get(fieldPath),
  };
}

function wrapFsQuerySnapshot(
  snap: FsDocumentSnapshot<unknown, DocumentData>,
  ref: CompatDocRef,
): QueryDocumentSnapshot {
  return {
    id: snap.id,
    ref,
    exists: (() => snap.exists()) as QueryDocumentSnapshot['exists'],
    data: () => (snap.data() || {}) as DocumentData,
    get: (fieldPath: string) => snap.get(fieldPath),
  };
}

function wrapPgSnapshot(
  ref: CompatDocRef,
  row: { id: string; data: Record<string, unknown>; createdAt?: string; updatedAt?: string } | null,
): DocumentSnapshot {
  const hydrated = row ? (hydrateFromPg(row.data) as Record<string, unknown>) : undefined;
  return {
    id: ref.id,
    ref,
    exists: (() => Boolean(row)) as DocumentSnapshot['exists'],
    data: () => hydrated,
    get: (fieldPath: string) => (hydrated ? hydrated[fieldPath] : undefined),
  };
}

function wrapPgQuerySnapshot(
  ref: CompatDocRef,
  row: { id: string; data: Record<string, unknown>; createdAt?: string; updatedAt?: string },
): QueryDocumentSnapshot {
  const hydrated = hydrateFromPg(row.data) as Record<string, unknown>;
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

export function getFirestore(
  app: Parameters<typeof fsGetFirestore>[0],
  databaseId?: string,
): Firestore {
  return databaseId ? fsGetFirestore(app, databaseId) : fsGetFirestore(app);
}

export function collection(db: Firestore, path: string, ...pathSegments: string[]): CompatCollectionRef {
  const joined = [path, ...pathSegments].join('/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  return {
    __compatType: 'collection',
    path: joined,
    _raw: fsCollection(db, joined),
  };
}

export function doc(
  parent: Firestore | CompatCollectionRef,
  path?: string,
  ...pathSegments: string[]
): CompatDocRef {
  if (parent && typeof parent === 'object' && '__compatType' in parent && parent.__compatType === 'collection') {
    const id = path && path.trim() ? path.trim() : generateAutoId();
    const fullPath = `${parent.path}/${id}`;
    return {
      __compatType: 'doc',
      collectionPath: parent.path,
      id,
      path: fullPath,
      _raw: fsDoc(parent._raw as Parameters<typeof fsDoc>[0], id),
    };
  }
  const db = parent as Firestore;
  const segments = [path || '', ...pathSegments].join('/').replace(/\/+/g, '/').replace(/^\/+|\/+$/g, '');
  const { collectionPath, id } = splitCollectionAndId(segments);
  return {
    __compatType: 'doc',
    collectionPath,
    id,
    path: segments,
    _raw: fsDoc(db, segments),
  };
}

export function where(fieldPath: string, opStr: '==', value: unknown): CompatConstraint {
  return {
    __constraint: 'where',
    field: fieldPath,
    op: opStr,
    value,
    _raw: fsWhere(fieldPath, opStr, value),
  };
}

export function orderBy(fieldPath: string, directionStr: 'asc' | 'desc' = 'asc'): CompatConstraint {
  return {
    __constraint: 'orderBy',
    field: fieldPath,
    direction: directionStr,
    _raw: fsOrderBy(fieldPath, directionStr),
  };
}

export function limit(n: number): CompatConstraint {
  return {
    __constraint: 'limit',
    count: n,
    _raw: fsLimit(n),
  };
}

export function startAfter(snapshotOrValue: DocumentSnapshot): CompatConstraint {
  return {
    __constraint: 'startAfter',
    cursorDoc: snapshotOrValue,
    _raw: fsStartAfter(
      // Real Firestore snapshot cannot be reconstructed safely, so pass createdAt/id order value if needed
      snapshotOrValue.get('createdAt') ?? snapshotOrValue.id,
    ),
  };
}

export function query(
  target: CompatCollectionRef | CompatQuery,
  ...constraints: CompatConstraint[]
): CompatQuery {
  const basePath = target.path;
  const combinedConstraints =
    target.__compatType === 'query' ? [...target.constraints, ...constraints] : constraints;
  const rawConstraints = combinedConstraints.map((c) => c._raw);
  return {
    __compatType: 'query',
    path: basePath,
    constraints: combinedConstraints,
    _raw: fsQuery(
      target._raw as Parameters<typeof fsQuery>[0],
      ...rawConstraints,
    ),
  };
}

export function serverTimestamp(): FieldValueSentinel {
  return {
    [DB_SENTINEL_MARKER]: 'serverTimestamp',
    _raw: fsServerTimestamp(),
  };
}

export function increment(n: number): FieldValueSentinel {
  return {
    [DB_SENTINEL_MARKER]: 'increment',
    delta: n,
    _raw: fsIncrement(n),
  };
}

export async function getDoc(ref: CompatDocRef): Promise<DocumentSnapshot> {
  const mode = await getActiveDbMode();
  if (mode === 'postgres') {
    const res = await pgRequest<{
      exists: boolean;
      doc: { id: string; data: Record<string, unknown>; createdAt: string; updatedAt: string } | null;
    }>('/api/db/get', {
      collectionPath: ref.collectionPath,
      docId: ref.id,
    });
    return wrapPgSnapshot(ref, res.exists ? res.doc : null);
  }
  const snap = await fsGetDoc(ref._raw as Parameters<typeof fsGetDoc>[0]);
  return wrapFsSnapshot(snap, ref);
}

export async function getDocFromServer(ref: CompatDocRef): Promise<DocumentSnapshot> {
  const mode = await getActiveDbMode();
  if (mode === 'postgres') {
    return getDoc(ref);
  }
  const snap = await fsGetDocFromServer(ref._raw as Parameters<typeof fsGetDocFromServer>[0]);
  return wrapFsSnapshot(snap, ref);
}

function buildPgQueryPayload(target: CompatCollectionRef | CompatQuery): Record<string, unknown> {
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
  const mode = await getActiveDbMode();
  if (mode === 'postgres') {
    const res = await pgRequest<{
      docs: Array<{ id: string; collection: string; data: Record<string, unknown>; createdAt: string; updatedAt: string }>;
    }>('/api/db/query', buildPgQueryPayload(target));
    const docs = res.docs.map((row) => {
      const ref: CompatDocRef = {
        __compatType: 'doc',
        collectionPath: row.collection || target.path,
        id: row.id,
        path: `${row.collection || target.path}/${row.id}`,
        _raw: null,
      };
      return wrapPgQuerySnapshot(ref, row);
    });
    return {
      docs,
      empty: docs.length === 0,
      size: docs.length,
      forEach: (cb) => docs.forEach(cb),
    };
  }
  const snap = await fsGetDocs(target._raw as Parameters<typeof fsGetDocs>[0]);
  const docs = snap.docs.map((d) => {
    const ref: CompatDocRef = {
      __compatType: 'doc',
      collectionPath: target.path,
      id: d.id,
      path: `${target.path}/${d.id}`,
      _raw: d.ref,
    };
    return wrapFsQuerySnapshot(d, ref);
  });
  return {
    docs,
    empty: snap.empty,
    size: snap.size,
    forEach: (cb) => docs.forEach(cb),
  };
}

export async function getCountFromServer(
  target: CompatCollectionRef | CompatQuery,
): Promise<{ data(): { count: number } }> {
  const mode = await getActiveDbMode();
  if (mode === 'postgres') {
    const res = await pgRequest<{ count: number }>('/api/db/count', buildPgQueryPayload(target));
    return { data: () => ({ count: res.count }) };
  }
  return fsGetCountFromServer(target._raw as Parameters<typeof fsGetCountFromServer>[0]);
}

export async function setDoc(
  ref: CompatDocRef,
  data: Record<string, unknown>,
  options?: { merge?: boolean },
): Promise<void> {
  const mode = await getActiveDbMode();
  if (mode === 'postgres') {
    await pgRequest('/api/db/write', {
      ops: [
        {
          type: 'set',
          collectionPath: ref.collectionPath,
          docId: ref.id,
          data: serializeForPg(data),
          merge: Boolean(options?.merge),
        },
      ],
    });
    return;
  }
  const fsData = serializeForFirestore(data) as DocumentData;
  if (options) {
    await fsSetDoc(ref._raw as Parameters<typeof fsSetDoc>[0], fsData, options);
  } else {
    await fsSetDoc(ref._raw as Parameters<typeof fsSetDoc>[0], fsData);
  }
}

export async function updateDoc(ref: CompatDocRef, data: Record<string, unknown>): Promise<void> {
  const mode = await getActiveDbMode();
  if (mode === 'postgres') {
    await pgRequest('/api/db/write', {
      ops: [
        {
          type: 'update',
          collectionPath: ref.collectionPath,
          docId: ref.id,
          data: serializeForPg(data),
        },
      ],
    });
    return;
  }
  await fsUpdateDoc(
    ref._raw as Parameters<typeof fsUpdateDoc>[0],
    serializeForFirestore(data) as DocumentData,
  );
}

export async function deleteDoc(ref: CompatDocRef): Promise<void> {
  const mode = await getActiveDbMode();
  if (mode === 'postgres') {
    await pgRequest('/api/db/write', {
      ops: [
        {
          type: 'delete',
          collectionPath: ref.collectionPath,
          docId: ref.id,
        },
      ],
    });
    return;
  }
  await fsDeleteDoc(ref._raw as Parameters<typeof fsDeleteDoc>[0]);
}

export async function addDoc(
  colRef: CompatCollectionRef,
  data: Record<string, unknown>,
): Promise<CompatDocRef> {
  const mode = await getActiveDbMode();
  if (mode === 'postgres') {
    const newId = generateAutoId();
    const docRef: CompatDocRef = {
      __compatType: 'doc',
      collectionPath: colRef.path,
      id: newId,
      path: `${colRef.path}/${newId}`,
      _raw: null,
    };
    await setDoc(docRef, data);
    return docRef;
  }
  const created = await fsAddDoc(
    colRef._raw as Parameters<typeof fsAddDoc>[0],
    serializeForFirestore(data) as DocumentData,
  );
  return {
    __compatType: 'doc',
    collectionPath: colRef.path,
    id: created.id,
    path: `${colRef.path}/${created.id}`,
    _raw: created,
  };
}

export function writeBatch(db: Firestore): WriteBatch {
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
      const mode = await getActiveDbMode();
      if (mode === 'postgres') {
        await pgRequest('/api/db/write', {
          ops: ops.map((op) => {
            if (op.type === 'delete') {
              return { type: 'delete', collectionPath: op.ref.collectionPath, docId: op.ref.id };
            }
            return {
              type: op.type,
              collectionPath: op.ref.collectionPath,
              docId: op.ref.id,
              data: serializeForPg(op.data),
              ...(op.type === 'set' ? { merge: Boolean(op.merge) } : {}),
            };
          }),
        });
        return;
      }
      const fsBatch = fsWriteBatch(db);
      for (const op of ops) {
        if (op.type === 'delete') {
          fsBatch.delete(op.ref._raw as Parameters<typeof fsBatch.delete>[0]);
        } else if (op.type === 'update') {
          fsBatch.update(
            op.ref._raw as Parameters<typeof fsBatch.update>[0],
            serializeForFirestore(op.data) as DocumentData,
          );
        } else if (op.merge) {
          fsBatch.set(
            op.ref._raw as Parameters<typeof fsBatch.set>[0],
            serializeForFirestore(op.data) as DocumentData,
            { merge: true },
          );
        } else {
          fsBatch.set(
            op.ref._raw as Parameters<typeof fsBatch.set>[0],
            serializeForFirestore(op.data) as DocumentData,
          );
        }
      }
      await fsBatch.commit();
    },
  };
  return batch;
}
