import crypto from 'node:crypto';
import type { Request } from 'express';
import {
  DbAccessError,
  ensurePostgresSchema,
  getPool,
  isPostgresConfigured,
  isStrictPostgresMode,
  shouldUseLocalFallback,
  upsertInitialUserProfile,
  type VerifiedAuthUser,
} from './postgres.ts';

export interface AuthUserRecord {
  uid: string;
  email: string;
  displayName: string;
  role: 'super_admin' | 'orders' | 'catalog' | 'editor' | 'support' | 'customer';
  emailVerified: boolean;
  createdAt: string;
}

interface InternalUserRow {
  id: string;
  email: string;
  passwordHash: string;
  displayName: string;
  role: AuthUserRecord['role'];
  emailVerified: boolean;
  createdAt: string;
}

interface InternalSessionRow {
  userId: string;
  expiresAtMs: number;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const SCRYPT_KEY_LEN = 64;
const VALID_ROLES = new Set<AuthUserRecord['role']>([
  'super_admin',
  'orders',
  'catalog',
  'editor',
  'support',
  'customer',
]);

// In-memory store strictly used in non-strict preview environments when PostgreSQL is unavailable.
const localUsersById = new Map<string, InternalUserRow>();
const localUserIdByEmail = new Map<string, string>();
const localSessions = new Map<string, InternalSessionRow>();

// Simple per-IP rate limiter for auth endpoints
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();
const AUTH_RATE_WINDOW_MS = 60_000;
const AUTH_RATE_MAX = 25;

export function assertAuthRateLimit(req: Request): void {
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  const key = forwarded || req.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  const bucket = rateLimitBuckets.get(key);
  if (!bucket || now >= bucket.resetAt) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + AUTH_RATE_WINDOW_MS });
    return;
  }
  if (bucket.count >= AUTH_RATE_MAX) {
    throw new DbAccessError(429, 'too-many-requests', 'Çok fazla deneme yapıldı. Lütfen biraz bekleyin.');
  }
  bucket.count += 1;
}

