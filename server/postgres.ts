import { readFileSync } from 'node:fs';
import path from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { DEFAULT_CATEGORIES, SEED_PRODUCTS } from '../src/data/seedCatalog.ts';
import { DEFAULT_STORE_SETTINGS } from '../src/lib/storeSettings.ts';

export interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  role?: string;
}

type DocLookupFn = (collection: string, id: string) => Promise<Record<string, unknown> | null>;

export interface DbFilter {
  field: string;
  op: '==';
  value: unknown;
}

export interface DbOrderBy {
  field: string;
  direction: 'asc' | 'desc';
}

export interface DbCursor {
  id: string;
  orderValues: unknown[];
}

export interface DbQueryPayload {
  collectionPath: string;
  filters?: DbFilter[];
  orderBy?: DbOrderBy[];
  limitCount?: number;
  startAfter?: DbCursor | null;
}

export interface DbWriteOp {
  type: 'set' | 'update' | 'delete';
  collectionPath: string;
  docId: string;
  data?: Record<string, unknown>;
  merge?: boolean;
}

export interface DbDocumentRow {
  id: string;
  collection: string;
  data: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export class DbAccessError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const TOP_LEVEL_COLLECTIONS = new Set([
  'admins',
  'categories',
  'products',
  'orders',
  'orderTracking',
  'users',
  'womenProducerApplications',
  'coupons',
  'reviews',
  'supportRequests',
  'storeSettings',
  'adminAuditLogs',
  'customerNotes',
  'stockMovements',
  'storePages',
  'productStats',
  'test',
]);

const VALID_ID_RE = /^[a-zA-Z0-9_\-]{1,128}$/;
const VALID_FIELD_RE = /^[a-zA-Z0-9_]{1,64}$/;
const TRACKING_CODE_RE = /^RZM-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

let pool: Pool | null = null;
let schemaReady = false;
let schemaPromise: Promise<void> | null = null;

let healthCache: {
  expiresAt: number;
  result: {
    mode: 'postgres' | 'local';
    configured: boolean;
    connected: boolean;
    strict: boolean;
    reason?: string;
  };
} | null = null;

// In-memory store strictly used in non-strict preview environments when PostgreSQL is unavailable.
const localCollections = new Map<string, Map<string, DbDocumentRow>>();
let localSeeded = false;

function ensureLocalSeeded(): void {
  if (localSeeded) return;
  localSeeded = true;
  const nowIso = new Date().toISOString();

  const catMap = new Map<string, DbDocumentRow>();
  for (const cat of DEFAULT_CATEGORIES) {
    catMap.set(cat.id, {
      id: cat.id,
      collection: 'categories',
      data: { ...cat } as unknown as Record<string, unknown>,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  localCollections.set('categories', catMap);

  const prodMap = new Map<string, DbDocumentRow>();
  for (const prod of SEED_PRODUCTS) {
    prodMap.set(prod.id, {
      id: prod.id,
      collection: 'products',
      data: { ...prod } as unknown as Record<string, unknown>,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }
  localCollections.set('products', prodMap);

  const settingsMap = new Map<string, DbDocumentRow>();
  settingsMap.set('storefront', {
    id: 'storefront',
    collection: 'storeSettings',
    data: { ...DEFAULT_STORE_SETTINGS } as unknown as Record<string, unknown>,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
  localCollections.set('storeSettings', settingsMap);
}

function getLocalDoc(collection: string, id: string): DbDocumentRow | null {
  ensureLocalSeeded();
  return localCollections.get(collection)?.get(id) || null;
}

const localLookup: DocLookupFn = async (collection, id) => {
  const row = getLocalDoc(collection, id);
  return row ? row.data : null;
};

function makePgLookup(client: Pool | PoolClient): DocLookupFn {
  return async (collection, id) => {
    const res = await client.query(
      'SELECT data FROM app_documents WHERE collection = $1 AND id = $2 LIMIT 1',
      [collection, id],
    );
    if (!res.rowCount) return null;
    return (res.rows[0].data as Record<string, unknown>) || null;
  };
}

function isPlaceholderToken(val: string): boolean {
  const upper = val.trim().toUpperCase();
  return (
    upper === '' ||
    upper === 'USER' ||
    upper === 'PASSWORD' ||
    upper === 'GUCLU_BIR_SIFRE' ||
    upper === 'HOST' ||
    upper === 'YOUR_HOST' ||
    upper === 'MY_HOST' ||
    upper === 'DB_HOST' ||
    upper.startsWith('MY_') ||
    upper.startsWith('YOUR_')
  );
}

export function validateDatabaseUrl(raw: string): {
  valid: boolean;
  reason?: string;
  hostname?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { valid: false, reason: 'missing' };
  }
  if (isPlaceholderToken(trimmed)) {
    return { valid: false, reason: 'placeholder' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'invalid-url' };
  }
  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return { valid: false, reason: 'unsupported-protocol' };
  }
  if (!parsed.hostname || isPlaceholderToken(parsed.hostname)) {
    return { valid: false, reason: 'invalid-host' };
  }
  if (parsed.username && parsed.password && isPlaceholderToken(parsed.username) && isPlaceholderToken(parsed.password)) {
    return { valid: false, reason: 'placeholder-credentials' };
  }
  return { valid: true, hostname: parsed.hostname };
}

export function isPostgresConfigured(): boolean {
  return validateDatabaseUrl(process.env.DATABASE_URL || '').valid;
}

export function isStrictPostgresMode(): boolean {
  const flag = String(process.env.DB_STRICT_POSTGRES || '').trim().toLowerCase();
  if (flag === 'true' || flag === '1') return true;
  if (flag === 'false' || flag === '0') return false;

  const backend = String(process.env.VITE_DB_BACKEND || process.env.DB_BACKEND || '')
    .trim()
    .toLowerCase();
  if (backend === 'postgres' || backend === 'postgresql' || backend === 'pg') return true;

  const appUrl = String(process.env.APP_URL || '').trim();
  const isAiStudioPreview = /ais-(dev|pre)-/i.test(appUrl);
  if (isAiStudioPreview) return false;

  // On self-hosted production servers (non-AI-Studio), stay strictly in PostgreSQL mode.
  return process.env.NODE_ENV === 'production';
}

export function isPgConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  if (
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'ETIMEDOUT' ||
    code === 'EHOSTUNREACH' ||
    code === 'ECONNRESET' ||
    code === '57P03' ||
    code === '08001' ||
    code === '08006'
  ) {
    return true;
  }
  const msg = typeof e.message === 'string' ? e.message : '';
  return /ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EHOSTUNREACH|Connection terminated/i.test(msg);
}

function classifyPgError(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { code?: unknown; message?: unknown };
    if (typeof e.code === 'string' && e.code.trim()) return e.code.trim();
    if (typeof e.message === 'string' && /ECONNREFUSED/i.test(e.message)) return 'ECONNREFUSED';
  }
  return 'connection-failed';
}

export function getPool(): Pool {
  const validation = validateDatabaseUrl(process.env.DATABASE_URL || '');
  if (!validation.valid) {
    throw new DbAccessError(
      503,
      'postgres-unconfigured',
      'DATABASE_URL geçerli bir PostgreSQL bağlantısı olarak yapılandırılmamış.',
    );
  }
  if (!pool) {
    const connectionString = (process.env.DATABASE_URL || '').trim();
    const useSsl =
      process.env.PGSSL === 'true' ||
      process.env.PGSSL === '1' ||
      /sslmode=(require|verify-full|verify-ca)/i.test(connectionString);
    pool = new Pool({
      connectionString,
      max: Number(process.env.PG_POOL_MAX) || 12,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 4_000,
      ...(useSsl ? { ssl: { rejectUnauthorized: process.env.PGSSL_REJECT_UNAUTHORIZED !== 'false' } } : {}),
    });
    pool.on('error', (err) => {
      console.error('[PostgreSQL pool error]:', err.message);
    });
  }
  return pool;
}

export async function ensurePostgresSchema(): Promise<void> {
  if (!isPostgresConfigured()) return;
  if (schemaReady) return;
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const schemaPath = path.resolve(process.cwd(), 'src', 'db', 'schema.sql');
      const sql = readFileSync(schemaPath, 'utf-8');
      await getPool().query(sql);
      schemaReady = true;
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
}

export async function checkPostgresHealth(): Promise<{
  mode: 'postgres' | 'local';
  configured: boolean;
  connected: boolean;
  strict: boolean;
  reason?: string;
}> {
  const validation = validateDatabaseUrl(process.env.DATABASE_URL || '');
  if (!validation.valid) {
    return {
      mode: 'local',
      configured: false,
      connected: false,
      strict: false,
      ...(validation.reason && validation.reason !== 'missing' ? { reason: validation.reason } : {}),
    };
  }
  const now = Date.now();
  if (healthCache && now < healthCache.expiresAt) {
    return healthCache.result;
  }
  try {
    await ensurePostgresSchema();
    await getPool().query('SELECT 1');
    const result = {
      mode: 'postgres' as const,
      configured: true,
      connected: true,
      strict: true,
    };
    healthCache = { expiresAt: now + 5_000, result };
    return result;
  } catch (err) {
    const strict = isStrictPostgresMode();
    const result = {
      mode: strict ? ('postgres' as const) : ('local' as const),
      configured: true,
      connected: false,
      strict,
      reason: classifyPgError(err),
    };
    healthCache = { expiresAt: now + 5_000, result };
    return result;
  }
}

export async function shouldUseLocalFallback(): Promise<boolean> {
  if (isStrictPostgresMode()) return false;
  const health = await checkPostgresHealth();
  return !health.connected;
}

export function normalizeCollectionPath(raw: string): {
  normalized: string;
  segments: string[];
  topLevel: string;
  ownerUid?: string;
  parentOrderId?: string;
  subcollection?: string;
} {
  if (typeof raw !== 'string') {
    throw new DbAccessError(400, 'invalid-argument', 'Geçersiz koleksiyon yolu.');
  }
  const cleaned = raw.trim().replace(/^\/+|\/+$/g, '');
  if (!cleaned) {
    throw new DbAccessError(400, 'invalid-argument', 'Boş koleksiyon yolu.');
  }
  const segments = cleaned.split('/');

  if (segments.length === 1) {
    const col = segments[0];
    if (!TOP_LEVEL_COLLECTIONS.has(col)) {
      throw new DbAccessError(403, 'permission-denied', 'Bu koleksiyona erişim izni yok.');
    }
    return { normalized: col, segments, topLevel: col };
  }

  if (segments.length === 3) {
    const [parent, parentId, sub] = segments;
    if (!VALID_ID_RE.test(parentId)) {
      throw new DbAccessError(400, 'invalid-argument', 'Geçersiz üst belge kimliği.');
    }
    if (parent === 'orders' && sub === 'items') {
      return {
        normalized: `orders/${parentId}/items`,
        segments,
        topLevel: 'orders',
        parentOrderId: parentId,
        subcollection: 'items',
      };
    }
    if (parent === 'users' && (sub === 'wishlist' || sub === 'recommendations')) {
      return {
        normalized: `users/${parentId}/${sub}`,
        segments,
        topLevel: 'users',
        ownerUid: parentId,
        subcollection: sub,
      };
    }
  }

  throw new DbAccessError(403, 'permission-denied', 'Desteklenmeyen veya yetkisiz koleksiyon yolu.');
}

function assertValidDocId(collection: string, docId: string): string {
  if (typeof docId !== 'string') {
    throw new DbAccessError(400, 'invalid-argument', 'Geçersiz belge kimliği.');
  }
  const id = docId.trim();
  if (collection === 'orderTracking') {
    if (!TRACKING_CODE_RE.test(id)) {
      throw new DbAccessError(400, 'invalid-argument', 'Geçersiz takip kodu biçimi.');
    }
    return id;
  }
  if (!VALID_ID_RE.test(id)) {
    throw new DbAccessError(400, 'invalid-argument', 'Geçersiz belge kimliği.');
  }
  return id;
}

function assertValidField(field: string): string {
  if (typeof field !== 'string' || !VALID_FIELD_RE.test(field)) {
    throw new DbAccessError(400, 'invalid-argument', `Geçersiz alan adı: ${String(field)}`);
  }
  return field;
}

function isPrimaryAdminEmail(email: string, adminEmail: string): boolean {
  return email.trim().toLowerCase() === adminEmail.trim().toLowerCase();
}

async function resolveAdminRole(
  lookupDoc: DocLookupFn,
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
): Promise<string | null> {
  if (!auth || !auth.emailVerified) return null;
  if (isPrimaryAdminEmail(auth.email, primaryAdminEmail)) return 'super_admin';
  if (auth.role && ['super_admin', 'orders', 'catalog', 'editor', 'support'].includes(auth.role)) {
    return auth.role;
  }
  const rowData = await lookupDoc('admins', auth.uid);
  if (!rowData) return null;
  return typeof rowData.role === 'string' && rowData.role.trim() ? rowData.role.trim() : 'super_admin';
}

function hasRole(role: string | null, allowed: string[]): boolean {
  return role !== null && allowed.includes(role);
}

function isSafeUrlValue(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (trimmed === '') return true;
  if (trimmed.length > 300) return false;
  if (trimmed.startsWith('//')) return false;
  if (trimmed.startsWith('/')) return true;
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) return true;
  return false;
}

function validateProductUrls(data: Record<string, unknown>): void {
  if ('imageUrl' in data && !isSafeUrlValue(data.imageUrl)) {
    throw new DbAccessError(400, 'invalid-argument', 'Geçersiz görsel bağlantısı.');
  }
  if ('imageUrls' in data && data.imageUrls !== undefined) {
    if (!Array.isArray(data.imageUrls) || data.imageUrls.length > 8) {
      throw new DbAccessError(400, 'invalid-argument', 'Görsel listesi en fazla 8 adet olabilir.');
    }
    for (const item of data.imageUrls) {
      if (!isSafeUrlValue(item)) {
        throw new DbAccessError(400, 'invalid-argument', 'Geçersiz galeri görsel bağlantısı.');
      }
    }
  }
}

async function authorizeRead(
  lookupDoc: DocLookupFn,
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
  collectionPath: string,
  action: 'get' | 'list',
  docId?: string,
  filters?: DbFilter[],
  existingRow?: DbDocumentRow | null,
): Promise<void> {
  const info = normalizeCollectionPath(collectionPath);
  const role = await resolveAdminRole(lookupDoc, auth, primaryAdminEmail);

  // Public storefront catalog & config
  if (
    info.topLevel === 'products' ||
    info.topLevel === 'categories' ||
    info.topLevel === 'storeSettings' ||
    info.topLevel === 'storePages' ||
    info.topLevel === 'productStats' ||
    info.topLevel === 'test'
  ) {
    if (info.topLevel === 'test' && action === 'list') {
      throw new DbAccessError(403, 'permission-denied', 'Bu koleksiyon listelenemez.');
    }
    return;
  }

  // Reviews: public read of approved reviews; admins/owners can read all
  if (info.topLevel === 'reviews') {
    if (hasRole(role, ['super_admin', 'support', 'catalog', 'editor'])) return;
    if (action === 'get') {
      if (existingRow && (existingRow.data.approved === true || (auth && existingRow.data.userId === auth.uid))) {
        return;
      }
      if (!existingRow) return;
      throw new DbAccessError(403, 'permission-denied', 'Bu yoruma erişim yetkiniz yok.');
    }
    const approvedFilter = filters?.find((f) => f.field === 'approved' && f.op === '==' && f.value === true);
    const ownerFilter =
      auth && filters?.find((f) => f.field === 'userId' && f.op === '==' && f.value === auth.uid);
    if (approvedFilter || ownerFilter) return;
    throw new DbAccessError(403, 'permission-denied', 'Yalnızca onaylı yorumlar veya kendi yorumlarınız listelenebilir.');
  }

  // Order tracking projection: single get by valid code only (no list enumeration)
  if (info.topLevel === 'orderTracking') {
    if (action === 'get' && docId && TRACKING_CODE_RE.test(docId)) return;
    if (hasRole(role, ['super_admin', 'orders'])) return;
    throw new DbAccessError(403, 'permission-denied', 'Takip kodları toplu listelenemez.');
  }

  // Coupons: public only for active==true or exact code lookup
  if (info.topLevel === 'coupons') {
    if (hasRole(role, ['super_admin', 'orders', 'catalog'])) return;
    if (action === 'list') {
      const hasActive = filters?.some((f) => f.field === 'active' && f.op === '==' && f.value === true);
      const hasCode = filters?.some((f) => f.field === 'code' && f.op === '==' && typeof f.value === 'string');
      if (hasActive || hasCode) return;
    }
    if (action === 'get') return;
    throw new DbAccessError(403, 'permission-denied', 'Kuponları listeleme yetkiniz yok.');
  }

  // Orders & order line items: PII isolated to verified owner or admin
  if (info.topLevel === 'orders') {
    if (hasRole(role, ['super_admin', 'orders'])) return;
    if (!auth || !auth.emailVerified) {
      throw new DbAccessError(401, 'unauthenticated', 'Siparişleri görüntülemek için giriş yapın.');
    }
    if (info.subcollection === 'items' && info.parentOrderId) {
      const parentData = await lookupDoc('orders', info.parentOrderId);
      if (parentData && parentData.userId === auth.uid) {
        return;
      }
      throw new DbAccessError(403, 'permission-denied', 'Bu sipariş kalemlerine erişim yetkiniz yok.');
    }
    if (action === 'get') {
      if (!existingRow || existingRow.data.userId === auth.uid) return;
      throw new DbAccessError(403, 'permission-denied', 'Bu siparişe erişim yetkiniz yok.');
    }
    const ownerFilter = filters?.find((f) => f.field === 'userId' && f.op === '==' && f.value === auth.uid);
    if (ownerFilter) return;
    throw new DbAccessError(403, 'permission-denied', 'Yalnızca kendi siparişlerinizi listeleyebilirsiniz.');
  }

  // Users & private subcollections
  if (info.topLevel === 'users') {
    if (hasRole(role, ['super_admin', 'orders', 'support'])) return;
    if (!auth || !auth.emailVerified) {
      throw new DbAccessError(401, 'unauthenticated', 'Profil verileri için giriş yapın.');
    }
    if (info.subcollection && info.ownerUid === auth.uid) return;
    if (!info.subcollection && action === 'get' && docId === auth.uid) return;
    throw new DbAccessError(403, 'permission-denied', 'Yalnızca kendi kullanıcı verinize erişebilirsiniz.');
  }

  // Support requests: owner or admin
  if (info.topLevel === 'supportRequests') {
    if (hasRole(role, ['super_admin', 'support', 'orders'])) return;
    if (!auth || !auth.emailVerified) {
      throw new DbAccessError(401, 'unauthenticated', 'Destek talepleri için giriş yapın.');
    }
    if (action === 'get' && (!existingRow || existingRow.data.userId === auth.uid)) return;
    if (action === 'list' && filters?.some((f) => f.field === 'userId' && f.op === '==' && f.value === auth.uid)) {
      return;
    }
    throw new DbAccessError(403, 'permission-denied', 'Bu destek taleplerine erişim yetkiniz yok.');
  }

  // Admins collection: verified user can read their own admin record; super_admin can list/read all
  if (info.topLevel === 'admins') {
    if (hasRole(role, ['super_admin'])) return;
    if (action === 'get' && auth && auth.emailVerified && docId === auth.uid) return;
    throw new DbAccessError(403, 'permission-denied', 'Yönetici listesine erişim yetkiniz yok.');
  }

  // Strictly admin-only collections
  if (
    info.topLevel === 'womenProducerApplications' ||
    info.topLevel === 'adminAuditLogs' ||
    info.topLevel === 'customerNotes' ||
    info.topLevel === 'stockMovements'
  ) {
    if (role !== null) return;
    throw new DbAccessError(403, 'permission-denied', 'Bu alana yalnızca yöneticiler erişebilir.');
  }

  throw new DbAccessError(403, 'permission-denied', 'Bu işlem için yetkiniz yok.');
}

async function authorizeWrite(
  lookupDoc: DocLookupFn,
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
  op: DbWriteOp,
  existingRow: DbDocumentRow | null,
): Promise<void> {
  const info = normalizeCollectionPath(op.collectionPath);
  const role = await resolveAdminRole(lookupDoc, auth, primaryAdminEmail);
  const incomingData = op.data || {};

  // Public productStats updates (view/cart counters)
  if (info.topLevel === 'productStats') {
    if (op.type === 'delete') {
      if (hasRole(role, ['super_admin', 'catalog'])) return;
      throw new DbAccessError(403, 'permission-denied', 'İstatistik silmek için yönetici yetkisi gerekir.');
    }
    return;
  }

  // Public women producer application submission
  if (info.topLevel === 'womenProducerApplications') {
    if (op.type === 'set' && !existingRow) {
      if (incomingData.status && incomingData.status !== 'Yeni Başvuru') {
        throw new DbAccessError(400, 'invalid-argument', 'Başvuru başlangıç durumu geçersiz.');
      }
      return;
    }
    if (role !== null) return;
    throw new DbAccessError(403, 'permission-denied', 'Başvuruları düzenlemek için yönetici yetkisi gerekir.');
  }

  // Guest or member order creation (plus line items & tracking projection)
  if (info.topLevel === 'orders') {
    if (hasRole(role, ['super_admin', 'orders'])) return;
    if (op.type === 'set' && !existingRow) {
      if (info.subcollection === 'items') return;
      const isGuest = incomingData.isGuest === true && incomingData.userId === 'guest';
      const isMember = Boolean(auth && auth.emailVerified && incomingData.userId === auth.uid);
      if (isGuest || isMember) return;
      throw new DbAccessError(403, 'permission-denied', 'Sipariş oluşturmak için geçerli kullanıcı bilgisi gerekir.');
    }
    if (op.type === 'update' && auth && auth.emailVerified && existingRow?.data.userId === auth.uid) {
      // Allow owners to cancel non-terminal orders
      const prevStatus = String(existingRow.data.status || '');
      if (
        prevStatus !== 'Teslim Edildi' &&
        prevStatus !== 'İptal Edildi' &&
        incomingData.status === 'İptal Edildi'
      ) {
        return;
      }
    }
    throw new DbAccessError(403, 'permission-denied', 'Bu siparişi değiştirme yetkiniz yok.');
  }

  if (info.topLevel === 'orderTracking') {
    if (hasRole(role, ['super_admin', 'orders'])) return;
    if (op.type === 'set' && !existingRow) return;
    if (op.type === 'update' && auth && auth.emailVerified && incomingData.status === 'İptal Edildi') {
      return;
    }
    throw new DbAccessError(403, 'permission-denied', 'Takip kaydını değiştirme yetkiniz yok.');
  }

  // User profiles & personal wishlist / recommendations
  if (info.topLevel === 'users') {
    if (hasRole(role, ['super_admin'])) return;
    if (!auth || !auth.emailVerified) {
      throw new DbAccessError(401, 'unauthenticated', 'Bu işlem için giriş yapmanız gerekir.');
    }
    if (info.subcollection && info.ownerUid === auth.uid) return;
    if (!info.subcollection && op.docId === auth.uid) return;
    throw new DbAccessError(403, 'permission-denied', 'Yalnızca kendi profilinizi güncelleyebilirsiniz.');
  }

  // Product reviews
  if (info.topLevel === 'reviews') {
    if (hasRole(role, ['super_admin', 'support', 'catalog', 'editor'])) return;
    if (op.type === 'set' && !existingRow && auth && auth.emailVerified && incomingData.userId === auth.uid) {
      return;
    }
    throw new DbAccessError(403, 'permission-denied', 'Yorumları düzenlemek için yetkiniz yok.');
  }

  // Support requests
  if (info.topLevel === 'supportRequests') {
    if (hasRole(role, ['super_admin', 'support', 'orders'])) return;
    if (op.type === 'set' && !existingRow && auth && auth.emailVerified && incomingData.userId === auth.uid) {
      return;
    }
    throw new DbAccessError(403, 'permission-denied', 'Destek talebini değiştirme yetkiniz yok.');
  }

  // Products & Categories (admin roles: super_admin / catalog; orders role may adjust product stock)
  if (info.topLevel === 'products') {
    if (op.type !== 'delete') validateProductUrls(incomingData);
    if (hasRole(role, ['super_admin', 'catalog'])) return;
    if (op.type === 'update' && hasRole(role, ['orders'])) {
      const keys = Object.keys(incomingData);
      if (keys.every((k) => k === 'stock' || k === 'updatedAt' || k === 'variantOptions')) return;
    }
    throw new DbAccessError(403, 'permission-denied', 'Ürünleri düzenlemek için yönetici yetkisi gerekir.');
  }

  if (info.topLevel === 'categories') {
    if (hasRole(role, ['super_admin', 'catalog'])) return;
    throw new DbAccessError(403, 'permission-denied', 'Kategorileri düzenlemek için yönetici yetkisi gerekir.');
  }

  if (info.topLevel === 'storeSettings' || info.topLevel === 'storePages') {
    if (hasRole(role, ['super_admin', 'catalog', 'editor'])) return;
    throw new DbAccessError(403, 'permission-denied', 'Mağaza ayarları ve sayfalar için yönetici yetkisi gerekir.');
  }

  if (info.topLevel === 'coupons') {
    if (hasRole(role, ['super_admin', 'orders', 'catalog'])) return;
    throw new DbAccessError(403, 'permission-denied', 'Kuponları düzenlemek için yönetici yetkisi gerekir.');
  }

  if (info.topLevel === 'customerNotes' || info.topLevel === 'stockMovements') {
    if (role !== null) return;
    throw new DbAccessError(403, 'permission-denied', 'Bu kayıt için yönetici yetkisi gerekir.');
  }

  if (info.topLevel === 'adminAuditLogs') {
    if (role !== null && op.type === 'set' && !existingRow) return;
    throw new DbAccessError(403, 'permission-denied', 'Denetim günlükleri değiştirilemez.');
  }

  if (info.topLevel === 'admins') {
    if (hasRole(role, ['super_admin'])) return;
    throw new DbAccessError(403, 'permission-denied', 'Yönetici rollerini yalnızca süper yönetici değiştirebilir.');
  }

  throw new DbAccessError(403, 'permission-denied', 'Bu yazma işlemi için yetkiniz yok.');
}

function isSentinel(val: unknown): val is Record<string, unknown> {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val) && '__dbSentinel' in (val as Record<string, unknown>);
}

function encodeValueForStorage(val: unknown, nowIso: string): unknown {
  if (val === undefined) return null;
  if (isSentinel(val)) {
    if (val.__dbSentinel === 'serverTimestamp') {
      return { __dbSentinel: 'timestamp', iso: nowIso };
    }
    if (val.__dbSentinel === 'timestamp' && typeof val.iso === 'string') {
      return { __dbSentinel: 'timestamp', iso: val.iso };
    }
    if (val.__dbSentinel === 'increment') {
      const delta = Number(val.delta);
      return Number.isFinite(delta) ? delta : 0;
    }
  }
  if (Array.isArray(val)) {
    return val.map((item) => encodeValueForStorage(item, nowIso));
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v === undefined) continue;
      out[k] = encodeValueForStorage(v, nowIso);
    }
    return out;
  }
  return val;
}