function normalizeEmail(email: unknown): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function isValidEmail(email: string): boolean {
  return email.length >= 5 && email.length <= 160 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizeRole(raw: unknown): AuthUserRecord['role'] {
  if (typeof raw === 'string' && VALID_ROLES.has(raw as AuthUserRecord['role'])) {
    return raw as AuthUserRecord['role'];
  }
  return 'customer';
}

function toPublicUser(row: InternalUserRow): AuthUserRecord {
  return {
    uid: row.id,
    email: row.email,
    displayName: row.displayName,
    role: row.role,
    emailVerified: row.emailVerified,
    createdAt: row.createdAt,
  };
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(password, salt, SCRYPT_KEY_LEN, (err, key) => {
      if (err) reject(err);
      else resolve(key as Buffer);
    });
  });
  return `scrypt$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (!storedHash.startsWith('scrypt$')) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, saltHex, hashHex] = parts;
  if (!saltHex || !hashHex) return false;
  try {
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    if (salt.length < 8 || expected.length !== SCRYPT_KEY_LEN) return false;
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(password, salt, SCRYPT_KEY_LEN, (err, key) => {
        if (err) reject(err);
        else resolve(key as Buffer);
      });
    });
    return crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function generateUserId(): string {
  return `usr_${crypto.randomBytes(12).toString('hex')}`;
}

async function usingPostgresAuth(): Promise<boolean> {
  if (!isPostgresConfigured()) return false;
  const useLocal = await shouldUseLocalFallback();
  if (useLocal) return false;
  if (isStrictPostgresMode()) return true;
  return true;
}

function getEnvAdminPassword(): string {
  const raw = (process.env.ADMIN_PASSWORD || '').trim();
  if (!raw) return '';
  const upper = raw.toUpperCase();
  if (
    upper.startsWith('MY_') ||
    upper.startsWith('YOUR_') ||
    upper === 'PASSWORD' ||
    upper === 'GUCLU-YONETICI-SIFRENIZ' ||
    upper === 'GUCLU_YONETICI_SIFRENIZ'
  ) {
    return '';
  }
  return raw;
}

function matchesEnvAdminPassword(inputPassword: string): boolean {
  const configured = getEnvAdminPassword();
  if (!configured) return false;
  const a = Buffer.from(inputPassword, 'utf-8');
  const b = Buffer.from(configured, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function findUserByEmail(email: string): Promise<InternalUserRow | null> {
  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    const res = await getPool().query(
      'SELECT id, email, password_hash, display_name, role, email_verified, created_at FROM app_users WHERE email = $1 LIMIT 1',
      [email],
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      email: r.email,
      passwordHash: r.password_hash,
      displayName: r.display_name || '',
      role: normalizeRole(r.role),
      emailVerified: Boolean(r.email_verified),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    };
  }
  const id = localUserIdByEmail.get(email);
  if (!id) return null;
  return localUsersById.get(id) || null;
}

async function findUserById(id: string): Promise<InternalUserRow | null> {
  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    const res = await getPool().query(
      'SELECT id, email, password_hash, display_name, role, email_verified, created_at FROM app_users WHERE id = $1 LIMIT 1',
      [id],
    );
    if (res.rowCount === 0) return null;
    const r = res.rows[0];
    return {
      id: r.id,
      email: r.email,
      passwordHash: r.password_hash,
      displayName: r.display_name || '',
      role: normalizeRole(r.role),
      emailVerified: Boolean(r.email_verified),
      createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
    };
  }
  return localUsersById.get(id) || null;
}

async function hasAnyAdminUser(): Promise<boolean> {
  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    const res = await getPool().query(
      `SELECT 1 FROM app_users WHERE role = 'super_admin' LIMIT 1`,
    );
    return (res.rowCount ?? 0) > 0;
  }
  for (const user of localUsersById.values()) {
    if (user.role === 'super_admin') return true;
  }
  return false;
}

async function insertUser(row: InternalUserRow): Promise<void> {
  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    await getPool().query(
      `INSERT INTO app_users (id, email, password_hash, display_name, role, email_verified, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), NOW())`,
      [row.id, row.email, row.passwordHash, row.displayName, row.role, row.emailVerified],
    );
    return;
  }
  localUsersById.set(row.id, row);
  localUserIdByEmail.set(row.email, row.id);
}

async function upsertEnvAdminUser(primaryAdminEmail: string, password: string): Promise<InternalUserRow> {
  const email = normalizeEmail(primaryAdminEmail);
  const existing = await findUserByEmail(email);
  const passwordHash = await hashPassword(password);
  const nowIso = new Date().toISOString();
  if (existing) {
    if (await usingPostgresAuth()) {
      await ensurePostgresSchema();
      await getPool().query(
        `UPDATE app_users SET role = 'super_admin', email_verified = TRUE, password_hash = $1, updated_at = NOW() WHERE id = $2`,
        [passwordHash, existing.id],
      );
    } else {
      existing.role = 'super_admin';
      existing.emailVerified = true;
      existing.passwordHash = passwordHash;
      localUsersById.set(existing.id, existing);
    }
    return { ...existing, role: 'super_admin', emailVerified: true, passwordHash };
  }
  const row: InternalUserRow = {
    id: generateUserId(),
    email,
    passwordHash,
    displayName: 'Yönetici',
    role: 'super_admin',
    emailVerified: true,
    createdAt: nowIso,
  };
  await insertUser(row);
  return row;
}

async function createSessionForUser(userId: string): Promise<string> {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAtMs = Date.now() + SESSION_TTL_MS;

  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    const pool = getPool();
    await pool.query('DELETE FROM app_sessions WHERE expires_at <= NOW()').catch(() => {});
    await pool.query(
      'INSERT INTO app_sessions (token_hash, user_id, expires_at, created_at) VALUES ($1, $2, $3, NOW())',
      [tokenHash, userId, new Date(expiresAtMs).toISOString()],
    );
  } else {
    localSessions.set(tokenHash, { userId, expiresAtMs });
  }
  return rawToken;
}

export const SESSION_COOKIE_NAME = 'rizeden_session';

function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  return token.length >= 20 && token.length <= 256 ? token : null;
}

function extractSessionCookieToken(req: Request): string | null {
  const rawCookie = req.headers.cookie;
  if (!rawCookie || typeof rawCookie !== 'string') return null;
  const parts = rawCookie.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = part.slice(0, eqIdx).trim();
    if (name !== SESSION_COOKIE_NAME) continue;
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!rawVal) return null;
    try {
      const decoded = decodeURIComponent(rawVal).trim();
      if (decoded.length >= 20 && decoded.length <= 256 && /^[A-Za-z0-9_-]+$/.test(decoded)) {
        return decoded;
      }
    } catch {
      return null;
    }
    return null;
  }
  return null;
}

function getExpectedRequestHost(req: Request): string {
  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedHost) return forwardedHost;
  return String(req.headers.host || '').trim().toLowerCase();
}

function isCookieCsrfVerified(req: Request): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  const expectedHost = getExpectedRequestHost(req);
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (origin) {
    try {
      const originHost = new URL(origin).host.toLowerCase();
      return Boolean(expectedHost && originHost === expectedHost);
    } catch {
      return false;
    }
  }
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  if (referer) {
    try {
      const refererHost = new URL(referer).host.toLowerCase();
      if (expectedHost && refererHost === expectedHost) {
        return true;
      }
    } catch {
      // Fall through to custom header check
    }
  }
  const requestedWith = String(req.headers['x-requested-with'] || '').trim();
  return requestedWith.length > 0;
}

function extractSessionToken(req: Request): { token: string; source: 'bearer' | 'cookie' } | null {
  const bearer = extractBearerToken(req);
  if (bearer) return { token: bearer, source: 'bearer' };
  const cookie = extractSessionCookieToken(req);
  if (cookie) return { token: cookie, source: 'cookie' };
  return null;
}

export async function getAuthStatus(primaryAdminEmail: string): Promise<{
  adminClaimed: boolean;
  envAdminConfigured: boolean;
  storageMode: 'postgres' | 'local';
  primaryAdminEmailHint: string;
}> {
  const usePg = await usingPostgresAuth();
  const envAdminConfigured = getEnvAdminPassword().length > 0;
  const adminClaimed = envAdminConfigured ? true : await hasAnyAdminUser();
  return {
    adminClaimed,
    envAdminConfigured,
    storageMode: usePg ? 'postgres' : 'local',
    primaryAdminEmailHint: normalizeEmail(primaryAdminEmail),
  };
}

export async function bootstrapAdmin(
  primaryAdminEmail: string,
  input: { fullName?: unknown; email?: unknown; password?: unknown },
): Promise<{ token: string; user: AuthUserRecord }> {
  if (getEnvAdminPassword().length > 0) {
    throw new DbAccessError(
      403,
      'admin-already-configured',
      'Yönetici şifresi sunucu ortam değişkeni (.env) ile zaten tanımlanmış.',
    );
  }
  if (await hasAnyAdminUser()) {
    throw new DbAccessError(
      409,
      'admin-already-claimed',
      'İlk yönetici hesabı daha önce oluşturulmuş. Lütfen giriş yapın.',
    );
  }

  const email = normalizeEmail(input.email || primaryAdminEmail);
  const password = typeof input.password === 'string' ? input.password : '';
  const displayName =
    typeof input.fullName === 'string' && input.fullName.trim().length >= 2
      ? input.fullName.trim().slice(0, 120)
      : 'Yönetici';

  if (!isValidEmail(email)) {
    throw new DbAccessError(400, 'invalid-email', 'Lütfen geçerli bir e-posta adresi girin.');
  }
  if (password.length < 8) {
    throw new DbAccessError(400, 'weak-password', 'Yönetici şifresi en az 8 karakter olmalıdır.');
  }

  const existing = await findUserByEmail(email);
  if (existing) {
    throw new DbAccessError(
      409,
      'email-already-in-use',
      'Bu e-posta adresi zaten kayıtlı.',
    );
  }

  const passwordHash = await hashPassword(password);
  const userRow: InternalUserRow = {
    id: generateUserId(),
    email,
    passwordHash,
    displayName,
    role: 'super_admin',
    emailVerified: true,
    createdAt: new Date().toISOString(),
  };
  await insertUser(userRow);
  const token = await createSessionForUser(userRow.id);
  return { token, user: toPublicUser(userRow) };
}

export async function registerCustomer(
  primaryAdminEmail: string,
  input: { fullName?: unknown; email?: unknown; password?: unknown },
): Promise<{ token: string; user: AuthUserRecord }> {
  const email = normalizeEmail(input.email);
  const password = typeof input.password === 'string' ? input.password : '';
  const displayName = typeof input.fullName === 'string' ? input.fullName.trim().slice(0, 120) : '';

  if (!isValidEmail(email)) {
    throw new DbAccessError(400, 'invalid-email', 'Lütfen geçerli bir e-posta adresi girin.');
  }
  if (password.length < 6) {
    throw new DbAccessError(400, 'weak-password', 'Şifreniz en az 6 karakter uzunluğunda olmalıdır.');
  }
  if (displayName.length < 2) {
    throw new DbAccessError(400, 'invalid-argument', 'Lütfen ad soyad bilgisini girin.');
  }
  if (email === normalizeEmail(primaryAdminEmail)) {
    throw new DbAccessError(
      403,
      'reserved-admin-email',
      'Bu e-posta adresi yönetici hesabı için ayrılmıştır. Giriş yapın veya ilk yönetici kurulumunu kullanın.',
    );
  }
  const existing = await findUserByEmail(email);
  if (existing) {
    throw new DbAccessError(
      409,
      'email-already-in-use',
      'Bu e-posta adresi ile kayıtlı bir hesap zaten var. Giriş yapmayı deneyin.',
    );
  }

  const passwordHash = await hashPassword(password);
  const userRow: InternalUserRow = {
    id: generateUserId(),
    email,
    passwordHash,
    displayName,
    role: 'customer',
    emailVerified: true,
    createdAt: new Date().toISOString(),
  };
  await insertUser(userRow);
  await upsertInitialUserProfile(userRow.id, userRow.displayName).catch((err) => {
    console.error('[Profile Sync Warning]:', err instanceof Error ? err.message : String(err));
  });
  const token = await createSessionForUser(userRow.id);
  return { token, user: toPublicUser(userRow) };
}

export async function loginUser(
  primaryAdminEmail: string,
  input: { email?: unknown; password?: unknown },
): Promise<{ token: string; user: AuthUserRecord }> {
  const email = normalizeEmail(input.email);
  const password = typeof input.password === 'string' ? input.password : '';

  if (!isValidEmail(email) || !password) {
    throw new DbAccessError(401, 'invalid-credential', 'E-posta veya şifre hatalı.');
  }

  // Env-configured ADMIN_PASSWORD always takes precedence for primary admin email
  if (email === normalizeEmail(primaryAdminEmail) && getEnvAdminPassword().length > 0) {
    if (!matchesEnvAdminPassword(password)) {
      throw new DbAccessError(401, 'invalid-credential', 'E-posta veya şifre hatalı.');
    }
    const adminRow = await upsertEnvAdminUser(primaryAdminEmail, password);
    const token = await createSessionForUser(adminRow.id);
    return { token, user: toPublicUser(adminRow) };
  }

  const user = await findUserByEmail(email);
  if (!user) {
    throw new DbAccessError(401, 'invalid-credential', 'E-posta veya şifre hatalı.');
  }
  const ok = await verifyPassword(password, user.passwordHash);
  if (!ok) {
    throw new DbAccessError(401, 'invalid-credential', 'E-posta veya şifre hatalı.');
  }

  const token = await createSessionForUser(user.id);
  return { token, user: toPublicUser(user) };
}

export async function logoutSession(req: Request): Promise<void> {
  const extracted = extractSessionToken(req);
  if (!extracted) return;
  if (extracted.source === 'cookie' && !isCookieCsrfVerified(req)) {
    return;
  }
  const tokenHash = hashSessionToken(extracted.token);
  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    await getPool().query('DELETE FROM app_sessions WHERE token_hash = $1', [tokenHash]);
    return;
  }
  localSessions.delete(tokenHash);
}

export async function updateSessionUserProfile(
  userId: string,
  input: { displayName?: unknown; currentPassword?: unknown; newPassword?: unknown },
): Promise<AuthUserRecord> {
  const existing = await findUserById(userId);
  if (!existing) {
    throw new DbAccessError(404, 'user-not-found', 'Kullanıcı bulunamadı.');
  }
  const nextDisplayName =
    typeof input.displayName === 'string' && input.displayName.trim().length >= 2
      ? input.displayName.trim().slice(0, 120)
      : existing.displayName;

  let nextPasswordHash = existing.passwordHash;
  if (typeof input.newPassword === 'string' && input.newPassword.length > 0) {
    if (input.newPassword.length < 6) {
      throw new DbAccessError(400, 'weak-password', 'Yeni şifre en az 6 karakter olmalıdır.');
    }
    const curr = typeof input.currentPassword === 'string' ? input.currentPassword : '';
    const ok = await verifyPassword(curr, existing.passwordHash);
    if (!ok) {
      throw new DbAccessError(401, 'invalid-credential', 'Mevcut şifre hatalı.');
    }
    nextPasswordHash = await hashPassword(input.newPassword);
  }

  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    await getPool().query(
      'UPDATE app_users SET display_name = $1, password_hash = $2, updated_at = NOW() WHERE id = $3',
      [nextDisplayName, nextPasswordHash, userId],
    );
  } else {
    existing.displayName = nextDisplayName;
    existing.passwordHash = nextPasswordHash;
    localUsersById.set(userId, existing);
  }

  return toPublicUser({
    ...existing,
    displayName: nextDisplayName,
    passwordHash: nextPasswordHash,
  });
}

export async function verifySessionUserBearerToken(req: Request): Promise<AuthUserRecord | null> {
  const extracted = extractSessionToken(req);
  if (!extracted) return null;
  if (extracted.source === 'cookie' && !isCookieCsrfVerified(req)) {
    return null;
  }
  const tokenHash = hashSessionToken(extracted.token);

  try {
    if (await usingPostgresAuth()) {
      await ensurePostgresSchema();
      const res = await getPool().query(
        `SELECT u.id, u.email, u.password_hash, u.display_name, u.role, u.email_verified, u.created_at
         FROM app_sessions s
         JOIN app_users u ON u.id = s.user_id
         WHERE s.token_hash = $1 AND s.expires_at > NOW()
         LIMIT 1`,
        [tokenHash],
      );
      if (res.rowCount === 0) return null;
      const r = res.rows[0];
      return toPublicUser({
        id: r.id,
        email: r.email,
        passwordHash: r.password_hash,
        displayName: r.display_name || '',
        role: normalizeRole(r.role),
        emailVerified: Boolean(r.email_verified),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      });
    }

    const session = localSessions.get(tokenHash);
    if (!session) return null;
    if (session.expiresAtMs <= Date.now()) {
      localSessions.delete(tokenHash);
      return null;
    }
    const user = localUsersById.get(session.userId);
    return user ? toPublicUser(user) : null;
  } catch {
    return null;
  }
}

export async function listRegisteredUsers(): Promise<AuthUserRecord[]> {
  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    const res = await getPool().query(
      `SELECT id, email, password_hash, display_name, role, email_verified, created_at
       FROM app_users
       ORDER BY created_at DESC
       LIMIT 1000`,
    );
    return res.rows.map((r) =>
      toPublicUser({
        id: r.id,
        email: r.email,
        passwordHash: r.password_hash,
        displayName: r.display_name || '',
        role: normalizeRole(r.role),
        emailVerified: Boolean(r.email_verified),
        createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
      }),
    );
  }
  return Array.from(localUsersById.values())
    .sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0))
    .slice(0, 1000)
    .map(toPublicUser);
}

export async function assignUserRole(
  target: { uid?: unknown; email?: unknown; displayName?: unknown; role?: unknown },
  primaryAdminEmail: string,
): Promise<AuthUserRecord> {
  const roleRaw = typeof target.role === 'string' ? target.role.trim() : '';
  const allowedStaffOrCustomer = new Set<AuthUserRecord['role']>([
    'super_admin',
    'orders',
    'catalog',
    'editor',
    'customer',
  ]);
  if (!allowedStaffOrCustomer.has(roleRaw as AuthUserRecord['role'])) {
    throw new DbAccessError(400, 'invalid-argument', 'Geçersiz yönetici rolü.');
  }
  const nextRole = roleRaw as AuthUserRecord['role'];
  const uidInput = typeof target.uid === 'string' ? target.uid.trim() : '';
  const emailInput = normalizeEmail(target.email);

  let found: InternalUserRow | null = null;
  if (uidInput) {
    found = await findUserById(uidInput);
  }
  if (!found && emailInput) {
    found = await findUserByEmail(emailInput);
  }
  if (!found) {
    throw new DbAccessError(
      404,
      'user-not-found',
      'Bu kullanıcı veritabanında kayıtlı değil. Önce kullanıcının üye olması gerekir.',
    );
  }
  if (found.email.toLowerCase() === normalizeEmail(primaryAdminEmail) && nextRole !== 'super_admin') {
    throw new DbAccessError(403, 'protected-admin', 'Ana sistem yöneticisinin rolü değiştirilemez.');
  }

  const nextDisplayName =
    typeof target.displayName === 'string' && target.displayName.trim().length >= 2
      ? target.displayName.trim().slice(0, 120)
      : found.displayName;

  if (await usingPostgresAuth()) {
    await ensurePostgresSchema();
    await getPool().query(
      'UPDATE app_users SET role = $1, display_name = $2, updated_at = NOW() WHERE id = $3',
      [nextRole, nextDisplayName, found.id],
    );
  } else {
    found.role = nextRole;
    found.displayName = nextDisplayName;
    localUsersById.set(found.id, found);
  }

  return toPublicUser({ ...found, role: nextRole, displayName: nextDisplayName });
}

export function toVerifiedAuthUser(user: AuthUserRecord | null): VerifiedAuthUser | null {
  if (!user) return null;
  return {
    uid: user.uid,
    email: user.email,
    emailVerified: user.emailVerified,
    role: user.role,
  };
}