function applyIncrementsAndMerge(
  base: Record<string, unknown>,
  patch: Record<string, unknown>,
  nowIso: string,
): Record<string, unknown> {
  const next: Record<string, unknown> = { ...base };
  for (const [key, rawVal] of Object.entries(patch)) {
    if (rawVal === undefined) continue;
    if (isSentinel(rawVal) && rawVal.__dbSentinel === 'increment') {
      const delta = Number(rawVal.delta);
      const prevNum = Number(next[key]);
      next[key] = (Number.isFinite(prevNum) ? prevNum : 0) + (Number.isFinite(delta) ? delta : 0);
    } else {
      next[key] = encodeValueForStorage(rawVal, nowIso);
    }
  }
  return next;
}

function rowToDoc(row: {
  id: string;
  collection: string;
  data: Record<string, unknown>;
  created_at: Date | string;
  updated_at: Date | string;
}): DbDocumentRow {
  return {
    id: row.id,
    collection: row.collection,
    data: row.data || {},
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

function extractSortableSqlExpr(field: string, params: unknown[]): string {
  if (field === 'createdAt') return 'created_at';
  if (field === 'updatedAt') return 'updated_at';
  const safeField = assertValidField(field);
  params.push(safeField);
  const idx = params.length;
  return `COALESCE(data->$${idx}->>'iso', data->>$${idx})`;
}

export async function getDocumentByPath(
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
  collectionPath: string,
  docId: string,
): Promise<DbDocumentRow | null> {
  const info = normalizeCollectionPath(collectionPath);
  const validId = assertValidDocId(info.topLevel, docId);

  if (await shouldUseLocalFallback()) {
    const existing = getLocalDoc(info.normalized, validId);
    await authorizeRead(localLookup, auth, primaryAdminEmail, collectionPath, 'get', validId, undefined, existing);
    return existing;
  }

  await ensurePostgresSchema();
  const dbPool = getPool();

  const res = await dbPool.query(
    'SELECT id, collection, data, created_at, updated_at FROM app_documents WHERE collection = $1 AND id = $2 LIMIT 1',
    [info.normalized, validId],
  );
  const existing = res.rowCount ? rowToDoc(res.rows[0]) : null;
  await authorizeRead(
    makePgLookup(dbPool),
    auth,
    primaryAdminEmail,
    collectionPath,
    'get',
    validId,
    undefined,
    existing,
  );
  return existing;
}

function buildFilterClause(
  collection: string,
  filters: DbFilter[] | undefined,
  params: unknown[],
): string {
  const clauses: string[] = [];
  params.push(collection);
  clauses.push(`collection = $${params.length}`);

  if (Array.isArray(filters)) {
    for (const f of filters) {
      if (!f || f.op !== '==') {
        throw new DbAccessError(400, 'invalid-argument', 'Desteklenmeyen sorgu operatörü.');
      }
      const field = assertValidField(f.field);
      params.push(field);
      const fieldIdx = params.length;
      if (typeof f.value === 'boolean') {
        params.push(f.value ? 'true' : 'false');
        clauses.push(`(data->>$${fieldIdx}) = $${params.length}`);
      } else if (typeof f.value === 'number' && Number.isFinite(f.value)) {
        params.push(f.value);
        clauses.push(`(data->>$${fieldIdx})::numeric = $${params.length}`);
      } else if (f.value === null) {
        clauses.push(`(data->$${fieldIdx} IS NULL OR jsonb_typeof(data->$${fieldIdx}) = 'null')`);
      } else {
        params.push(String(f.value));
        clauses.push(`(data->>$${fieldIdx}) = $${params.length}`);
      }
    }
  }
  return clauses.join(' AND ');
}

function normalizeComparable(val: unknown): string | number {
  if (val === null || val === undefined) return '';
  if (isSentinel(val) && val.__dbSentinel === 'timestamp' && typeof val.iso === 'string') {
    return Date.parse(val.iso) || 0;
  }
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const asDate = Date.parse(val);
    if (/^\d{4}-\d{2}-\d{2}T/.test(val) && Number.isFinite(asDate)) return asDate;
    return val;
  }
  return String(val);
}

function getDocSortValue(row: DbDocumentRow, field: string): unknown {
  if (field === 'createdAt') return row.data.createdAt ?? row.createdAt;
  if (field === 'updatedAt') return row.data.updatedAt ?? row.updatedAt;
  return row.data[field];
}

function matchesLocalFilters(row: DbDocumentRow, filters?: DbFilter[]): boolean {
  if (!Array.isArray(filters) || filters.length === 0) return true;
  for (const f of filters) {
    if (!f || f.op !== '==') {
      throw new DbAccessError(400, 'invalid-argument', 'Desteklenmeyen sorgu operatörü.');
    }
    const field = assertValidField(f.field);
    const actual = row.data[field];
    if (f.value === null) {
      if (actual !== null && actual !== undefined) return false;
    } else if (typeof f.value === 'boolean') {
      if (actual !== f.value && String(actual) !== String(f.value)) return false;
    } else if (typeof f.value === 'number' && Number.isFinite(f.value)) {
      if (Number(actual) !== f.value) return false;
    } else if (String(actual ?? '') !== String(f.value)) {
      return false;
    }
  }
  return true;
}

export async function queryDocuments(
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
  payload: DbQueryPayload,
): Promise<DbDocumentRow[]> {
  const info = normalizeCollectionPath(payload.collectionPath);
  const maxLimit = Math.min(Math.max(Number(payload.limitCount) || 500, 1), 1500);
  const orderSpecs = Array.isArray(payload.orderBy) ? payload.orderBy : [];

  if (await shouldUseLocalFallback()) {
    ensureLocalSeeded();
    await authorizeRead(
      localLookup,
      auth,
      primaryAdminEmail,
      payload.collectionPath,
      'list',
      undefined,
      payload.filters,
    );
    const colMap = localCollections.get(info.normalized);
    let rows = colMap
      ? Array.from(colMap.values()).filter((r) => matchesLocalFilters(r, payload.filters))
      : [];
    if (orderSpecs.length > 0) {
      rows.sort((a, b) => {
        for (const spec of orderSpecs) {
          const av = normalizeComparable(getDocSortValue(a, spec.field));
          const bv = normalizeComparable(getDocSortValue(b, spec.field));
          let cmp = 0;
          if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
          else cmp = String(av).localeCompare(String(bv));
          if (cmp !== 0) return spec.direction === 'asc' ? cmp : -cmp;
        }
        return a.id.localeCompare(b.id);
      });
    }
    if (payload.startAfter?.id) {
      const idx = rows.findIndex((r) => r.id === payload.startAfter?.id);
      if (idx >= 0) rows = rows.slice(idx + 1);
    }
    return rows.slice(0, maxLimit);
  }

  await ensurePostgresSchema();
  const dbPool = getPool();

  await authorizeRead(
    makePgLookup(dbPool),
    auth,
    primaryAdminEmail,
    payload.collectionPath,
    'list',
    undefined,
    payload.filters,
  );

  const params: unknown[] = [];
  const whereSql = buildFilterClause(info.normalized, payload.filters, params);
  let orderSql = '';
  if (orderSpecs.length > 0) {
    const parts: string[] = [];
    for (const o of orderSpecs) {
      const expr = extractSortableSqlExpr(o.field, params);
      const dir = o.direction === 'asc' ? 'ASC' : 'DESC';
      parts.push(`${expr} ${dir} NULLS LAST`);
    }
    parts.push('id ASC');
    orderSql = `ORDER BY ${parts.join(', ')}`;
  }

  // If cursor pagination is requested, fetch up to a bounded window and slice accurately in JS
  const fetchLimit = payload.startAfter ? Math.min(maxLimit + 500, 2000) : maxLimit;
  params.push(fetchLimit);
  const limitPlaceholder = `$${params.length}`;

  const res = await dbPool.query(
    `SELECT id, collection, data, created_at, updated_at FROM app_documents WHERE ${whereSql} ${orderSql} LIMIT ${limitPlaceholder}`,
    params,
  );

  let rows = res.rows.map(rowToDoc);

  // Enforce row-level sorting consistency for mixed numeric/string JSONB values
  if (orderSpecs.length > 0) {
    rows.sort((a, b) => {
      for (const spec of orderSpecs) {
        const av = normalizeComparable(getDocSortValue(a, spec.field));
        const bv = normalizeComparable(getDocSortValue(b, spec.field));
        let cmp = 0;
        if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
        else cmp = String(av).localeCompare(String(bv));
        if (cmp !== 0) return spec.direction === 'asc' ? cmp : -cmp;
      }
      return a.id.localeCompare(b.id);
    });
  }

  if (payload.startAfter?.id) {
    const idx = rows.findIndex((r) => r.id === payload.startAfter?.id);
    if (idx >= 0) {
      rows = rows.slice(idx + 1);
    }
  }

  return rows.slice(0, maxLimit);
}

export async function countDocuments(
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
  payload: DbQueryPayload,
): Promise<number> {
  const info = normalizeCollectionPath(payload.collectionPath);

  if (await shouldUseLocalFallback()) {
    ensureLocalSeeded();
    await authorizeRead(
      localLookup,
      auth,
      primaryAdminEmail,
      payload.collectionPath,
      'list',
      undefined,
      payload.filters,
    );
    const colMap = localCollections.get(info.normalized);
    if (!colMap) return 0;
    return Array.from(colMap.values()).filter((r) => matchesLocalFilters(r, payload.filters)).length;
  }

  await ensurePostgresSchema();
  const dbPool = getPool();

  await authorizeRead(
    makePgLookup(dbPool),
    auth,
    primaryAdminEmail,
    payload.collectionPath,
    'list',
    undefined,
    payload.filters,
  );

  const params: unknown[] = [];
  const whereSql = buildFilterClause(info.normalized, payload.filters, params);
  const res = await dbPool.query(`SELECT COUNT(*)::int AS cnt FROM app_documents WHERE ${whereSql}`, params);
  return Number(res.rows[0]?.cnt || 0);
}

export async function executeWriteOps(
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
  ops: DbWriteOp[],
): Promise<void> {
  if (!Array.isArray(ops) || ops.length === 0) return;
  if (ops.length > 500) {
    throw new DbAccessError(400, 'invalid-argument', 'Tek işlemde en fazla 500 kayıt yazılabilir.');
  }

  const nowIso = new Date().toISOString();

  if (await shouldUseLocalFallback()) {
    ensureLocalSeeded();
    for (const op of ops) {
      if (!op || !['set', 'update', 'delete'].includes(op.type)) {
        throw new DbAccessError(400, 'invalid-argument', 'Geçersiz yazma işlemi.');
      }
      const info = normalizeCollectionPath(op.collectionPath);
      const validId = assertValidDocId(info.topLevel, op.docId);
      const existingRow = getLocalDoc(info.normalized, validId);
      await authorizeWrite(localLookup, auth, primaryAdminEmail, { ...op, docId: validId }, existingRow);

      let colMap = localCollections.get(info.normalized);
      if (!colMap) {
        colMap = new Map<string, DbDocumentRow>();
        localCollections.set(info.normalized, colMap);
      }

      if (op.type === 'delete') {
        colMap.delete(validId);
        continue;
      }

      const patch = op.data && typeof op.data === 'object' ? op.data : {};
      if (op.type === 'update') {
        if (!existingRow) {
          throw new DbAccessError(404, 'not-found', `Güncellenecek kayıt bulunamadı: ${info.normalized}/${validId}`);
        }
        const merged = applyIncrementsAndMerge(existingRow.data, patch, nowIso);
        colMap.set(validId, {
          ...existingRow,
          data: merged,
          updatedAt: nowIso,
        });
        continue;
      }

      const nextData =
        op.merge && existingRow
          ? applyIncrementsAndMerge(existingRow.data, patch, nowIso)
          : applyIncrementsAndMerge({}, patch, nowIso);
      colMap.set(validId, {
        id: validId,
        collection: info.normalized,
        data: nextData,
        createdAt: existingRow ? existingRow.createdAt : nowIso,
        updatedAt: nowIso,
      });
    }
    return;
  }

  await ensurePostgresSchema();
  const client = await getPool().connect();

  try {
    await client.query('BEGIN');

    for (const op of ops) {
      if (!op || !['set', 'update', 'delete'].includes(op.type)) {
        throw new DbAccessError(400, 'invalid-argument', 'Geçersiz yazma işlemi.');
      }
      const info = normalizeCollectionPath(op.collectionPath);
      const validId = assertValidDocId(info.topLevel, op.docId);

      const existingRes = await client.query(
        'SELECT id, collection, data, created_at, updated_at FROM app_documents WHERE collection = $1 AND id = $2 FOR UPDATE',
        [info.normalized, validId],
      );
      const existingRow = existingRes.rowCount ? rowToDoc(existingRes.rows[0]) : null;

      await authorizeWrite(
        makePgLookup(client),
        auth,
        primaryAdminEmail,
        { ...op, docId: validId },
        existingRow,
      );

      if (op.type === 'delete') {
        await client.query('DELETE FROM app_documents WHERE collection = $1 AND id = $2', [
          info.normalized,
          validId,
        ]);
        continue;
      }

      const patch = op.data && typeof op.data === 'object' ? op.data : {};

      if (op.type === 'update') {
        if (!existingRow) {
          throw new DbAccessError(404, 'not-found', `Güncellenecek kayıt bulunamadı: ${info.normalized}/${validId}`);
        }
        const merged = applyIncrementsAndMerge(existingRow.data, patch, nowIso);
        await client.query(
          'UPDATE app_documents SET data = $1::jsonb, updated_at = NOW() WHERE collection = $2 AND id = $3',
          [JSON.stringify(merged), info.normalized, validId],
        );
        continue;
      }

      // set (optionally merge)
      const nextData =
        op.merge && existingRow
          ? applyIncrementsAndMerge(existingRow.data, patch, nowIso)
          : applyIncrementsAndMerge({}, patch, nowIso);

      await client.query(
        `INSERT INTO app_documents (collection, id, data, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, NOW(), NOW())
         ON CONFLICT (collection, id)
         DO UPDATE SET data = EXCLUDED.data, updated_at = NOW()`,
        [info.normalized, validId, JSON.stringify(nextData)],
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export async function getEffectiveStaffRole(
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
): Promise<string | null> {
  if (!auth || !auth.emailVerified) return null;
  const useLocal = await shouldUseLocalFallback();
  if (!useLocal) {
    await ensurePostgresSchema();
  }
  const lookup = useLocal ? localLookup : makePgLookup(getPool());
  return resolveAdminRole(lookup, auth, primaryAdminEmail);
}

export async function canAdminReadUsers(
  auth: VerifiedAuthUser | null,
  primaryAdminEmail: string,
): Promise<boolean> {
  const role = await getEffectiveStaffRole(auth, primaryAdminEmail);
  return hasRole(role, ['super_admin', 'orders', 'support']);
}

export async function syncAdminRoleDoc(
  uid: string,
  email: string,
  displayName: string,
  role: 'super_admin' | 'orders' | 'catalog' | 'editor',
): Promise<void> {
  const validId = assertValidDocId('admins', uid);
  const nowIso = new Date().toISOString();
  const docData: Record<string, unknown> = {
    uid: validId,
    email: email.trim().toLowerCase().slice(0, 160),
    displayName: (displayName || '').trim().slice(0, 120),
    role,
    createdAt: { __dbSentinel: 'timestamp', iso: nowIso },
  };

  if (await shouldUseLocalFallback()) {
    ensureLocalSeeded();
    let colMap = localCollections.get('admins');
    if (!colMap) {
      colMap = new Map<string, DbDocumentRow>();
      localCollections.set('admins', colMap);
    }
    const existing = colMap.get(validId);
    colMap.set(validId, {
      id: validId,
      collection: 'admins',
      data: existing ? { ...existing.data, ...docData, createdAt: existing.data.createdAt ?? docData.createdAt } : docData,
      createdAt: existing ? existing.createdAt : nowIso,
      updatedAt: nowIso,
    });
    return;
  }

  await ensurePostgresSchema();
  await getPool().query(
    `INSERT INTO app_documents (collection, id, data, created_at, updated_at)
     VALUES ('admins', $1, $2::jsonb, NOW(), NOW())
     ON CONFLICT (collection, id)
     DO UPDATE SET
       data = jsonb_set(
         jsonb_set(app_documents.data, '{role}', to_jsonb($3::text), true),
         '{displayName}', to_jsonb($4::text), true
       ),
       updated_at = NOW()`,
    [validId, JSON.stringify(docData), role, docData.displayName],
  );
}

export async function deleteAdminRoleDoc(uid: string): Promise<void> {
  const validId = assertValidDocId('admins', uid);
  if (await shouldUseLocalFallback()) {
    ensureLocalSeeded();
    localCollections.get('admins')?.delete(validId);
    return;
  }
  await ensurePostgresSchema();
  await getPool().query(`DELETE FROM app_documents WHERE collection = 'admins' AND id = $1`, [validId]);
}

export async function upsertInitialUserProfile(userId: string, fullName: string): Promise<void> {
  const validId = assertValidDocId('users', userId);
  const nowIso = new Date().toISOString();
  const profileData: Record<string, unknown> = {
    uid: validId,
    fullName: (fullName || 'Üye').trim().slice(0, 120) || 'Üye',
    phone: '',
    city: '',
    address: '',
    postalCode: '',
    createdAt: { __dbSentinel: 'timestamp', iso: nowIso },
    updatedAt: { __dbSentinel: 'timestamp', iso: nowIso },
  };

  if (await shouldUseLocalFallback()) {
    ensureLocalSeeded();
    let colMap = localCollections.get('users');
    if (!colMap) {
      colMap = new Map<string, DbDocumentRow>();
      localCollections.set('users', colMap);
    }
    if (!colMap.has(validId)) {
      colMap.set(validId, {
        id: validId,
        collection: 'users',
        data: profileData,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
    return;
  }

  await ensurePostgresSchema();
  await getPool().query(
    `INSERT INTO app_documents (collection, id, data, created_at, updated_at)
     VALUES ('users', $1, $2::jsonb, NOW(), NOW())
     ON CONFLICT (collection, id) DO NOTHING`,
    [validId, JSON.stringify(profileData)],
  );
}

