import dotenv from 'dotenv';
import { execFile } from 'child_process';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { promisify } from 'util';
import { GoogleGenAI } from '@google/genai';

const __serverDir = path.dirname(fileURLToPath(import.meta.url));
for (const candidateEnvPath of [
  path.resolve(__serverDir, '.env'),
  path.resolve(process.cwd(), '.env'),
]) {
  if (!fs.existsSync(candidateEnvPath)) continue;
  dotenv.config({ path: candidateEnvPath });
  try {
    const parsedEnv = dotenv.parse(fs.readFileSync(candidateEnvPath, 'utf-8'));
    const envGeminiKey = (parsedEnv.GEMINI_API_KEY || '')
      .trim()
      .replace(/^["']+|["']+$/g, '')
      .trim();
    if (
      envGeminiKey &&
      envGeminiKey !== 'MY_GEMINI_API_KEY' &&
      envGeminiKey !== 'YOUR_GEMINI_API_KEY'
    ) {
      process.env.GEMINI_API_KEY = envGeminiKey;
    }
  } catch {
    // Ignore unreadable .env
  }
}
import {
  ADMIN_EMAIL,
  CATEGORIES,
  FREE_SHIPPING_THRESHOLD,
  HERO_IMAGE_URL,
  SEED_PRODUCTS,
  STANDARD_SHIPPING_FEE,
} from './src/data/seedCatalog.ts';
import {
  getAutomationStatus,
  getCatalogFreshnessToken,
  getIndexNowKey,
  getLiveSeoCatalog,
  getUrlLastModDate,
  isRssFeedEnabled,
  rotateIndexNowKey,
  runAutomationCycle,
  startSeoAutomationScheduler,
  syncCatalogSnapshot,
  updateAutomationConfig,
} from './server/seoAutomation.ts';
import {
  canAdminReadUsers,
  checkPostgresHealth,
  countDocuments,
  DbAccessError,
  deleteAdminRoleDoc,
  ensurePostgresSchema,
  executeWriteOps,
  getDocumentByPath,
  getEffectiveStaffRole,
  isPgConnectionError,
  isPostgresConfigured,
  isStrictPostgresMode,
  queryDocuments,
  syncAdminRoleDoc,
  type DbQueryPayload,
  type DbWriteOp,
} from './server/postgres.ts';
import {
  assertAuthRateLimit,
  assignUserRole,
  bootstrapAdmin,
  getAuthStatus,
  listRegisteredUsers,
  loginUser,
  logoutSession,
  registerCustomer,
  SESSION_COOKIE_NAME,
  toVerifiedAuthUser,
  updateSessionUserProfile,
  verifySessionUserBearerToken,
} from './server/auth.ts';

const PRIMARY_ADMIN_EMAIL = (process.env.ADMIN_EMAIL || ADMIN_EMAIL).trim();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

const jsonParser1mb = express.json({ limit: '1mb' });
app.use((req, res, next) => {
  if (req.path === '/api/admin/upload-image') return next();
  return jsonParser1mb(req, res, next);
});

// ---- Real-Time Search & AI Crawler Telemetry ----
type BotGroup = 'google' | 'ai' | 'search';

interface TrackedBotDefinition {
  id: string;
  name: string;
  label: string;
  owner: string;
  group: BotGroup;
  description: string;
  pattern: RegExp;
  robotsToken: string;
}

interface StoredBotVisitEvent {
  id: string;
  botId: string;
  botName: string;
  botLabel: string;
  botOwner: string;
  group: BotGroup;
  path: string;
  method: string;
  statusCode: number;
  durationMs: number;
  userAgent: string;
  maskedIp: string;
  timestamp: string;
  ts: number;
}

interface BotSessionRecord {
  id: string;
  botId: string;
  botName: string;
  botLabel: string;
  botOwner: string;
  group: BotGroup;
  arrivedAt: string;
  leftAt: string;
  arrivedTs: number;
  leftTs: number;
  durationSeconds: number;
  requestCount: number;
  paths: string[];
  lastStatusCode: number;
  avgDurationMs: number;
  isOnline: boolean;
  maskedIp: string;
}

interface BotSummaryRecord {
  id: string;
  name: string;
  label: string;
  owner: string;
  group: BotGroup;
  description: string;
  robotsPolicy: 'allowed' | 'disallowed';
  isOnline: boolean;
  totalHits: number;
  totalSessions: number;
  firstSeenAt: string | null;
  lastArrivedAt: string | null;
  lastLeftAt: string | null;
  lastPath: string | null;
  lastStatusCode: number | null;
  lastSeenAgoSec: number | null;
}

const ROBOTS_ALLOWED_BOTS = [
  'Googlebot',
  'Google-Extended',
  'Bingbot',
  'OAI-SearchBot',
  'GPTBot',
  'ChatGPT-User',
  'ClaudeBot',
  'anthropic-ai',
  'PerplexityBot',
  'Applebot',
  'Applebot-Extended',
  'DuckAssistBot',
  '*',
] as const;

const TRACKED_BOTS: TrackedBotDefinition[] = [
  // Google Search Bots (specific patterns before generic Googlebot)
  {
    id: 'googlebot-image',
    name: 'Googlebot-Image',
    label: 'Google Görsel Botu',
    owner: 'Google',
    group: 'google',
    description: 'Ürün fotoğraflarını Google Görseller için tarar.',
    pattern: /Googlebot-Image/i,
    robotsToken: 'Googlebot',
  },
  {
    id: 'googlebot-mobile',
    name: 'Googlebot-Mobile',
    label: 'Google Mobil Botu',
    owner: 'Google',
    group: 'google',
    description: 'Mobil öncelikli indeksleme için sayfaları denetler.',
    pattern: /Googlebot-Mobile|AdsBot-Google-Mobile/i,
    robotsToken: 'Googlebot',
  },
  {
    id: 'google-inspection',
    name: 'Google-InspectionTool',
    label: 'Search Console Denetleyici',
    owner: 'Google',
    group: 'google',
    description: 'Search Console URL denetimi ve canlı test istekleri.',
    pattern: /Google-InspectionTool|Storebot-Google|AdsBot-Google/i,
    robotsToken: 'Googlebot',
  },
  {
    id: 'googlebot',
    name: 'Googlebot',
    label: 'Google Arama Botu',
    owner: 'Google',
    group: 'google',
    description: 'Google Web Arama indekslemesi yapan ana tarayıcı.',
    pattern: /Googlebot/i,
    robotsToken: 'Googlebot',
  },

  // AI & Generative Search Bots
  {
    id: 'google-extended',
    name: 'Google-Extended',
    label: 'Google Gemini / AI Botu',
    owner: 'Google AI',
    group: 'ai',
    description: 'Google Gemini ve yapay zeka yanıtları için içerik erişimi.',
    pattern: /Google-Extended/i,
    robotsToken: 'Google-Extended',
  },
  {
    id: 'oai-searchbot',
    name: 'OAI-SearchBot',
    label: 'ChatGPT Arama Botu',
    owner: 'OpenAI',
    group: 'ai',
    description: 'ChatGPT Arama sonuçlarında siteyi listelemek için tarar.',
    pattern: /OAI-SearchBot/i,
    robotsToken: 'OAI-SearchBot',
  },
  {
    id: 'chatgpt-user',
    name: 'ChatGPT-User',
    label: 'ChatGPT Canlı Ziyaret',
    owner: 'OpenAI',
    group: 'ai',
    description: 'Kullanıcı bir soru sorduğunda ChatGPT anlık sayfa okur.',
    pattern: /ChatGPT-User/i,
    robotsToken: 'ChatGPT-User',
  },
  {
    id: 'gptbot',
    name: 'GPTBot',
    label: 'OpenAI GPTBot',
    owner: 'OpenAI',
    group: 'ai',
    description: 'OpenAI bilgi dizini ve model tarayıcısı.',
    pattern: /GPTBot/i,
    robotsToken: 'GPTBot',
  },
  {
    id: 'claudebot',
    name: 'ClaudeBot',
    label: 'Anthropic ClaudeBot',
    owner: 'Anthropic',
    group: 'ai',
    description: 'Claude arama ve içerik keşif tarayıcısı.',
    pattern: /ClaudeBot|Claude-Web|Claude-SearchBot/i,
    robotsToken: 'ClaudeBot',
  },
  {
    id: 'anthropic-ai',
    name: 'anthropic-ai',
    label: 'Anthropic AI Tarayıcı',
    owner: 'Anthropic',
    group: 'ai',
    description: 'Anthropic genel yapay zeka veri tarayıcısı.',
    pattern: /anthropic-ai/i,
    robotsToken: 'anthropic-ai',
  },
  {
    id: 'perplexitybot',
    name: 'PerplexityBot',
    label: 'Perplexity AI Botu',
    owner: 'Perplexity',
    group: 'ai',
    description: 'Perplexity yapay zeka arama motoru ve kaynak doğrulayıcı.',
    pattern: /PerplexityBot|Perplexity-User/i,
    robotsToken: 'PerplexityBot',
  },
  {
    id: 'applebot-extended',
    name: 'Applebot-Extended',
    label: 'Apple Intelligence Botu',
    owner: 'Apple',
    group: 'ai',
    description: 'Apple yapay zeka özellikleri için içerik tarayıcısı.',
    pattern: /Applebot-Extended/i,
    robotsToken: 'Applebot-Extended',
  },
  {
    id: 'duckassistbot',
    name: 'DuckAssistBot',
    label: 'DuckDuckGo AI Botu',
    owner: 'DuckDuckGo',
    group: 'ai',
    description: 'DuckDuckGo yapay zeka özet yanıt botu.',
    pattern: /DuckAssistBot/i,
    robotsToken: 'DuckAssistBot',
  },
  {
    id: 'meta-externalagent',
    name: 'Meta-ExternalAgent',
    label: 'Meta AI Botu',
    owner: 'Meta',
    group: 'ai',
    description: 'Meta AI asistan ve sosyal önizleme tarayıcısı.',
    pattern: /Meta-ExternalAgent|FacebookBot/i,
    robotsToken: '*',
  },
  {
    id: 'amazonbot',
    name: 'Amazonbot',
    label: 'Amazon AI / Alexa Botu',
    owner: 'Amazon',
    group: 'ai',
    description: 'Alexa ve Amazon bilgi dizini tarayıcısı.',
    pattern: /Amazonbot/i,
    robotsToken: '*',
  },
  {
    id: 'ccbot',
    name: 'CCBot',
    label: 'Common Crawl Botu',
    owner: 'Common Crawl',
    group: 'ai',
    description: 'Açık web arşivi ve AI veri tarayıcısı.',
    pattern: /CCBot/i,
    robotsToken: '*',
  },

  // Other Search Engines (Applebot after Applebot-Extended)
  {
    id: 'bingbot',
    name: 'Bingbot',
    label: 'Microsoft Bing Botu',
    owner: 'Microsoft',
    group: 'search',
    description: 'Bing ve Copilot arama sonuçları için tarayıcı.',
    pattern: /bingbot|msnbot/i,
    robotsToken: 'Bingbot',
  },
  {
    id: 'yandexbot',
    name: 'YandexBot',
    label: 'Yandex Arama Botu',
    owner: 'Yandex',
    group: 'search',
    description: 'Türkiye pazarında yaygın Yandex arama motoru botu.',
    pattern: /YandexBot|YandexImages|YandexMobileBot/i,
    robotsToken: '*',
  },
  {
    id: 'applebot',
    name: 'Applebot',
    label: 'Apple Siri / Spotlight Botu',
    owner: 'Apple',
    group: 'search',
    description: 'Siri ve Spotlight önerileri için web tarayıcısı.',
    pattern: /Applebot/i,
    robotsToken: 'Applebot',
  },
  {
    id: 'duckduckbot',
    name: 'DuckDuckBot',
    label: 'DuckDuckGo Arama Botu',
    owner: 'DuckDuckGo',
    group: 'search',
    description: 'DuckDuckGo arama dizini tarayıcısı.',
    pattern: /DuckDuckBot/i,
    robotsToken: '*',
  },
];

const BOT_TELEMETRY_FILE = path.resolve(process.cwd(), 'data', 'crawler-telemetry.json');
const MAX_BOT_EVENTS = 300;
const BOT_ONLINE_WINDOW_MS = 5 * 60 * 1000; // 5 minutes = currently online
const BOT_SESSION_GAP_MS = 10 * 60 * 1000; // 10 minutes gap splits arrival/departure sessions

let botEvents: StoredBotVisitEvent[] = [];
let telemetryStartedAt = new Date().toISOString();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function sanitizeTelemetryText(input: string, maxLen: number): string {
  return input
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function maskClientIp(req: Request): string {
  const forwarded = String(req.headers['x-forwarded-for'] || '')
    .split(',')[0]
    .trim();
  const raw = forwarded || req.socket?.remoteAddress || '';
  const cleaned = raw.replace(/^::ffff:/i, '').trim();
  if (!cleaned) return 'gizli';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned)) {
    const parts = cleaned.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.*`;
  }
  if (cleaned.includes(':')) {
    const parts = cleaned.split(':').filter(Boolean);
    return `${parts.slice(0, 3).join(':')}::*`;
  }
  return 'gizli';
}

function loadBotTelemetry(): void {
  try {
    if (!fs.existsSync(BOT_TELEMETRY_FILE)) return;
    const raw = fs.readFileSync(BOT_TELEMETRY_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as {
      startedAt?: string;
      events?: StoredBotVisitEvent[];
    };
    if (typeof parsed.startedAt === 'string' && parsed.startedAt.length > 0) {
      telemetryStartedAt = parsed.startedAt;
    }
    if (Array.isArray(parsed.events)) {
      botEvents = parsed.events
        .filter((e) => e && typeof e.botId === 'string' && typeof e.ts === 'number')
        .slice(-MAX_BOT_EVENTS);
    }
  } catch {
    // Start with empty in-memory telemetry if file is unavailable or corrupted
  }
}

function scheduleBotTelemetryPersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      const dir = path.dirname(BOT_TELEMETRY_FILE);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(
        BOT_TELEMETRY_FILE,
        JSON.stringify({ startedAt: telemetryStartedAt, events: botEvents }, null, 2),
        'utf-8',
      );
    } catch {
      // Non-fatal: keep operating in memory
    }
  }, 1500);
}

function clearBotTelemetry(): void {
  botEvents = [];
  telemetryStartedAt = new Date().toISOString();
  if (persistTimer) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  try {
    const dir = path.dirname(BOT_TELEMETRY_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(
      BOT_TELEMETRY_FILE,
      JSON.stringify({ startedAt: telemetryStartedAt, events: [] }, null, 2),
      'utf-8',
    );
  } catch {
    // Ignore disk write failure
  }
}

loadBotTelemetry();

function shouldTrackRequestPath(reqPath: string): boolean {
  if (reqPath.startsWith('/api/')) return false;
  if (
    reqPath.startsWith('/@vite/') ||
    reqPath.startsWith('/@fs/') ||
    reqPath.startsWith('/@id/') ||
    reqPath.startsWith('/node_modules/') ||
    reqPath.startsWith('/src/')
  ) {
    return false;
  }
  if (/\.(js|mjs|cjs|ts|tsx|css|map|woff|woff2|ttf|eot|ico)$/i.test(reqPath)) {
    return false;
  }
  return true;
}

function matchTrackedBot(userAgent: string): TrackedBotDefinition | null {
  if (!userAgent) return null;
  for (const bot of TRACKED_BOTS) {
    if (bot.pattern.test(userAgent)) {
      return bot;
    }
  }
  return null;
}

app.use((req, res, next) => {
  const ua = typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : '';
  if (!ua || !shouldTrackRequestPath(req.path || '/')) {
    return next();
  }
  const matchedBot = matchTrackedBot(ua);
  if (!matchedBot) {
    return next();
  }

  const startedAtMs = Date.now();
  const maskedIp = maskClientIp(req);
  const reqPath = sanitizeTelemetryText(req.originalUrl || req.path || '/', 200) || '/';
  const reqMethod = sanitizeTelemetryText(req.method || 'GET', 10).toUpperCase();
  const cleanUa = sanitizeTelemetryText(ua, 220);

  res.on('finish', () => {
    const finishedMs = Date.now();
    const event: StoredBotVisitEvent = {
      id: `${finishedMs}-${crypto.randomBytes(3).toString('hex')}`,
      botId: matchedBot.id,
      botName: matchedBot.name,
      botLabel: matchedBot.label,
      botOwner: matchedBot.owner,
      group: matchedBot.group,
      path: reqPath,
      method: reqMethod,
      statusCode: res.statusCode,
      durationMs: Math.max(0, finishedMs - startedAtMs),
      userAgent: cleanUa,
      maskedIp,
      timestamp: new Date(finishedMs).toISOString(),
      ts: finishedMs,
    };
    botEvents.push(event);
    if (botEvents.length > MAX_BOT_EVENTS) {
      botEvents = botEvents.slice(-MAX_BOT_EVENTS);
    }
    scheduleBotTelemetryPersist();
  });

  return next();
});

function buildBotSessionsAndSummaries(nowMs: number): {
  bots: BotSummaryRecord[];
  sessions: BotSessionRecord[];
  recentEvents: StoredBotVisitEvent[];
} {
  const eventsByBot = new Map<string, StoredBotVisitEvent[]>();
  for (const ev of botEvents) {
    const arr = eventsByBot.get(ev.botId) || [];
    arr.push(ev);
    eventsByBot.set(ev.botId, arr);
  }

  const allSessions: BotSessionRecord[] = [];
  const allowedSet = new Set<string>(ROBOTS_ALLOWED_BOTS);

  const bots: BotSummaryRecord[] = TRACKED_BOTS.map((def) => {
    const hits = (eventsByBot.get(def.id) || []).slice().sort((a, b) => a.ts - b.ts);
    const botSessions: BotSessionRecord[] = [];

    for (const hit of hits) {
      const current = botSessions[botSessions.length - 1];
      if (!current || hit.ts - current.leftTs > BOT_SESSION_GAP_MS) {
        botSessions.push({
          id: `${def.id}-${hit.ts}`,
          botId: def.id,
          botName: def.name,
          botLabel: def.label,
          botOwner: def.owner,
          group: def.group,
          arrivedAt: hit.timestamp,
          leftAt: hit.timestamp,
          arrivedTs: hit.ts,
          leftTs: hit.ts,
          durationSeconds: 0,
          requestCount: 1,
          paths: [hit.path],
          lastStatusCode: hit.statusCode,
          avgDurationMs: hit.durationMs,
          isOnline: nowMs - hit.ts <= BOT_ONLINE_WINDOW_MS,
          maskedIp: hit.maskedIp,
        });
      } else {
        const prevCount = current.requestCount;
        current.leftAt = hit.timestamp;
        current.leftTs = hit.ts;
        current.durationSeconds = Math.max(0, Math.round((current.leftTs - current.arrivedTs) / 1000));
        current.requestCount += 1;
        current.lastStatusCode = hit.statusCode;
        current.avgDurationMs = Math.round(
          (current.avgDurationMs * prevCount + hit.durationMs) / current.requestCount,
        );
        current.isOnline = nowMs - current.leftTs <= BOT_ONLINE_WINDOW_MS;
        if (!current.paths.includes(hit.path) && current.paths.length < 6) {
          current.paths.push(hit.path);
        }
      }
    }

    allSessions.push(...botSessions);

    const lastHit = hits[hits.length - 1] || null;
    const firstHit = hits[0] || null;
    const lastSession = botSessions[botSessions.length - 1] || null;
    const isOnline = lastHit ? nowMs - lastHit.ts <= BOT_ONLINE_WINDOW_MS : false;

    return {
      id: def.id,
      name: def.name,
      label: def.label,
      owner: def.owner,
      group: def.group,
      description: def.description,
      robotsPolicy: allowedSet.has(def.robotsToken) || allowedSet.has('*') ? 'allowed' : 'disallowed',
      isOnline,
      totalHits: hits.length,
      totalSessions: botSessions.length,
      firstSeenAt: firstHit ? firstHit.timestamp : null,
      lastArrivedAt: lastSession ? lastSession.arrivedAt : null,
      lastLeftAt: lastSession ? lastSession.leftAt : null,
      lastPath: lastHit ? lastHit.path : null,
      lastStatusCode: lastHit ? lastHit.statusCode : null,
      lastSeenAgoSec: lastHit ? Math.max(0, Math.round((nowMs - lastHit.ts) / 1000)) : null,
    };
  });

  allSessions.sort((a, b) => b.leftTs - a.leftTs);
  const recentEvents = botEvents.slice().sort((a, b) => b.ts - a.ts).slice(0, 120);

  return {
    bots,
    sessions: allSessions.slice(0, 100),
    recentEvents,
  };
}

const MODEL_NAME = 'gemini-helium';

const PRODUCT_UPLOADS_DIR = path.resolve(process.cwd(), 'uploads', 'products');
const MAX_UPLOAD_BYTES = 1_500_000; // 1.5 MB decoded image cap (client targets <= 220 KB)
// ---- Self-Hosted Authentication (PostgreSQL / Local Store) ----
async function verifyAdminBearerToken(
  req: Request,
  allowedRoles: string[] = ['super_admin'],
): Promise<{ uid: string; email: string; role: string } | null> {
  const user = await verifySessionUserBearerToken(req);
  if (!user || !user.emailVerified) return null;
  const authUser = toVerifiedAuthUser(user);
  const role = await getEffectiveStaffRole(authUser, PRIMARY_ADMIN_EMAIL);
  if (!role || !allowedRoles.includes(role)) return null;
  return { uid: user.uid, email: user.email, role };
}

function sendDbError(res: Response, err: unknown): void {
  if (err instanceof DbAccessError) {
    res.status(err.status).json({ error: err.message, code: err.code });
    return;
  }
  if (isPgConnectionError(err)) {
    res.status(503).json({
      error: 'PostgreSQL veritabanına şu anda bağlanılamıyor. Sunucu ve DATABASE_URL ayarlarını kontrol edin.',
      code: 'postgres-unavailable',
    });
    return;
  }
  console.error('[Server DB/Auth Error]:', err instanceof Error ? err.message : String(err));
  res.status(500).json({ error: 'İşlem sırasında bir sunucu hatası oluştu.', code: 'internal' });
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const maxAgeSec = 7 * 24 * 60 * 60;
  const base = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${maxAgeSec}`;
  if (isHttpsRequest(req)) {
    res.setHeader('Set-Cookie', `${base}; Secure; SameSite=None; Partitioned`);
  } else {
    res.setHeader('Set-Cookie', `${base}; SameSite=Lax`);
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  const base = `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0`;
  if (isHttpsRequest(req)) {
    res.setHeader('Set-Cookie', `${base}; Secure; SameSite=None; Partitioned`);
  } else {
    res.setHeader('Set-Cookie', `${base}; SameSite=Lax`);
  }
}

app.get('/api/auth/status', async (_req: Request, res: Response) => {
  try {
    const status = await getAuthStatus(PRIMARY_ADMIN_EMAIL);
    res.json(status);
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/auth/bootstrap-admin', async (req: Request, res: Response) => {
  try {
    assertAuthRateLimit(req);
    const result = await bootstrapAdmin(PRIMARY_ADMIN_EMAIL, req.body || {});
    setSessionCookie(req, res, result.token);
    res.status(201).json(result);
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/auth/register', async (req: Request, res: Response) => {
  try {
    assertAuthRateLimit(req);
    const result = await registerCustomer(PRIMARY_ADMIN_EMAIL, req.body || {});
    setSessionCookie(req, res, result.token);
    res.status(201).json(result);
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  try {
    assertAuthRateLimit(req);
    const result = await loginUser(PRIMARY_ADMIN_EMAIL, req.body || {});
    setSessionCookie(req, res, result.token);
    res.json(result);
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/auth/logout', async (req: Request, res: Response) => {
  try {
    await logoutSession(req);
    clearSessionCookie(req, res);
    res.json({ ok: true });
  } catch (err) {
    sendDbError(res, err);
  }
});

app.get('/api/auth/me', async (req: Request, res: Response) => {
  try {
    const user = await verifySessionUserBearerToken(req);
    if (!user) {
      if (typeof req.headers.cookie === 'string' && req.headers.cookie.includes(`${SESSION_COOKIE_NAME}=`)) {
        clearSessionCookie(req, res);
      }
      res.status(401).json({ error: 'Oturum geçersiz veya süresi dolmuş.', code: 'unauthenticated' });
      return;
    }
    res.json({ user });
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/auth/profile', async (req: Request, res: Response) => {
  try {
    const user = await verifySessionUserBearerToken(req);
    if (!user) {
      res.status(401).json({ error: 'Oturum açmanız gerekiyor.', code: 'unauthenticated' });
      return;
    }
    const updated = await updateSessionUserProfile(user.uid, req.body || {});
    res.json({ user: updated });
  } catch (err) {
    sendDbError(res, err);
  }
});

app.get('/api/admin/users', async (req: Request, res: Response) => {
  try {
    const authUser = toVerifiedAuthUser(await verifySessionUserBearerToken(req));
    if (!authUser) {
      res.status(401).json({ error: 'Oturum açmanız gerekiyor.', code: 'unauthenticated' });
      return;
    }
    const allowed = await canAdminReadUsers(authUser, PRIMARY_ADMIN_EMAIL);
    if (!allowed) {
      res.status(403).json({ error: 'Müşteri listesine erişim yetkiniz yok.', code: 'permission-denied' });
      return;
    }
    const users = await listRegisteredUsers();
    res.json({ users });
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/admin/roles', async (req: Request, res: Response) => {
  try {
    const admin = await verifyAdminBearerToken(req, ['super_admin']);
    if (!admin) {
      res.status(403).json({ error: 'Yönetici rollerini yalnızca tam yönetici düzenleyebilir.', code: 'permission-denied' });
      return;
    }
    const roleRaw = String(req.body?.role || '').trim();
    if (!['super_admin', 'orders', 'catalog', 'editor'].includes(roleRaw)) {
      res.status(400).json({ error: 'Geçersiz yönetici rolü.', code: 'invalid-argument' });
      return;
    }
    const updatedUser = await assignUserRole(
      {
        uid: req.body?.uid,
        email: req.body?.email,
        displayName: req.body?.displayName,
        role: roleRaw,
      },
      PRIMARY_ADMIN_EMAIL,
    );
    await syncAdminRoleDoc(
      updatedUser.uid,
      updatedUser.email,
      updatedUser.displayName,
      roleRaw as 'super_admin' | 'orders' | 'catalog' | 'editor',
    );
    res.json({ user: updatedUser });
  } catch (err) {
    sendDbError(res, err);
  }
});

app.delete('/api/admin/roles/:uid', async (req: Request, res: Response) => {
  try {
    const admin = await verifyAdminBearerToken(req, ['super_admin']);
    if (!admin) {
      res.status(403).json({ error: 'Yönetici yetkisini yalnızca tam yönetici kaldırabilir.', code: 'permission-denied' });
      return;
    }
    const targetUid = String(req.params.uid || '').trim();
    if (!targetUid) {
      res.status(400).json({ error: 'Geçersiz kullanıcı kimliği.', code: 'invalid-argument' });
      return;
    }
    if (targetUid === admin.uid) {
      res.status(400).json({ error: 'Kendi yönetici yetkinizi kaldıramazsınız.', code: 'invalid-argument' });
      return;
    }
    const demoted = await assignUserRole({ uid: targetUid, role: 'customer' }, PRIMARY_ADMIN_EMAIL);
    await deleteAdminRoleDoc(targetUid);
    res.json({ ok: true, user: demoted });
  } catch (err) {
    sendDbError(res, err);
  }
});

// ---- Self-Hosted PostgreSQL Database API Routes ----
app.get('/api/db/health', async (_req: Request, res: Response) => {
  const health = await checkPostgresHealth();
  res.json(health);
});

app.post('/api/db/get', async (req: Request, res: Response) => {
  try {
    const authUser = toVerifiedAuthUser(await verifySessionUserBearerToken(req));
    const collectionPath = String(req.body?.collectionPath || '');
    const docId = String(req.body?.docId || '');
    const row = await getDocumentByPath(authUser, PRIMARY_ADMIN_EMAIL, collectionPath, docId);
    res.json({ exists: Boolean(row), doc: row });
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/db/query', async (req: Request, res: Response) => {
  try {
    const authUser = toVerifiedAuthUser(await verifySessionUserBearerToken(req));
    const payload = (req.body || {}) as DbQueryPayload;
    const docs = await queryDocuments(authUser, PRIMARY_ADMIN_EMAIL, payload);
    res.json({ docs });
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/db/count', async (req: Request, res: Response) => {
  try {
    const authUser = toVerifiedAuthUser(await verifySessionUserBearerToken(req));
    const payload = (req.body || {}) as DbQueryPayload;
    const count = await countDocuments(authUser, PRIMARY_ADMIN_EMAIL, payload);
    res.json({ count });
  } catch (err) {
    sendDbError(res, err);
  }
});

app.post('/api/db/write', async (req: Request, res: Response) => {
  try {
    const authUser = toVerifiedAuthUser(await verifySessionUserBearerToken(req));
    const ops = Array.isArray(req.body?.ops) ? (req.body.ops as DbWriteOp[]) : [];
    await executeWriteOps(authUser, PRIMARY_ADMIN_EMAIL, ops);
    res.json({ ok: true });
  } catch (err) {
    sendDbError(res, err);
  }
});

function detectImageFormatFromMagicBytes(buf: Buffer): { ext: 'webp' | 'jpg' | 'png'; mime: string } | null {
  if (buf.length < 12) return null;
  // WebP: RIFF....WEBP
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { ext: 'png', mime: 'image/png' };
  }
  return null;
}

const SAFE_PRODUCT_IMAGE_FILENAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*\.(webp|jpg|png)$/;
const GENERIC_CAMERA_FILENAME_RE =
  /^(img|dsc|dscn|pxl|mvimg|photo|image|picture|screenshot|ekran[-_ ]?goruntusu|whatsapp[-_ ]?image|received|unnamed)[-_ 0-9]*$/i;

function toSeoImageSlug(input: string, maxLength = 68): string {
  const trMap: Record<string, string> = {
    Ç: 'c',
    ç: 'c',
    Ğ: 'g',
    ğ: 'g',
    İ: 'i',
    I: 'i',
    ı: 'i',
    Ö: 'o',
    ö: 'o',
    Ş: 's',
    ş: 's',
    Ü: 'u',
    ü: 'u',
  };
  const replaced = input.replace(/[ÇçĞğİIıÖöŞşÜü]/g, (ch) => trMap[ch] || ch);
  return replaced
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

function buildSeoImageBaseSlug(options: {
  productTitle?: unknown;
  category?: unknown;
  originalFilename?: unknown;
}): string {
  const titleText = typeof options.productTitle === 'string' ? options.productTitle.trim() : '';
  const titleSlug = toSeoImageSlug(titleText, 64);
  if (titleSlug.length >= 2) {
    return titleSlug;
  }

  const rawFile = typeof options.originalFilename === 'string' ? options.originalFilename.trim() : '';
  const baseName = rawFile.replace(/\.[^/.]+$/, '').trim();
  if (baseName && !GENERIC_CAMERA_FILENAME_RE.test(baseName) && !/^[0-9_-]+$/.test(baseName)) {
    const fileSlug = toSeoImageSlug(baseName, 64);
    if (fileSlug.length >= 2) {
      return fileSlug;
    }
  }

  const categoryText = typeof options.category === 'string' ? options.category.trim() : '';
  const categorySlug = toSeoImageSlug(categoryText, 48);
  if (categorySlug.length >= 2) {
    return `${categorySlug}-urun`;
  }

  return 'kackar-urun';
}

function saveUniqueSeoImageFile(
  baseSlug: string,
  ext: 'webp' | 'jpg' | 'png',
  buffer: Buffer,
  preferredIndex?: number,
): string {
  fs.mkdirSync(PRODUCT_UPLOADS_DIR, { recursive: true });
  const safeBase = toSeoImageSlug(baseSlug, 64) || 'kackar-urun';
  const startIndex =
    typeof preferredIndex === 'number' && Number.isInteger(preferredIndex) && preferredIndex >= 2
      ? Math.min(preferredIndex, 20)
      : 1;

  const candidates: string[] = [];
  if (startIndex === 1) {
    candidates.push(`${safeBase}.${ext}`);
    for (let i = 2; i <= 99; i += 1) {
      candidates.push(`${safeBase}-${i}.${ext}`);
    }
  } else {
    for (let i = startIndex; i <= 99; i += 1) {
      candidates.push(`${safeBase}-${i}.${ext}`);
    }
  }

  for (const candidate of candidates) {
    if (candidate.length > 100 || !SAFE_PRODUCT_IMAGE_FILENAME_RE.test(candidate)) {
      continue;
    }
    const destination = path.resolve(PRODUCT_UPLOADS_DIR, candidate);
    if (!destination.startsWith(PRODUCT_UPLOADS_DIR + path.sep)) {
      throw new Error('Geçersiz dosya yolu.');
    }
    try {
      fs.writeFileSync(destination, buffer, { flag: 'wx', mode: 0o644 });
      return candidate;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === 'EEXIST') continue;
      throw err;
    }
  }

  const fallbackName = `${safeBase}-${crypto.randomBytes(3).toString('hex')}.${ext}`;
  const fallbackDest = path.resolve(PRODUCT_UPLOADS_DIR, fallbackName);
  if (
    fallbackName.length > 100 ||
    !SAFE_PRODUCT_IMAGE_FILENAME_RE.test(fallbackName) ||
    !fallbackDest.startsWith(PRODUCT_UPLOADS_DIR + path.sep)
  ) {
    throw new Error('Geçersiz dosya yolu.');
  }
  fs.writeFileSync(fallbackDest, buffer, { flag: 'wx', mode: 0o644 });
  return fallbackName;
}

const execFileAsync = promisify(execFile);
const UPLOAD_RESIZE_PRESETS: Record<'thumb' | 'card' | 'detail', { dim: number; quality: number }> = {
  thumb: { dim: 144, quality: 75 },
  card: { dim: 480, quality: 76 },
  detail: { dim: 720, quality: 80 },
};
const pendingUploadResizeJobs = new Map<string, Promise<boolean>>();

async function getOrCreateResizedUpload(
  originalPath: string,
  filename: string,
  sizeKey: 'thumb' | 'card' | 'detail',
): Promise<string | null> {
  const preset = UPLOAD_RESIZE_PRESETS[sizeKey];
  const stem = filename.replace(/\.[^/.]+$/, '');
  const cacheDir = path.resolve(PRODUCT_UPLOADS_DIR, '.cache', sizeKey);
  const cachedPath = path.resolve(cacheDir, `${stem}.webp`);
  if (!cachedPath.startsWith(cacheDir + path.sep)) {
    return null;
  }

  try {
    if (fs.existsSync(cachedPath)) {
      const [origStat, cachedStat] = [fs.statSync(originalPath), fs.statSync(cachedPath)];
      if (cachedStat.size > 0 && cachedStat.mtimeMs >= origStat.mtimeMs) {
        return cachedPath;
      }
    }
  } catch {
    // Proceed to regenerate
  }

  const jobKey = `${sizeKey}:${filename}`;
  let job = pendingUploadResizeJobs.get(jobKey);
  if (!job) {
    job = (async () => {
      const tmpPath = `${cachedPath}.${crypto.randomBytes(4).toString('hex')}.tmp.webp`;
      try {
        fs.mkdirSync(cacheDir, { recursive: true });
        await execFileAsync('convert', [
          originalPath,
          '-auto-orient',
          '-resize',
          `${preset.dim}x${preset.dim}^`,
          '-gravity',
          'center',
          '-extent',
          `${preset.dim}x${preset.dim}`,
          '-strip',
          '-quality',
          String(preset.quality),
          tmpPath,
        ]);
        fs.renameSync(tmpPath, cachedPath);
        return true;
      } catch {
        try {
          if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
        } catch {
          // Ignore temp cleanup error
        }
        return false;
      } finally {
        pendingUploadResizeJobs.delete(jobKey);
      }
    })();
    pendingUploadResizeJobs.set(jobKey, job);
  }

  const ok = await job;
  return ok && fs.existsSync(cachedPath) ? cachedPath : null;
}

// Serve uploaded product images safely (strict allowlisted SEO filename, path confinement & optional resized WebP)
app.get('/uploads/products/:filename', async (req: Request, res: Response) => {
  const filename = String(req.params.filename || '');
  if (filename.length > 100 || !SAFE_PRODUCT_IMAGE_FILENAME_RE.test(filename)) {
    return res.status(404).end();
  }
  const resolved = path.resolve(PRODUCT_UPLOADS_DIR, filename);
  if (!resolved.startsWith(PRODUCT_UPLOADS_DIR + path.sep)) {
    return res.status(403).end();
  }
  if (!fs.existsSync(resolved)) {
    return res.status(404).end();
  }

  const rawSize = typeof req.query.size === 'string' ? req.query.size : '';
  if (rawSize === 'thumb' || rawSize === 'card' || rawSize === 'detail') {
    const resizedPath = await getOrCreateResizedUpload(resolved, filename, rawSize);
    if (resizedPath) {
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.sendFile(resizedPath);
    }
  }

  const ext = path.extname(filename).toLowerCase();
  const contentType =
    ext === '.webp' ? 'image/webp' : ext === '.png' ? 'image/png' : 'image/jpeg';
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  return res.sendFile(resolved);
});

// Admin-only optimized product image upload endpoint
app.post(
  '/api/admin/upload-image',
  express.json({ limit: '2.5mb' }),
  async (req: Request, res: Response) => {
    try {
      const admin = await verifyAdminBearerToken(req, ['super_admin', 'catalog', 'editor']);
      if (!admin) {
        return res
          .status(401)
          .json({ error: 'Görsel yüklemek için doğrulanmış yönetici oturumu gerekir.' });
      }

      const rawData = typeof req.body?.imageData === 'string' ? req.body.imageData.trim() : '';
      if (!rawData) {
        return res.status(400).json({ error: 'Yüklenecek görsel verisi bulunamadı.' });
      }

      const dataUrlMatch = rawData.match(/^data:image\/(webp|jpeg|jpg|png);base64,([A-Za-z0-9+/=]+)$/);
      const base64Body = dataUrlMatch ? dataUrlMatch[2] : rawData;
      if (!/^[A-Za-z0-9+/=]+$/.test(base64Body)) {
        return res.status(400).json({ error: 'Geçersiz görsel veri biçimi.' });
      }

      const buffer = Buffer.from(base64Body, 'base64');
      if (buffer.length === 0 || buffer.length > MAX_UPLOAD_BYTES) {
        return res.status(413).json({
          error: 'Görsel boyutu sıkıştırma sonrası 1,5 MB sınırını aşmamalıdır.',
        });
      }

      const detected = detectImageFormatFromMagicBytes(buffer);
      if (!detected) {
        return res.status(400).json({
          error: 'Desteklenmeyen dosya türü. Yalnızca WebP, JPEG veya PNG görselleri kabul edilir.',
        });
      }

      const baseSlug = buildSeoImageBaseSlug({
        productTitle: req.body?.productTitle,
        category: req.body?.category,
        originalFilename: req.body?.originalFilename,
      });
      const rawSlot = Number(req.body?.slotNumber);
      const preferredIndex = Number.isInteger(rawSlot) && rawSlot >= 1 ? rawSlot : undefined;

      const filename = saveUniqueSeoImageFile(baseSlug, detected.ext, buffer, preferredIndex);
      return res.json({
        url: `/uploads/products/${filename}`,
        filename,
        bytes: buffer.length,
        format: detected.ext,
      });
    } catch (error) {
      console.error('[Upload Image Error]:', error);
      return res.status(500).json({ error: 'Görsel kaydedilirken bir sunucu hatası oluştu.' });
    }
  },
);

// Admin-only uploaded product image deletion endpoint (with strict path confinement)
app.post('/api/admin/delete-image', async (req: Request, res: Response) => {
  try {
    const admin = await verifyAdminBearerToken(req, ['super_admin', 'catalog', 'editor']);
    if (!admin) {
      return res
        .status(401)
        .json({ error: 'Görsel silmek için doğrulanmış yönetici oturumu gerekir.' });
    }

    const rawUrls = Array.isArray(req.body?.urls) ? req.body.urls : [];
    const urls = rawUrls
      .filter((u: unknown): u is string => typeof u === 'string')
      .map((u: string) => u.trim())
      .slice(0, 24);

    const deleted: string[] = [];
    for (const rawUrl of urls) {
      const cleanUrl = rawUrl.split('?')[0] || '';
      if (!cleanUrl.startsWith('/uploads/products/')) continue;
      const filename = cleanUrl.slice('/uploads/products/'.length);
      if (!filename || filename.length > 100 || !SAFE_PRODUCT_IMAGE_FILENAME_RE.test(filename)) {
        continue;
      }

      const resolved = path.resolve(PRODUCT_UPLOADS_DIR, filename);
      if (!resolved.startsWith(PRODUCT_UPLOADS_DIR + path.sep)) continue;

      if (fs.existsSync(resolved)) {
        try {
          fs.unlinkSync(resolved);
          deleted.push(cleanUrl);
        } catch {
          // Ignore individual unlink failures
        }
      }

      const stem = filename.replace(/\.[^/.]+$/, '');
      for (const sizeKey of ['thumb', 'card', 'detail'] as const) {
        const cacheDir = path.resolve(PRODUCT_UPLOADS_DIR, '.cache', sizeKey);
        const cachedPath = path.resolve(cacheDir, `${stem}.webp`);
        if (cachedPath.startsWith(cacheDir + path.sep) && fs.existsSync(cachedPath)) {
          try {
            fs.unlinkSync(cachedPath);
          } catch {
            // Ignore cache cleanup failures
          }
        }
      }
    }

    return res.json({ deletedCount: deleted.length, deleted });
  } catch (error) {
    console.error('[Delete Image Error]:', error);
    return res.status(500).json({ error: 'Görseller silinirken bir sunucu hatası oluştu.' });
  }
});

function getAiClient(): GoogleGenAI {
  const candidates = [
    process.env.GEMINI_API_KEY,
    process.env.GOOGLE_API_KEY,
    process.env.API_KEY,
  ];
  let apiKey = '';
  for (const candidate of candidates) {
    const cleaned = (candidate || '').trim().replace(/^["']+|["']+$/g, '').trim();
    if (
      cleaned &&
      cleaned !== 'MY_GEMINI_API_KEY' &&
      cleaned !== 'YOUR_GEMINI_API_KEY'
    ) {
      apiKey = cleaned;
      break;
    }
  }
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
        'x-goog-api-key': apiKey,
      },
    },
  });
}

interface ExtractedAiErrorInfo {
  statusCode: number | null;
  upstreamStatus: string;
  reason: string;
  detail: string;
  combinedText: string;
}

function extractAiErrorInfo(error: unknown): ExtractedAiErrorInfo {
  const errObj =
    error && typeof error === 'object' ? (error as Record<string, unknown>) : {};
  const rawMessage = error instanceof Error ? error.message : String(error ?? '');
  const statusCodeCandidate = errObj.statusCode ?? errObj.status;
  let statusCode =
    typeof statusCodeCandidate === 'number' && Number.isFinite(statusCodeCandidate)
      ? statusCodeCandidate
      : null;

  let bodyText = '';
  if (typeof errObj.body === 'string') {
    bodyText = errObj.body;
  } else if (errObj.body && typeof errObj.body === 'object') {
    try {
      bodyText = JSON.stringify(errObj.body);
    } catch {
      bodyText = '';
    }
  }

  let upstreamStatus = '';
  let reason = '';
  let detail = '';

  if (bodyText) {
    try {
      const parsedRaw = JSON.parse(bodyText) as unknown;
      const firstEntry = Array.isArray(parsedRaw) ? parsedRaw[0] : parsedRaw;
      const innerObj =
        firstEntry && typeof firstEntry === 'object' && 'error' in firstEntry
          ? (firstEntry as { error?: unknown }).error
          : firstEntry;
      const inner =
        innerObj && typeof innerObj === 'object'
          ? (innerObj as {
              code?: unknown;
              message?: unknown;
              status?: unknown;
              details?: Array<{ reason?: unknown; message?: unknown }>;
            })
          : null;
      if (inner) {
        if (statusCode === null && typeof inner.code === 'number') {
          statusCode = inner.code;
        }
        if (typeof inner.status === 'string') {
          upstreamStatus = inner.status;
        }
        if (typeof inner.message === 'string') {
          detail = inner.message;
        }
        if (Array.isArray(inner.details)) {
          for (const d of inner.details) {
            if (typeof d?.reason === 'string' && !reason) {
              reason = d.reason;
            }
            if (typeof d?.message === 'string' && !detail) {
              detail = d.message;
            }
          }
        }
      }
    } catch {
      // Ignore non-JSON body
    }
  }

  const causeText =
    errObj.cause instanceof Error
      ? errObj.cause.message
      : typeof errObj.cause === 'string'
        ? errObj.cause
        : '';

  const combinedText = [
    rawMessage,
    bodyText,
    upstreamStatus,
    reason,
    detail,
    causeText,
  ]
    .filter(Boolean)
    .join(' | ');

  return {
    statusCode,
    upstreamStatus,
    reason,
    detail: detail || rawMessage,
    combinedText,
  };
}

const FALLBACK_MODEL_NAME = 'gemini-3.5-flash-lite';

function isQuotaExhaustedError(error: unknown): boolean {
  const info = extractAiErrorInfo(error);
  const text = info.combinedText.toUpperCase();
  return (
    info.statusCode === 429 ||
    text.includes('RESOURCE_EXHAUSTED') ||
    text.includes('TOO_MANY_REQUESTS') ||
    text.includes('RATE LIMIT EXCEEDED')
  );
}

function isRetryableAiError(error: unknown): boolean {
  const info = extractAiErrorInfo(error);
  const text = info.combinedText.toUpperCase();
  if (
    text.includes('API_KEY_INVALID') ||
    text.includes('API KEY NOT VALID') ||
    text.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED') ||
    text.includes('PERMISSION_DENIED') ||
    text.includes('UNAUTHENTICATED') ||
    text.includes('GEMINI_API_KEY IS NOT CONFIGURED')
  ) {
    return false;
  }
  // Do not stall 60-100s retrying daily/free-tier quota exhaustion
  if (
    isQuotaExhaustedError(error) &&
    (text.includes('PER DAY') || text.includes('FREE TIER') || text.includes('QUOTA'))
  ) {
    return false;
  }
  if (
    info.statusCode === 429 ||
    info.statusCode === 500 ||
    info.statusCode === 502 ||
    info.statusCode === 503 ||
    info.statusCode === 504
  ) {
    return true;
  }
  return (
    text.includes('UNAVAILABLE') ||
    text.includes('DEADLINE_EXCEEDED') ||
    text.includes('INTERNAL') ||
    text.includes('ETIMEDOUT') ||
    text.includes('ECONNRESET') ||
    text.includes('EAI_AGAIN') ||
    text.includes('FETCH FAILED') ||
    text.includes('AI_INTERACTION_FAILED')
  );
}

interface NonStreamingInteractionParams {
  model: string;
  input: string | Array<Record<string, unknown>>;
  store?: boolean;
  stream?: false;
  system_instruction?: string;
  generation_config?: Record<string, unknown>;
  response_format?: Record<string, unknown>;
}

type NonStreamingInteractionResult = Extract<
  Awaited<ReturnType<GoogleGenAI['interactions']['create']>>,
  { status?: unknown }
>;

const PRIMARY_MODEL_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;
let primaryModelQuotaCooldownUntil = 0;

function buildFallbackInteractionParams(
  params: NonStreamingInteractionParams,
): NonStreamingInteractionParams {
  const fallbackConfig = params.generation_config
    ? { ...params.generation_config, thinking_level: 'minimal' }
    : undefined;
  return {
    ...params,
    model: FALLBACK_MODEL_NAME,
    ...(fallbackConfig ? { generation_config: fallbackConfig } : {}),
  };
}

async function runSingleAttemptInteraction(
  ai: GoogleGenAI,
  params: NonStreamingInteractionParams,
  maxAttempts: number,
): Promise<NonStreamingInteractionResult> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const interaction = (await ai.interactions.create(
        params as unknown as Parameters<GoogleGenAI['interactions']['create']>[0],
      )) as NonStreamingInteractionResult;
      if (interaction.status === 'failed') {
        throw new Error('AI_INTERACTION_FAILED');
      }
      return interaction;
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts && isRetryableAiError(error)) {
        const delayMs = 600 * Math.pow(2, attempt - 1);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      break;
    }
  }
  throw lastError;
}

async function createInteractionWithRetry(
  ai: GoogleGenAI,
  params: NonStreamingInteractionParams,
  maxAttempts = 2,
): Promise<NonStreamingInteractionResult> {
  if (params.model === MODEL_NAME && Date.now() < primaryModelQuotaCooldownUntil) {
    return runSingleAttemptInteraction(
      ai,
      buildFallbackInteractionParams(params),
      maxAttempts,
    );
  }

  let lastError: unknown = null;
  try {
    return await runSingleAttemptInteraction(ai, params, maxAttempts);
  } catch (error) {
    lastError = error;
  }

  // If primary model hit Free Tier quota or temporary overload, fall back to gemini-3.5-flash-lite
  const lastInfo = extractAiErrorInfo(lastError);
  const lastUpper = lastInfo.combinedText.toUpperCase();
  const isQuotaError = isQuotaExhaustedError(lastError);
  if (params.model === MODEL_NAME && isQuotaError) {
    primaryModelQuotaCooldownUntil = Date.now() + PRIMARY_MODEL_QUOTA_COOLDOWN_MS;
  }

  const canTryFallback =
    params.model === MODEL_NAME &&
    (isQuotaError ||
      lastInfo.statusCode === 503 ||
      lastUpper.includes('UNAVAILABLE'));

  if (canTryFallback) {
    return runSingleAttemptInteraction(
      ai,
      buildFallbackInteractionParams(params),
      maxAttempts,
    );
  }

  throw lastError;
}

function extractInteractionText(interaction: NonStreamingInteractionResult): string {
  const direct = typeof interaction.output_text === 'string' ? interaction.output_text.trim() : '';
  if (direct) return direct;

  if (Array.isArray(interaction.steps)) {
    const chunks: string[] = [];
    for (const step of interaction.steps) {
      const s = step as unknown as {
        type?: string;
        outputs?: Array<{ type?: string; text?: string }>;
        content?: Array<{ type?: string; text?: string }>;
        text?: string;
      };
      if (s?.type === 'model_output') {
        if (typeof s.text === 'string' && s.text.trim()) {
          chunks.push(s.text.trim());
        }
        const items = Array.isArray(s.outputs) ? s.outputs : Array.isArray(s.content) ? s.content : [];
        for (const item of items) {
          if (item?.type === 'text' && typeof item.text === 'string') {
            chunks.push(item.text);
          }
        }
      }
    }
    return chunks.join('').trim();
  }

  return '';
}

function parseInteractionJson<T extends Record<string, unknown>>(
  interaction: NonStreamingInteractionResult,
): T {
  let raw = extractInteractionText(interaction);
  if (!raw) {
    throw new Error('AI_EMPTY_RESPONSE');
  }

  // Strip optional markdown code fences if the model wrapped the JSON output
  const fenceMatch = raw.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch && fenceMatch[1]) {
    raw = fenceMatch[1].trim();
  }

  try {
    return JSON.parse(raw) as T;
  } catch {
    const firstBrace = raw.indexOf('{');
    const lastBrace = raw.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      try {
        return JSON.parse(raw.slice(firstBrace, lastBrace + 1)) as T;
      } catch {
        // Fall through to invalid JSON error
      }
    }
    throw new Error('AI_INVALID_JSON_RESPONSE');
  }
}

function handleApiError(res: Response, error: unknown, fallbackMessage: string) {
  if (error instanceof DbAccessError || isPgConnectionError(error)) {
    sendDbError(res, error);
    return;
  }

  const info = extractAiErrorInfo(error);
  console.error('[AI Route Error]:', {
    statusCode: info.statusCode,
    upstreamStatus: info.upstreamStatus || undefined,
    reason: info.reason || undefined,
    detail: info.detail,
  });

  const combined = info.combinedText;
  const upper = combined.toUpperCase();

  if (combined.includes('GEMINI_API_KEY is not configured')) {
    return res.status(503).json({
      error:
        'Yapay zeka servisi henüz yapılandırılmadı. Kendi sunucunuzda proje kökündeki .env dosyasına (veya AI Studio Settings > Secrets paneline) geçerli GEMINI_API_KEY değerini ekleyip sunucuyu yeniden başlatın.',
    });
  }
  if (
    info.statusCode === 429 ||
    upper.includes('RESOURCE_EXHAUSTED') ||
    upper.includes('TOO_MANY_REQUESTS') ||
    combined.includes('429')
  ) {
    return res.status(429).json({
      error:
        'Yapay zeka günlük veya dakikalık istek kotası doldu. Lütfen kısa süre sonra tekrar deneyin veya faturalandırması etkin bir GEMINI_API_KEY kullanın.',
    });
  }
  const errorTag = info.reason || info.upstreamStatus || (info.statusCode ? `HTTP_${info.statusCode}` : '');
  const tagSuffix = errorTag ? ` (${errorTag})` : '';

  if (upper.includes('ACCESS_TOKEN_TYPE_UNSUPPORTED')) {
    return res.status(403).json({
      error: `API anahtarı veya kimlik türü reddedildi${tagSuffix}. Sunucudaki .env dosyasında GEMINI_API_KEY değerinin doğru olduğunu, ortamda çakışan eski GOOGLE_API_KEY bulunmadığını ve Google Cloud Console > Credentials ayarlarında anahtar kısıtlamasının "Gemini API" yerine "Generative Language API" olarak seçili olduğunu kontrol edin.`,
    });
  }
  if (
    upper.includes('API_KEY_INVALID') ||
    upper.includes('API KEY NOT VALID')
  ) {
    return res.status(403).json({
      error: `API anahtarı doğrulanamadı${tagSuffix}. Sunucudaki .env dosyasında (GEMINI_API_KEY) veya Settings > Secrets panelinde geçerli bir Gemini API anahtarı tanımlı olduğunu kontrol edip sunucuyu yeniden başlatın.`,
    });
  }
  if (
    info.statusCode === 401 ||
    info.statusCode === 403 ||
    upper.includes('PERMISSION_DENIED') ||
    upper.includes('UNAUTHENTICATED')
  ) {
    return res.status(403).json({
      error: `API anahtarı veya yetkisi doğrulanamadı${tagSuffix}. Sunucudaki .env dosyasında GEMINI_API_KEY değerini kontrol edip sunucuyu yeniden başlatın.`,
    });
  }
  if (info.statusCode === 404 || upper.includes('NOT_FOUND')) {
    return res.status(502).json({
      error: 'Yapay zeka modeli şu anda kullanılamıyor. Lütfen biraz sonra tekrar deneyin.',
    });
  }
  if (
    combined.includes('AI_EMPTY_RESPONSE') ||
    combined.includes('AI_INVALID_JSON_RESPONSE')
  ) {
    return res.status(502).json({
      error: 'Yapay zeka yanıtı beklenen biçimde oluşturulamadı. Lütfen tekrar deneyin.',
    });
  }
  if (
    info.statusCode === 500 ||
    info.statusCode === 502 ||
    info.statusCode === 503 ||
    info.statusCode === 504 ||
    upper.includes('UNAVAILABLE') ||
    upper.includes('DEADLINE_EXCEEDED') ||
    upper.includes('ETIMEDOUT') ||
    upper.includes('ECONNRESET') ||
    upper.includes('FETCH FAILED') ||
    combined.includes('AI_INTERACTION_FAILED')
  ) {
    return res.status(503).json({
      error: 'Yapay zeka servisi şu anda yoğun veya geçici olarak yanıt vermiyor. Lütfen birkaç saniye sonra tekrar deneyin.',
    });
  }
  return res.status(500).json({ error: fallbackMessage });
}

interface CatalogVariantOptionInput {
  label: string;
  price: number;
  stock: number;
}

interface CatalogItemInput {
  id: string;
  title: string;
  category: string;
  price: number;
  stock: number;
  description: string;
  material: string;
  dimensions: string;
  variants?: string[];
  variantOptions?: CatalogVariantOptionInput[];
}

function sanitizeCatalog(raw: unknown): CatalogItemInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 80).map((item) => {
    const obj = item as Record<string, unknown>;
    const variantOptions = Array.isArray(obj.variantOptions)
      ? obj.variantOptions
          .slice(0, 8)
          .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === 'object'))
          .map((v) => ({
            label: String(v.label ?? '').slice(0, 60),
            price: Number(v.price) || 0,
            stock: Number(v.stock) || 0,
          }))
          .filter((v) => v.label && v.price > 0)
      : [];
    return {
      id: String(obj.id ?? '').slice(0, 128),
      title: String(obj.title ?? '').slice(0, 120),
      category: String(obj.category ?? '').slice(0, 40),
      price: Number(obj.price) || 0,
      stock: Number(obj.stock) || 0,
      description: String(obj.description ?? '').slice(0, 500),
      material: String(obj.material ?? '').slice(0, 160),
      dimensions: String(obj.dimensions ?? '').slice(0, 100),
      variants: Array.isArray(obj.variants) ? obj.variants.slice(0, 8).map((v) => String(v).slice(0, 60)) : [],
      variantOptions,
    };
  });
}

// 1. AI Shopping Advisor Chat
app.post('/api/ai/chat', async (req: Request, res: Response) => {
  try {
    const message = String(req.body?.message ?? '').trim().slice(0, 800);
    if (!message) {
      return res.status(400).json({ error: 'Lütfen bir soru veya ihtiyaç yazın.' });
    }

    const catalog = sanitizeCatalog(req.body?.catalog);
    const history: { role: string; text: string }[] = Array.isArray(req.body?.history)
      ? req.body.history.slice(-6).map((h: Record<string, unknown>) => ({
          role: h.role === 'assistant' ? 'Danışman' : 'Müşteri',
          text: String(h.text ?? '').slice(0, 600),
        }))
      : [];

    const ai = getAiClient();

    const catalogText =
      catalog.length > 0
        ? catalog
            .map((p) => {
              const variantsSummary =
                p.variantOptions && p.variantOptions.length > 0
                  ? ` | Seçenekler: ${p.variantOptions.map((v) => `${v.label}: ${v.price} TL`).join(', ')}`
                  : '';
              return `- ID: ${p.id} | Ad: ${p.title} | Kategori: ${p.category} | Başlangıç Fiyatı: ${p.price} TL${variantsSummary} | Stok: ${p.stock} | Malzeme: ${p.material} | Boyut: ${p.dimensions} | Açıklama: ${p.description}`;
            })
            .join('\n')
        : 'Katalogda şu an ürün bulunmuyor.';

    const historyText =
      history.length > 0
        ? history.map((h) => `${h.role}: ${h.text}`).join('\n')
        : 'Yeni görüşme başlıyor.';

    const interaction = await createInteractionWithRetry(ai, {
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'Sen Rizeden.net adlı Rize yöresel ürünler, taze meyve, Rizespor taraftar aksesuarları ve hediyelik eşya mağazasının samimi, bilgili alışveriş danışmanısın. ' +
        'Her zaman sıcak, sade ve güven veren Türkçe kullan. ' +
        'Önerilerini YALNIZCA aşağıda verilen gerçek katalog ürünlerine dayandır; katalogda olmayan ürün uydurma. ' +
        'Rizespor kategorisinde formalar lisanslı olduğu için satılmamaktadır; müşteri forma sorarsa nazikçe lisanslı forma satmadığımızı belirtip atkı, bere, kupa, anahtarlık gibi taraftar aksesuarlarımızı öner. ' +
        'Müşterinin kahvaltı sofrası, mıhlama/kuymak, taze Rize meyveleri, çay keyfi, Rizespor hediyesi veya bütçe ihtiyacına göre en uygun 1 ila 3 ürünü ID’leri ile seç ve neden uyduğunu kısaca açıkla. ' +
        'Yanıtını en fazla 140 kelime tut.',
      input: `Mevcut Katalog:\n${catalogText}\n\nGeçmiş Konuşma:\n${historyText}\n\nMüşterinin Yeni Mesajı: ${message}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            reply: {
              type: 'string',
              description: 'Müşteriye doğrudan verilecek sade ve açıklayıcı Türkçe yanıt.',
            },
            recommendedProductIds: {
              type: 'array',
              items: { type: 'string' },
              description: 'Katalogdan önerilen ürünlerin tam ID listesi (en fazla 3).',
            },
            followUpSuggestions: {
              type: 'array',
              items: { type: 'string' },
              description: 'Kullanıcının tıklayabileceği 2-3 kısa takip sorusu.',
            },
          },
          required: ['reply', 'recommendedProductIds', 'followUpSuggestions'],
        },
      },
    });

    const parsed = parseInteractionJson<{
      reply?: unknown;
      recommendedProductIds?: unknown;
      followUpSuggestions?: unknown;
    }>(interaction);
    const validIds = new Set(catalog.map((p) => p.id));
    const filteredIds = Array.isArray(parsed.recommendedProductIds)
      ? parsed.recommendedProductIds.filter((id: string) => validIds.has(id)).slice(0, 3)
      : [];

    return res.json({
      reply: String(parsed.reply ?? ''),
      recommendedProductIds: filteredIds,
      followUpSuggestions: Array.isArray(parsed.followUpSuggestions)
        ? parsed.followUpSuggestions.slice(0, 3).map((s: unknown) => String(s))
        : [],
    });
  } catch (error) {
    return handleApiError(res, error, 'Alışveriş danışmanından yanıt alınırken bir hata oluştu.');
  }
});

// 2. Smart Natural-Language Search
app.post('/api/ai/search', async (req: Request, res: Response) => {
  try {
    const queryText = String(req.body?.query ?? '').trim().slice(0, 300);
    if (!queryText) {
      return res.status(400).json({ error: 'Arama ifadesi boş olamaz.' });
    }

    const catalog = sanitizeCatalog(req.body?.catalog);
    if (catalog.length === 0) {
      return res.json({ matchedProductIds: [], explanation: 'Katalogda eşleştirilecek ürün bulunmuyor.', inferredCategory: 'Tümü' });
    }

    const ai = getAiClient();
    const catalogText = catalog
      .map((p) => {
        const variantsSummary =
          p.variantOptions && p.variantOptions.length > 0
            ? ` | ${p.variantOptions.map((v) => `${v.label}: ${v.price} TL`).join(', ')}`
            : ` | ${p.price} TL`;
        return `ID: ${p.id} | ${p.title} | ${p.category}${variantsSummary} | ${p.material} | ${p.description}`;
      })
      .join('\n');

    const interaction = await createInteractionWithRetry(ai, {
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'minimal' },
      system_instruction:
        'Bir e-ticaret akıllı arama motorusun. Kullanıcının Türkçe doğal dil sorgusunu analiz et ve yalnızca sağlanan katalogdan en alakalı ürünlerin ID’lerini önem sırasına göre döndür. ' +
        'Eğer bütçe sınırı belirtilmişse fiyata dikkat et. Açıklama en fazla 1 kısa Türkçe cümle olsun.',
      input: `Kullanıcı araması: "${queryText}"\n\nKatalog:\n${catalogText}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            matchedProductIds: {
              type: 'array',
              items: { type: 'string' },
            },
            explanation: { type: 'string' },
            inferredCategory: {
              type: 'string',
              enum: [
                'Tümü',
                'Bal & Kahvaltılık',
                'Peynir & Tereyağı',
                'Rize Çayı',
                'Taze Meyve',
                'Rizespor',
                'Yöresel Tatlı & Fırın',
                'Yöresel Kiler & Turşu',
                'Hediyelik Eşya',
              ],
            },
          },
          required: ['matchedProductIds', 'explanation', 'inferredCategory'],
        },
      },
    });

    const parsed = parseInteractionJson<{
      matchedProductIds?: unknown;
      explanation?: unknown;
      inferredCategory?: unknown;
    }>(interaction);
    const validIds = new Set(catalog.map((p) => p.id));
    return res.json({
      matchedProductIds: Array.isArray(parsed.matchedProductIds)
        ? parsed.matchedProductIds.filter((id: string) => validIds.has(id))
        : [],
      explanation: String(parsed.explanation ?? ''),
      inferredCategory: String(parsed.inferredCategory ?? 'Tümü'),
    });
  } catch (error) {
    return handleApiError(res, error, 'Akıllı arama sırasında bir hata oluştu.');
  }
});

// 3. Admin AI Product Listing Generator
app.post('/api/ai/generate-listing', async (req: Request, res: Response) => {
  try {
    const admin = await verifyAdminBearerToken(req, ['super_admin', 'catalog']);
    if (!admin) {
      return res
        .status(401)
        .json({ error: 'Bu işlem için doğrulanmış yönetici oturumu gerekir.' });
    }
    const idea = String(req.body?.idea ?? '').trim().slice(0, 400);
    const targetCategory = String(req.body?.targetCategory ?? '').trim().slice(0, 60);
    const rawCats = Array.isArray(req.body?.availableCategories)
      ? req.body.availableCategories
          .map((c: unknown) => String(c ?? '').trim().slice(0, 60))
          .filter((c: string) => c.length >= 2)
          .slice(0, 40)
      : [];
    const categoryOptions =
      rawCats.length > 0
        ? rawCats
        : [
            'Bal & Kahvaltılık',
            'Peynir & Tereyağı',
            'Rize Çayı',
            'Taze Meyve',
            'Rizespor',
            'Yöresel Tatlı & Fırın',
            'Yöresel Kiler & Turşu',
            'Hediyelik Eşya',
          ];
    if (!idea) {
      return res.status(400).json({ error: 'Lütfen kısa bir ürün fikri girin.' });
    }

    const ai = getAiClient();
    const interaction = await createInteractionWithRetry(ai, {
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'Sen Rizeden.net Rize yöresel ürünler mağazasının ürün sorumlususun. Verilen kısa fikirden doğal, samimi ve güven veren Türkçe bir e-ticaret ürün kartı oluştur. ' +
        'Rizespor kategorisinde lisanslı forma satılmamaktadır; yalnızca atkı, bere, kupa, bayrak, anahtarlık gibi taraftar aksesuarları üret. ' +
        'SKU yalnızca harf, rakam ve tire içersin (ör. KCKR-BAL-07). Fiyat gerçekçi TRY cinsinden tam sayı olsun. ' +
        'variantOptions dizisinde en az 2 gramaj/boyut seçeneği için gerçekçi, büyük boyda küçük toplu indirim içeren TRY fiyat ve stok üret; ilk seçenek price alanı ile eşleşsin ve variants dizisi variantOptions etiketleriyle birebir aynı olsun. ' +
        'badge alanı isteğe bağlı ve kısa (ör. "Yeni Hasat", "El Yapımı" veya boş string "").',
      input: `Ürün fikri: ${idea}${targetCategory ? `\nTercih edilen kategori: ${targetCategory}` : ''}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            category: {
              type: 'string',
              enum: categoryOptions,
            },
            sku: { type: 'string' },
            price: { type: 'integer' },
            description: { type: 'string' },
            material: { type: 'string' },
            dimensions: { type: 'string' },
            badge: { type: 'string' },
            variants: { type: 'array', items: { type: 'string' } },
            variantOptions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  price: { type: 'integer' },
                  stock: { type: 'integer' },
                },
                required: ['label', 'price', 'stock'],
              },
            },
          },
          required: [
            'title',
            'category',
            'sku',
            'price',
            'description',
            'material',
            'dimensions',
            'badge',
            'variants',
            'variantOptions',
          ],
        },
      },
    });

    const parsed = parseInteractionJson<Record<string, unknown>>(interaction);
    return res.json(parsed);
  } catch (error) {
    return handleApiError(res, error, 'Ürün içeriği oluşturulurken bir hata oluştu.');
  }
});

// 4. Product Detail Room & Styling Advice
app.post('/api/ai/room-advice', async (req: Request, res: Response) => {
  try {
    const product = req.body?.product as Record<string, unknown> | undefined;
    const roomContext = String(req.body?.roomContext ?? '').trim().slice(0, 300);
    if (!product?.title) {
      return res.status(400).json({ error: 'Ürün bilgisi eksik.' });
    }

    const ai = getAiClient();
    const interaction = await createInteractionWithRetry(ai, {
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'Rize mutfağı ve Karadeniz el sanatları konusunda bilgili bir rehbersin. Müşterinin ilgilendiği ürün için tüketim/kullanım veya sunum önerisi, saklama/bakım ipucu ve yanında iyi gidecek yöresel eşleşmeleri sade Türkçe ile sun.',
      input: `Ürün: ${String(product.title).slice(0, 120)} (${String(product.category ?? '').slice(0, 40)})\nİçerik / Malzeme: ${String(product.material ?? '').slice(0, 160)}\nGramaj / Ölçüler: ${String(product.dimensions ?? '').slice(0, 120)}\nKullanıcının notu: ${roomContext || 'Kahvaltı sofrası veya hediye sepeti'}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            placementAdvice: { type: 'string' },
            lightingOrCareTip: { type: 'string' },
            pairingSuggestions: { type: 'array', items: { type: 'string' } },
          },
          required: ['placementAdvice', 'lightingOrCareTip', 'pairingSuggestions'],
        },
      },
    });

    const parsed = parseInteractionJson<Record<string, unknown>>(interaction);
    return res.json(parsed);
  } catch (error) {
    return handleApiError(res, error, 'Mekan önerisi alınırken bir hata oluştu.');
  }
});

// 5. Admin Merchandising Insights
app.post('/api/ai/insights', async (req: Request, res: Response) => {
  try {
    const admin = await verifyAdminBearerToken(req, ['super_admin', 'editor']);
    if (!admin) {
      return res
        .status(401)
        .json({ error: 'Bu işlem için doğrulanmış yönetici oturumu gerekir.' });
    }
    const catalog = sanitizeCatalog(req.body?.catalog);
    const ordersCount = Number(req.body?.ordersCount) || 0;
    const totalRevenue = Number(req.body?.totalRevenue) || 0;

    const ai = getAiClient();
    const summaryText = catalog
      .map((p) => `${p.title} (${p.category}): ${p.price} TL, Stok: ${p.stock}`)
      .join('\n');

    const interaction = await createInteractionWithRetry(ai, {
      model: MODEL_NAME,
      store: false,
      generation_config: { thinking_level: 'low' },
      system_instruction:
        'Sen bir e-ticaret operasyon ve mağaza danışmanısın. Verilen gerçek stok ve sipariş özetine göre 3 somut, uygulanabilir Türkçe öneri üret. Sayı uydurma, sadece verilen veriye dayan.',
      input: `Toplam Sipariş Sayısı: ${ordersCount}\nToplam Ciro: ${totalRevenue} TL\nÜrünler:\n${summaryText || 'Henüz ürün yok.'}`,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            insights: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  title: { type: 'string' },
                  detail: { type: 'string' },
                  priority: { type: 'string', enum: ['Yüksek', 'Orta', 'Düşük'] },
                },
                required: ['title', 'detail', 'priority'],
              },
            },
          },
          required: ['headline', 'insights'],
        },
      },
    });

    const parsed = parseInteractionJson<{
      headline?: unknown;
      insights?: unknown;
    }>(interaction);
    const validPriorities = new Set(['Yüksek', 'Orta', 'Düşük']);
    const normalizedInsights = Array.isArray(parsed.insights)
      ? parsed.insights
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => {
            const rawPriority = String(item.priority ?? 'Orta');
            return {
              title: String(item.title ?? '').trim(),
              detail: String(item.detail ?? '').trim(),
              priority: validPriorities.has(rawPriority) ? rawPriority : 'Orta',
            };
          })
          .filter((item) => item.title && item.detail)
      : [];

    if (normalizedInsights.length === 0) {
      throw new Error('AI_INVALID_JSON_RESPONSE');
    }

    return res.json({
      headline:
        String(parsed.headline ?? '').trim() ||
        'Mağaza stok ve sipariş verilerinize göre öncelikli aksiyon özeti.',
      insights: normalizedInsights,
    });
  } catch (error) {
    return handleApiError(res, error, 'Mağaza analizi oluşturulurken bir hata oluştu.');
  }
});

// ---- SEO & AI Crawler Endpoints (/robots.txt, /sitemap.xml, /llms.txt, /llms-full.txt) ----
const PRIVATE_ROUTES = ['/sepet', '/siparisler', '/hesabim', '/yonetim'];

function getBaseUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, '');
  }
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim();
  const proto = forwardedProto || req.protocol || 'https';
  const forwardedHost = String(req.headers['x-forwarded-host'] || '')
    .split(',')[0]
    .trim();
  const host = forwardedHost || req.get('host');
  if (host) {
    return `${proto}://${host}`.replace(/\/+$/, '');
  }
  return 'https://rizeden.net';
}

function toAbsoluteUrl(baseUrl: string, maybeRelative: string): string {
  if (!maybeRelative) return `${baseUrl}${HERO_IMAGE_URL}`;
  if (/^https?:\/\//i.test(maybeRelative)) return maybeRelative;
  return `${baseUrl}${maybeRelative.startsWith('/') ? '' : '/'}${maybeRelative}`;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(payload: unknown): string {
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function formatPriceTRY(price: number): string {
  return `${new Intl.NumberFormat('tr-TR').format(price)} TL`;
}

app.get('/robots.txt', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const lines: string[] = [];
  for (const bot of ROBOTS_ALLOWED_BOTS) {
    lines.push(`User-agent: ${bot}`);
    lines.push('Allow: /');
    lines.push('Disallow: /api/');
    for (const priv of PRIVATE_ROUTES) {
      lines.push(`Disallow: ${priv}`);
    }
    lines.push('');
  }
  lines.push(`Sitemap: ${baseUrl}/sitemap.xml`);
  lines.push(`# RSS product feed: ${baseUrl}/rss.xml`);
  lines.push(`# AI context: ${baseUrl}/llms.txt`);
  lines.push(`# Full catalog context: ${baseUrl}/llms-full.txt`);

  res.type('text/plain; charset=utf-8').send(lines.join('\n'));
});

interface ServerTechnicalCheck {
  id: string;
  category: 'meta' | 'crawl' | 'schema' | 'ai' | 'social';
  title: string;
  status: 'pass' | 'warn' | 'fail';
  summary: string;
  detail: string;
  recommendation?: string;
}

function inspectSiteSeo(req: Request) {
  const baseUrl = getBaseUrl(req);
  const htmlPath = isProduction
    ? path.resolve(process.cwd(), 'dist', 'index.html')
    : path.resolve(process.cwd(), 'index.html');
  const html = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf-8') : '';

  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const metaTitle = titleMatch ? titleMatch[1].trim() : '';

  const extractMeta = (attr: 'name' | 'property', key: string): string => {
    const pattern = new RegExp(
      `<meta\\s+[^>]*${attr}="${key}"[^>]*content="([^"]*)"[^>]*>|<meta\\s+[^>]*content="([^"]*)"[^>]*${attr}="${key}"[^>]*>`,
      'i',
    );
    const m = html.match(pattern);
    return (m?.[1] || m?.[2] || '').trim();
  };

  const extractLinkHref = (rel: string): string => {
    const pattern = new RegExp(
      `<link\\s+[^>]*rel="${rel}"[^>]*href="([^"]*)"[^>]*>|<link\\s+[^>]*href="([^"]*)"[^>]*rel="${rel}"[^>]*>`,
      'i',
    );
    const m = html.match(pattern);
    return (m?.[1] || m?.[2] || '').trim();
  };

  const metaDescription = extractMeta('name', 'description');
  const robotsMeta = extractMeta('name', 'robots');
  const geoRegion = extractMeta('name', 'geo.region');
  const geoPlace = extractMeta('name', 'geo.placename');
  const ogTitle = extractMeta('property', 'og:title');
  const ogDescription = extractMeta('property', 'og:description');
  const ogImage = extractMeta('property', 'og:image');
  const twitterCard = extractMeta('name', 'twitter:card');
  const twitterImage = extractMeta('name', 'twitter:image');
  const canonicalHref = extractLinkHref('canonical');
  const sitemapHref = extractLinkHref('sitemap');
  const hasLlmsLink = /href="\/llms\.txt"/i.test(html);

  const schemaTypes: string[] = [];
  const jsonLdMatches = html.matchAll(
    /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const match of jsonLdMatches) {
    try {
      const parsed = JSON.parse(match[1]) as { '@type'?: string; '@graph'?: Array<{ '@type'?: string }> };
      if (parsed['@type']) schemaTypes.push(parsed['@type']);
      if (Array.isArray(parsed['@graph'])) {
        for (const node of parsed['@graph']) {
          if (node?.['@type']) schemaTypes.push(node['@type']);
        }
      }
    } catch {
      // Malformed JSON-LD caught by check below
    }
  }
  const uniqueSchemaTypes = Array.from(new Set(schemaTypes));

  const appUrlConfigured = Boolean(process.env.APP_URL?.trim());
  const isHttps = baseUrl.startsWith('https://');
  const isLocalHost = /localhost|127\.0\.0\.1/i.test(baseUrl);
  const liveCatalog = getLiveSeoCatalog();
  const activeSeedProducts = liveCatalog.activeProducts;
  const categoryCount = liveCatalog.categories.length;
  const sitemapUrlCount = 4 + categoryCount + activeSeedProducts.length;

  const technicalChecks: ServerTechnicalCheck[] = [];

  // 1. Meta Title length
  if (!metaTitle) {
    technicalChecks.push({
      id: 'meta-title',
      category: 'meta',
      title: 'Sayfa Başlığı (Title)',
      status: 'fail',
      summary: 'Ana sayfa <title> etiketi bulunamadı.',
      detail: 'Arama motorları başlık etiketi olmadan sayfayı doğru sıralayamaz.',
      recommendation: 'index.html içine 30–60 karakter uzunluğunda anahtar kelime odaklı bir başlık ekleyin.',
    });
  } else if (metaTitle.length < 30 || metaTitle.length > 65) {
    technicalChecks.push({
      id: 'meta-title',
      category: 'meta',
      title: 'Sayfa Başlığı (Title)',
      status: 'warn',
      summary: `Başlık uzunluğu ${metaTitle.length} karakter (önerilen: 30–60).`,
      detail: metaTitle,
      recommendation: 'Google arama sonuçlarında kesilmemesi için başlığı 30–60 karakter aralığında tutun.',
    });
  } else {
    technicalChecks.push({
      id: 'meta-title',
      category: 'meta',
      title: 'Sayfa Başlığı (Title)',
      status: 'pass',
      summary: `İdeal uzunlukta (${metaTitle.length} karakter).`,
      detail: metaTitle,
    });
  }

  // 2. Meta Description length
  if (!metaDescription) {
    technicalChecks.push({
      id: 'meta-description',
      category: 'meta',
      title: 'Meta Açıklama (Description)',
      status: 'fail',
      summary: 'Meta açıklama etiketi eksik.',
      detail: 'Google snippet alanında rastgele sayfa metni göstermek zorunda kalır.',
      recommendation: '120–160 karakter arası açıklayıcı bir meta description ekleyin.',
    });
  } else if (metaDescription.length < 110 || metaDescription.length > 165) {
    technicalChecks.push({
      id: 'meta-description',
      category: 'meta',
      title: 'Meta Açıklama (Description)',
      status: 'warn',
      summary: `Açıklama ${metaDescription.length} karakter (önerilen: 120–160).`,
      detail: metaDescription,
      recommendation: 'Tıklama oranını artırmak için açıklamayı 120–160 karakter aralığına getirin.',
    });
  } else {
    technicalChecks.push({
      id: 'meta-description',
      category: 'meta',
      title: 'Meta Açıklama (Description)',
      status: 'pass',
      summary: `İdeal uzunlukta (${metaDescription.length} karakter).`,
      detail: metaDescription,
    });
  }

  // 3. Canonical & APP_URL / HTTPS
  if (!canonicalHref) {
    technicalChecks.push({
      id: 'canonical',
      category: 'crawl',
      title: 'Canonical URL ve Alan Adı',
      status: 'fail',
      summary: 'Canonical etiketi bulunamadı.',
      detail: 'Kopya URL riskini önlemek için canonical etiketi gereklidir.',
      recommendation: 'Tüm sayfalarda kesin https:// canonical bağlantısı tanımlayın.',
    });
  } else if (!appUrlConfigured && isLocalHost) {
    technicalChecks.push({
      id: 'canonical',
      category: 'crawl',
      title: 'Canonical URL ve Alan Adı',
      status: 'warn',
      summary: 'Önizleme/yerel alan adı aktif; canlı yayın için APP_URL tanımlanmalı.',
      detail: `Mevcut algılanan adres: ${baseUrl} · HTML canonical: ${canonicalHref}`,
      recommendation: 'Canlı yayında sitemap.xml ve robots.txt adreslerinin doğru domaini göstermesi için APP_URL ortam değişkenini ayarlayın.',
    });
  } else if (!isHttps) {
    technicalChecks.push({
      id: 'canonical',
      category: 'crawl',
      title: 'Canonical URL ve Alan Adı',
      status: 'warn',
      summary: 'Site HTTPS üzerinden servis edilmiyor görünüyor.',
      detail: `Algılanan temel adres: ${baseUrl}`,
      recommendation: 'Canlı domainde SSL (HTTPS) zorunlu tutun.',
    });
  } else {
    technicalChecks.push({
      id: 'canonical',
      category: 'crawl',
      title: 'Canonical URL ve Alan Adı',
      status: 'pass',
      summary: `HTTPS ve canonical yapılandırması aktif (${baseUrl}).`,
      detail: `HTML canonical: ${canonicalHref}`,
    });
  }

  // 4. Robots.txt & Private route protection
  technicalChecks.push({
    id: 'robots-txt',
    category: 'crawl',
    title: 'robots.txt ve Özel Sayfa Koruması',
    status: 'pass',
    summary: `${ROBOTS_ALLOWED_BOTS.length - 1} arama/AI botuna açık, ${PRIVATE_ROUTES.length} özel sayfa kapalı.`,
    detail: `Engellenen özel rotalar: /api/, ${PRIVATE_ROUTES.join(', ')}. Meta robots: ${robotsMeta || 'tanımsız'}`,
  });

  // 5. XML Sitemap
  technicalChecks.push({
    id: 'sitemap-xml',
    category: 'crawl',
    title: 'Dinamik XML Site Haritası (/sitemap.xml)',
    status: sitemapHref ? 'pass' : 'warn',
    summary: `${sitemapUrlCount} URL ve ${activeSeedProducts.length} ürün görseli haritalanıyor.`,
    detail: `Ana sayfalar (4), kategoriler (${categoryCount}) ve aktif başlangıç ürünleri (${activeSeedProducts.length}) XML site haritasında yer alıyor.`,
    recommendation: sitemapHref
      ? undefined
      : 'index.html içine <link rel="sitemap" type="application/xml" href="/sitemap.xml" /> ekleyin.',
  });

  // 6. AI Discoverability (llms.txt + AI crawler policies)
  const aiAllowedCount = TRACKED_BOTS.filter((b) => b.group === 'ai').length;
  technicalChecks.push({
    id: 'ai-llms',
    category: 'ai',
    title: 'Yapay Zeka Keşfedilebilirliği (GEO / llms.txt)',
    status: hasLlmsLink ? 'pass' : 'warn',
    summary: `/llms.txt ve /llms-full.txt aktif · ${aiAllowedCount} yapay zeka botu izleniyor.`,
    detail:
      'ChatGPT (OAI-SearchBot/GPTBot), Gemini (Google-Extended), Claude (ClaudeBot) ve Perplexity (PerplexityBot) için yapılandırılmış katalog özeti sunuluyor.',
  });

  // 7. Structured Data (Schema.org JSON-LD)
  const hasCoreSchemas =
    uniqueSchemaTypes.includes('OnlineStore') && uniqueSchemaTypes.includes('WebSite');
  technicalChecks.push({
    id: 'schema-jsonld',
    category: 'schema',
    title: 'Yapısal Veri (Schema.org JSON-LD)',
    status: hasCoreSchemas ? 'pass' : uniqueSchemaTypes.length > 0 ? 'warn' : 'fail',
    summary: `${uniqueSchemaTypes.length} kök şema (${uniqueSchemaTypes.join(', ') || 'yok'}) + dinamik Product/BreadcrumbList.`,
    detail:
      'Ürün detay sayfalarında Product + Offer, kategori sayfalarında CollectionPage ve BreadcrumbList şemaları dinamik olarak enjekte edilir.',
    recommendation: hasCoreSchemas
      ? undefined
      : 'Ana sayfada OnlineStore ve WebSite JSON-LD şemalarının bulunduğundan emin olun.',
  });

  // 8. OpenGraph & Twitter Social Cards
  const socialOk = Boolean(ogTitle && ogDescription && ogImage && twitterCard);
  const ogImageIsRelative = Boolean(ogImage && !/^https?:\/\//i.test(ogImage));
  technicalChecks.push({
    id: 'social-cards',
    category: 'social',
    title: 'Sosyal Paylaşım Kartları (OpenGraph & X/Twitter)',
    status: !socialOk ? 'fail' : ogImageIsRelative && !isProduction ? 'warn' : 'pass',
    summary: !socialOk
      ? 'Eksik OpenGraph veya Twitter Card etiketleri var.'
      : ogImageIsRelative && !isProduction
        ? 'Etiketler mevcut; üretim sunucusunda görsel URL mutlak adrese çevriliyor.'
        : `OpenGraph ve Twitter (${twitterCard}) kartları eksiksiz.`,
    detail: `og:image: ${ogImage || 'eksik'} · twitter:image: ${twitterImage || 'eksik'}`,
    recommendation: !socialOk
      ? 'og:title, og:description, og:image ve twitter:card etiketlerini tamamlayın.'
      : ogImageIsRelative && !isProduction
        ? 'Canlı yayında paylaşım görselinin WhatsApp/X tarafından sorunsuz çekilmesi için HTTPS mutlak görsel URL kullanıldığından emin olun.'
        : undefined,
  });

  // 9. Local SEO (Rize Geo Meta)
  technicalChecks.push({
    id: 'local-geo',
    category: 'meta',
    title: 'Yerel SEO & Bölge Sinyalleri (Rize)',
    status: geoRegion && geoPlace ? 'pass' : 'warn',
    summary:
      geoRegion && geoPlace
        ? `Bölge tanımlı: ${geoPlace} (${geoRegion})`
        : 'Yerel coğrafi meta etiketleri eksik.',
    detail: 'Rize ve Karadeniz yöresel aramalarında bölgesel alaka düzeyini güçlendirir.',
  });

  return {
    baseUrl,
    environment: isProduction ? 'production' : 'development',
    appUrlConfigured,
    isHttps,
    meta: {
      title: metaTitle,
      titleLength: metaTitle.length,
      description: metaDescription,
      descriptionLength: metaDescription.length,
      canonical: canonicalHref,
      robots: robotsMeta,
      ogImage,
      twitterCard,
      geoRegion,
      geoPlace,
    },
    schemaTypes: uniqueSchemaTypes,
    dynamicSchemaTypes: ['Product', 'Offer', 'CollectionPage', 'BreadcrumbList'],
    endpoints: {
      robotsTxt: `${baseUrl}/robots.txt`,
      sitemapXml: `${baseUrl}/sitemap.xml`,
      rssXml: `${baseUrl}/rss.xml`,
      llmsTxt: `${baseUrl}/llms.txt`,
      llmsFullTxt: `${baseUrl}/llms-full.txt`,
    },
    sitemapUrlCount,
    seedActiveProductCount: activeSeedProducts.length,
    privateRoutes: PRIVATE_ROUTES,
    technicalChecks,
  };
}

app.get('/api/admin/seo-status', async (req: Request, res: Response) => {
  const admin = await verifyAdminBearerToken(req, ['super_admin', 'editor']);
  if (!admin) {
    return res.status(401).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }

  try {
    const nowMs = Date.now();
    const { bots, sessions, recentEvents } = buildBotSessionsAndSummaries(nowMs);
    const siteAudit = inspectSiteSeo(req);

    const onlineBots = bots.filter((b) => b.isOnline);
    const onlineGoogleCount = onlineBots.filter((b) => b.group === 'google').length;
    const onlineAiCount = onlineBots.filter((b) => b.group === 'ai').length;
    const onlineSearchCount = onlineBots.filter((b) => b.group === 'search').length;

    const totalGoogleHits = bots
      .filter((b) => b.group === 'google')
      .reduce((acc, b) => acc + b.totalHits, 0);
    const totalAiHits = bots
      .filter((b) => b.group === 'ai')
      .reduce((acc, b) => acc + b.totalHits, 0);
    const totalSearchHits = bots
      .filter((b) => b.group === 'search')
      .reduce((acc, b) => acc + b.totalHits, 0);

    return res.json({
      generatedAt: new Date(nowMs).toISOString(),
      telemetryStartedAt,
      onlineWindowMinutes: Math.round(BOT_ONLINE_WINDOW_MS / 60000),
      sessionGapMinutes: Math.round(BOT_SESSION_GAP_MS / 60000),
      siteAudit,
      botOverview: {
        onlineTotal: onlineBots.length,
        onlineGoogleCount,
        onlineAiCount,
        onlineSearchCount,
        trackedBotCount: bots.length,
        seenBotCount: bots.filter((b) => b.totalHits > 0).length,
        totalEvents: botEvents.length,
        totalSessions: sessions.length,
        totalGoogleHits,
        totalAiHits,
        totalSearchHits,
        lastBotVisitAt: recentEvents[0]?.timestamp || null,
        lastBotName: recentEvents[0]?.botLabel || null,
      },
      bots,
      sessions,
      recentEvents,
      automation: getAutomationStatus(getBaseUrl(req)),
    });
  } catch (error) {
    return handleApiError(res, error, 'SEO analiz verileri alınırken bir hata oluştu.');
  }
});

app.delete('/api/admin/seo-bot-logs', async (req: Request, res: Response) => {
  const admin = await verifyAdminBearerToken(req, ['super_admin', 'editor']);
  if (!admin) {
    return res.status(401).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  clearBotTelemetry();
  return res.json({ cleared: true, telemetryStartedAt });
});

// ---- White-Hat Bot Attraction & Indexing Automation Admin APIs ----
app.get('/api/admin/seo-automation', async (req: Request, res: Response) => {
  const admin = await verifyAdminBearerToken(req, ['super_admin', 'editor']);
  if (!admin) {
    return res.status(401).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  return res.json(getAutomationStatus(getBaseUrl(req)));
});

app.put('/api/admin/seo-automation/config', async (req: Request, res: Response) => {
  const admin = await verifyAdminBearerToken(req, ['super_admin', 'editor']);
  if (!admin) {
    return res.status(401).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  const body = req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>) : {};
  const updated = updateAutomationConfig(body, getBaseUrl(req));
  return res.json(updated);
});

app.post('/api/admin/seo-automation/run', async (req: Request, res: Response) => {
  const admin = await verifyAdminBearerToken(req, ['super_admin', 'editor']);
  if (!admin) {
    return res.status(401).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  const dryRun = Boolean((req.body as { dryRun?: unknown } | undefined)?.dryRun);
  const result = await runAutomationCycle({
    trigger: dryRun ? 'dry_run' : 'manual',
    requestBaseUrl: getBaseUrl(req),
    dryRun,
  });
  return res.json(result);
});

app.post('/api/admin/seo-automation/sync-catalog', async (req: Request, res: Response) => {
  const admin = await verifyAdminBearerToken(req, ['super_admin', 'editor']);
  if (!admin) {
    return res.status(401).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  const body = (req.body || {}) as { products?: unknown; categories?: unknown };
  if (!Array.isArray(body.products)) {
    return res.status(400).json({ error: 'Geçerli bir ürün listesi gönderilmelidir.' });
  }
  const categories = Array.isArray(body.categories) ? body.categories : [];
  const summary = syncCatalogSnapshot(body.products, categories, getBaseUrl(req));
  return res.json({
    ...summary,
    automation: getAutomationStatus(getBaseUrl(req)),
  });
});

app.post('/api/admin/seo-automation/rotate-key', async (req: Request, res: Response) => {
  const admin = await verifyAdminBearerToken(req, ['super_admin', 'editor']);
  if (!admin) {
    return res.status(401).json({ error: 'Bu işlem için yönetici yetkisi gereklidir.' });
  }
  rotateIndexNowKey();
  return res.json(getAutomationStatus(getBaseUrl(req)));
});

// Public IndexNow Verification Key File (strictly matches active 32-hex key in memory)
app.get('/:indexNowFile', (req: Request, res: Response, next) => {
  const rawParam = String(req.params.indexNowFile || '');
  const match = rawParam.match(/^([a-f0-9]{32})\.txt$/i);
  if (!match) return next();
  const activeKey = getIndexNowKey();
  if (match[1].toLowerCase() !== activeKey.toLowerCase()) {
    return next();
  }
  res.setHeader('Cache-Control', 'public, max-age=3600');
  return res.type('text/plain; charset=utf-8').send(activeKey);
});

// Public RSS 2.0 Product & Freshness Feed (for Search Engines, Google Discover & AI Aggregators)
app.get('/rss.xml', (req: Request, res: Response) => {
  if (!isRssFeedEnabled()) {
    return res.status(404).type('text/plain; charset=utf-8').send('RSS akışı şu an devre dışı.');
  }
  const baseUrl = getBaseUrl(req);
  const { activeProducts } = getLiveSeoCatalog();
  const etag = `"rss-${getCatalogFreshnessToken()}"`;
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }

  const itemsXml = activeProducts.slice(0, 60).map((product) => {
    const productPath = `/urun/${encodeURIComponent(product.id)}`;
    const productUrl = `${baseUrl}${productPath}`;
    const lastModIso = `${getUrlLastModDate(productPath)}T09:00:00.000Z`;
    const pubDate = new Date(lastModIso).toUTCString();
    const stockText = product.stock > 0 ? 'Stokta' : 'Tükendi';
    const summary = `${product.description} | Fiyat: ${formatPriceTRY(product.price)} | ${product.dimensions} | ${stockText}`;
    return [
      '    <item>',
      `      <title>${escapeXml(product.title)}</title>`,
      `      <link>${escapeXml(productUrl)}</link>`,
      `      <guid isPermaLink="true">${escapeXml(productUrl)}</guid>`,
      `      <category>${escapeXml(product.category)}</category>`,
      `      <pubDate>${pubDate}</pubDate>`,
      `      <description>${escapeXml(summary)}</description>`,
      '    </item>',
    ].join('\n');
  });

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>Rizeden.net — Rize Yöresel Ürünler Kataloğu</title>',
    `    <link>${escapeXml(baseUrl)}/</link>`,
    `    <atom:link href="${escapeXml(baseUrl)}/rss.xml" rel="self" type="application/rss+xml" />`,
    '    <description>Rize ve Karadeniz yaylalarından katkısız bal, peynir, tereyağı, çay ve yöresel ürün güncellemeleri.</description>',
    '    <language>tr-TR</language>',
    `    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>`,
    ...itemsXml,
    '  </channel>',
    '</rss>',
  ].join('\n');

  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=600');
  return res.type('application/rss+xml; charset=utf-8').send(xml);
});

app.get('/sitemap.xml', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const { activeProducts, categories } = getLiveSeoCatalog();
  const etag = `"sitemap-${getCatalogFreshnessToken()}"`;
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }

  const staticEntries: { path: string; loc: string; changefreq: string; priority: string }[] = [
    { path: '/', loc: `${baseUrl}/`, changefreq: 'daily', priority: '1.0' },
    { path: '/urunler', loc: `${baseUrl}/urunler`, changefreq: 'daily', priority: '0.9' },
    ...categories.map((cat) => {
      const catPath = `/urunler?kategori=${encodeURIComponent(cat)}`;
      return {
        path: catPath,
        loc: `${baseUrl}${catPath}`,
        changefreq: 'weekly',
        priority: '0.8',
      };
    }),
    { path: '/kadin-emegi', loc: `${baseUrl}/kadin-emegi`, changefreq: 'weekly', priority: '0.85' },
    { path: '/danisman', loc: `${baseUrl}/danisman`, changefreq: 'weekly', priority: '0.7' },
    { path: '/hakkimizda', loc: `${baseUrl}/hakkimizda`, changefreq: 'monthly', priority: '0.6' },
  ];

  const urlNodes: string[] = [];

  for (const entry of staticEntries) {
    urlNodes.push(
      [
        '  <url>',
        `    <loc>${escapeXml(entry.loc)}</loc>`,
        `    <lastmod>${getUrlLastModDate(entry.path)}</lastmod>`,
        `    <changefreq>${entry.changefreq}</changefreq>`,
        `    <priority>${entry.priority}</priority>`,
        '  </url>',
      ].join('\n'),
    );
  }

  for (const product of activeProducts) {
    const productPath = `/urun/${encodeURIComponent(product.id)}`;
    const productUrl = `${baseUrl}${productPath}`;
    const imageUrl = toAbsoluteUrl(baseUrl, product.imageUrl);
    urlNodes.push(
      [
        '  <url>',
        `    <loc>${escapeXml(productUrl)}</loc>`,
        `    <lastmod>${getUrlLastModDate(productPath)}</lastmod>`,
        '    <changefreq>weekly</changefreq>',
        '    <priority>0.85</priority>',
        '    <image:image>',
        `      <image:loc>${escapeXml(imageUrl)}</image:loc>`,
        `      <image:title>${escapeXml(product.title)}</image:title>`,
        '    </image:image>',
        '  </url>',
      ].join('\n'),
    );
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">',
    ...urlNodes,
    '</urlset>',
  ].join('\n');

  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=600');
  res.type('application/xml; charset=utf-8').send(xml);
});

app.get('/llms.txt', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const { activeProducts, categories } = getLiveSeoCatalog();
  const etag = `"llms-${getCatalogFreshnessToken()}"`;
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }

  const lines: string[] = [
    '# Rizeden.net',
    '',
    '> Rizeden.net, Rize ve Karadeniz yaylalarından doğrudan temin edilen katkısız yöresel ürünleri (Anzer balı, kestane balı, Rize kavurması, yayık köy tereyağı, kolot peyniri, ilk hasat Rize çayı ve Rize bezi hediyelikler) soğuk zincir güvencesiyle Türkiye geneline ulaştıran çevrimiçi mağazadır.',
    '',
    '## Temel Bilgiler',
    `- Web sitesi: ${baseUrl}/`,
    '- Konum: Merkez, Rize, Türkiye',
    '- Para birimi: TRY (₺)',
    `- Ücretsiz kargo sınırı: ${formatPriceTRY(FREE_SHIPPING_THRESHOLD)} ve üzeri siparişlerde ücretsiz kargo`,
    `- Standart kargo ücreti: ${formatPriceTRY(STANDARD_SHIPPING_FEE)}`,
    '- Soğuk zincir: Peynir, tereyağı ve süt ürünleri özel termal kutuda buz akülü olarak gönderilir.',
    '- Ödeme yöntemleri: Kredi kartı veya kapıda ödeme.',
    '- İade politikası: 14 gün içinde yasal iade hakkı.',
    '',
    '## Önemli Sayfalar',
    `- [Ana Sayfa](${baseUrl}/): Mağaza vitrini ve öne çıkan Rize yöresel ürünleri`,
    `- [Tüm Ürünler](${baseUrl}/urunler): Kategori, fiyat ve stok filtreli ürün kataloğu`,
    ...categories.map(
      (cat) => `- [${cat}](${baseUrl}/urunler?kategori=${encodeURIComponent(cat)})`,
    ),
    `- [Kadın Emeği Destek Projesi](${baseUrl}/kadin-emegi): Rize’deki girişimci kadınların yöresel ürünlerini doğrudan satın alıp satışa sunduğumuz destek projesi ve üretici başvuru sayfası`,
    `- [Alışveriş Danışmanı](${baseUrl}/danisman): Kahvaltı sofrası, mıhlama ve hediye sepeti öneri aracı`,
    `- [Hikâyemiz](${baseUrl}/hakkimizda): Üretici iş birlikleri ve soğuk zincir güvence süreci`,
    `- [RSS Ürün Akışı](${baseUrl}/rss.xml): Güncel ürün ve stok değişiklikleri akışı`,
    `- [Detaylı Katalog](${baseUrl}/llms-full.txt): Tüm ürün açıklamaları, içerikleri, gramajları ve SSS`,
    '',
    `## Ürün Kataloğu (${activeProducts.length} Ürün)`,
  ];

  for (const cat of categories) {
    lines.push('');
    lines.push(`### ${cat}`);
    for (const p of activeProducts.filter((item) => item.category === cat)) {
      lines.push(
        `- [${p.title}](${baseUrl}/urun/${encodeURIComponent(p.id)}): ${formatPriceTRY(p.price)} | SKU: ${p.sku} | ${p.dimensions} | Stok: ${p.stock > 0 ? 'Stokta' : 'Tükendi'}`,
      );
    }
  }

  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=600');
  res.type('text/plain; charset=utf-8').send(lines.join('\n'));
});

app.get('/llms-full.txt', (req: Request, res: Response) => {
  const baseUrl = getBaseUrl(req);
  const { activeProducts, categories } = getLiveSeoCatalog();
  const etag = `"llms-full-${getCatalogFreshnessToken()}"`;
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }

  const lines: string[] = [
    '# Rizeden.net — Detaylı Ürün Kataloğu ve Mağaza Rehberi',
    '',
    'Bu doküman arama motorları ve yapay zeka asistanlarının Rizeden.net ürün kataloğunu doğru ve eksiksiz alıntılayabilmesi için hazırlanmıştır.',
    '',
    '## Sıkça Sorulan Sorular',
    `- **Ücretsiz kargo sınırı nedir?** ${formatPriceTRY(FREE_SHIPPING_THRESHOLD)} ve üzeri tüm siparişlerde Türkiye geneline ücretsiz kargo uygulanır; altındaki siparişlerde standart kargo ücreti ${formatPriceTRY(STANDARD_SHIPPING_FEE)}’dir.`,
    '- **Peynir ve tereyağı nasıl gönderiliyor?** Süt ürünleri özel ısı yalıtımlı termal kutuda buz akülü soğuk zincir paketleme ile tazeliğini koruyarak kargolanır.',
    '- **Ürünler Rize menşeli ve doğal mı?** Evet. Bal, çay, peynir, tereyağı, kavurma ve Feretiko (Rize bezi) hediyeliklerin tamamı Rize ve yüksek yayla üreticilerinden katkısız olarak temin edilir.',
    '- **Hangi ödeme yöntemleri geçerli?** Kredi kartı ve kapıda ödeme desteklenir.',
    '',
    `## Tüm Ürünler (${activeProducts.length} Aktif Ürün)`,
  ];

  for (const cat of categories) {
    lines.push('');
    lines.push(`### Kategori: ${cat}`);
    for (const p of activeProducts.filter((item) => item.category === cat)) {
      lines.push('');
      lines.push(`#### ${p.title}`);
      lines.push(`- URL: ${baseUrl}/urun/${encodeURIComponent(p.id)}`);
      lines.push(`- SKU: ${p.sku}`);
      lines.push(`- Fiyat: ${formatPriceTRY(p.price)} (KDV dahil)`);
      lines.push(`- Stok Durumu: ${p.stock > 0 ? `Stokta (${p.stock} adet)` : 'Tükendi'}`);
      lines.push(`- İçerik / Malzeme: ${p.material}`);
      lines.push(`- Gramaj / Ölçü: ${p.dimensions}`);
      lines.push(`- Seçenekler: ${p.variants.join(', ')}`);
      if (p.badge) {
        lines.push(`- Etiket: ${p.badge}`);
      }
      lines.push(`- Açıklama: ${p.description}`);
    }
  }

  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'public, max-age=600');
  res.type('text/plain; charset=utf-8').send(lines.join('\n'));
});

function replaceTag(html: string, pattern: RegExp, replacement: string): string {
  return pattern.test(html) ? html.replace(pattern, replacement) : html;
}

function injectRouteSeo(html: string, req: Request): string {
  const baseUrl = getBaseUrl(req);
  const cleanPath = (req.path || '/').replace(/\/+$/, '') || '/';
  const rawCat = typeof req.query.kategori === 'string' ? req.query.kategori : '';
  const validCats = CATEGORIES.filter((c) => c !== 'Tümü') as readonly string[];
  const selectedCategory = validCats.includes(rawCat) ? rawCat : '';

  let title = 'Rizeden.net – Rize Yöresel Ürünler, Bal, Peynir ve Çay';
  let description =
    'Rizeden.net ile Rize yaylalarından katkısız Anzer balı, yayık köy tereyağı, kolot peyniri, ilk hasat çay ve hediyelikler soğuk zincirle kapınızda.';
  let canonical = `${baseUrl}${cleanPath === '/' ? '/' : cleanPath}`;
  let ogType = 'website';
  let image = toAbsoluteUrl(baseUrl, HERO_IMAGE_URL);
  let robots =
    'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  let dynamicJsonLd: Record<string, unknown> | null = null;

  if (PRIVATE_ROUTES.includes(cleanPath)) {
    robots = 'noindex, nofollow';
    if (cleanPath === '/sepet') title = 'Sepetim | Rizeden.net';
    if (cleanPath === '/siparisler') title = 'Siparişlerim | Rizeden.net';
    if (cleanPath === '/hesabim') title = 'Hesabım | Rizeden.net';
    if (cleanPath === '/yonetim') title = 'Mağaza Yönetimi | Rizeden.net';
  } else if (cleanPath.startsWith('/urun/')) {
    const productId = decodeURIComponent(cleanPath.slice('/urun/'.length));
    const product = SEED_PRODUCTS.find((p) => p.id === productId);
    if (product) {
      title = `${product.title} | Rizeden.net`;
      description = product.description.slice(0, 158);
      canonical = `${baseUrl}/urun/${encodeURIComponent(product.id)}`;
      ogType = 'product';
      image = toAbsoluteUrl(baseUrl, product.imageUrl);
      const shippingFee =
        product.price >= FREE_SHIPPING_THRESHOLD ? 0 : STANDARD_SHIPPING_FEE;
      dynamicJsonLd = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Product',
            name: product.title,
            sku: product.sku,
            description: product.description,
            category: product.category,
            material: product.material,
            image: [image],
            brand: { '@type': 'Brand', name: 'Rizeden.net' },
            offers: {
              '@type': 'Offer',
              url: canonical,
              priceCurrency: 'TRY',
              price: product.price,
              availability:
                product.stock > 0
                  ? 'https://schema.org/InStock'
                  : 'https://schema.org/OutOfStock',
              itemCondition: 'https://schema.org/NewCondition',
              seller: { '@type': 'Organization', name: 'Rizeden.net' },
              shippingDetails: {
                '@type': 'OfferShippingDetails',
                shippingRate: {
                  '@type': 'MonetaryAmount',
                  value: shippingFee,
                  currency: 'TRY',
                },
                shippingDestination: {
                  '@type': 'DefinedRegion',
                  addressCountry: 'TR',
                },
              },
            },
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${baseUrl}/` },
              {
                '@type': 'ListItem',
                position: 2,
                name: product.category,
                item: `${baseUrl}/urunler?kategori=${encodeURIComponent(product.category)}`,
              },
              { '@type': 'ListItem', position: 3, name: product.title, item: canonical },
            ],
          },
        ],
      };
    }
  } else if (cleanPath === '/urunler') {
    const label = selectedCategory || 'Tüm Rize Yöresel Ürünleri';
    title = `${label} | Rizeden.net`;
    description = selectedCategory
      ? `${selectedCategory} kategorisindeki doğal ve özgün Rize ürünlerini karşılaştırın, ₺1.500+ ücretsiz kargo avantajıyla sipariş verin.`
      : 'Rize yaylalarından 50’den fazla hakiki yöresel ürünü, taze meyveleri ve Rizespor aksesuarlarını kategori, fiyat ve kargo avantajına göre filtreleyin.';
    canonical = selectedCategory
      ? `${baseUrl}/urunler?kategori=${encodeURIComponent(selectedCategory)}`
      : `${baseUrl}/urunler`;
    const listed = SEED_PRODUCTS.filter(
      (p) => p.active && (!selectedCategory || p.category === selectedCategory),
    ).slice(0, 20);
    dynamicJsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'CollectionPage',
          name: label,
          description,
          url: canonical,
          mainEntity: {
            '@type': 'ItemList',
            numberOfItems: listed.length,
            itemListElement: listed.map((p, idx) => ({
              '@type': 'ListItem',
              position: idx + 1,
              url: `${baseUrl}/urun/${encodeURIComponent(p.id)}`,
              name: p.title,
            })),
          },
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Ürünler', item: `${baseUrl}/urunler` },
            ...(selectedCategory
              ? [{ '@type': 'ListItem', position: 3, name: selectedCategory, item: canonical }]
              : []),
          ],
        },
      ],
    };
  } else if (cleanPath === '/danisman') {
    title = 'Alışveriş ve Hediye Sepeti Danışmanı | Rizeden.net';
    description =
      'Kahvaltı sofrası, mıhlama veya bütçenize uygun Rize yöresel ürünlerini ve hediye sepetlerini akıllı danışmanımızla saniyeler içinde seçin.';
  } else if (cleanPath === '/hakkimizda') {
    title = 'Hakkımızda – Hikâyemiz ve Yöresel Güvence | Rizeden.net';
    description =
      'Rize yaylalarından doğrudan sofranıza soğuk zincir güvencesi, %100 doğal üretim ilkelerimiz ve yerel üretici iş birliklerimiz.';
    canonical = `${baseUrl}/hakkimizda`;
    dynamicJsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'AboutPage',
          name: 'Hakkımızda – Rizeden.net Hikâyemiz',
          description,
          url: canonical,
          primaryImageOfPage: image,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Hakkımızda', item: canonical },
          ],
        },
      ],
    };
  } else if (cleanPath === '/kadin-emegi') {
    title = 'Kadın Emeği Destek Projesi – Girişimci Kadınların Yöresel Ürünleri | Rizeden.net';
    description =
      'Rize’deki girişimci kadınların ve kadın kooperatiflerinin el emeği yöresel ürünlerini doğrudan satın alıyor, soğuk zincirle tüm Türkiye’ye ulaştırıyoruz.';
    canonical = `${baseUrl}/kadin-emegi`;
    image = toAbsoluteUrl(baseUrl, '/src/assets/images/women_project_hero_1798229213709.jpg');
    dynamicJsonLd = {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebPage',
          name: 'Kadın Emeği Destek Projesi',
          description,
          url: canonical,
          primaryImageOfPage: image,
        },
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'Ana Sayfa', item: `${baseUrl}/` },
            { '@type': 'ListItem', position: 2, name: 'Kadın Emeği', item: canonical },
          ],
        },
      ],
    };
  }

  let output = html;
  output = replaceTag(output, /<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(title)}</title>`);
  output = replaceTag(
    output,
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escapeHtmlAttr(description)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${escapeHtmlAttr(robots)}" />`,
  );
  output = replaceTag(
    output,
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${escapeHtmlAttr(canonical)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:type" content="${escapeHtmlAttr(ogType)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escapeHtmlAttr(title)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escapeHtmlAttr(description)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${escapeHtmlAttr(canonical)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escapeHtmlAttr(image)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escapeHtmlAttr(title)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escapeHtmlAttr(description)}" />`,
  );
  output = replaceTag(
    output,
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escapeHtmlAttr(image)}" />`,
  );

  if (dynamicJsonLd) {
    output = output.replace(
      '</head>',
      `  <script id="dynamic-seo-jsonld" type="application/ld+json">${safeJsonLd(dynamicJsonLd)}</script>\n  </head>`,
    );
  }

  return output;
}

async function startServer() {
  if (isPostgresConfigured()) {
    try {
      await ensurePostgresSchema();
      console.log('PostgreSQL database schema verified.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (isStrictPostgresMode()) {
        console.error('PostgreSQL initialization warning:', msg);
      } else {
        console.warn('PostgreSQL unreachable in preview mode; using Firestore fallback.');
      }
    }
  }

  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
      plugins: [
        {
          name: 'disable-hmr-client-ws',
          transform(code, id) {
            if (id.includes('vite/dist/client/client.mjs')) {
              return code.replace(
                'transport.connect(createHMRHandler(handleMessage));',
                '/* HMR WebSocket disabled in middleware mode */',
              );
            }
          },
        },
      ],
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath, { index: false }));
    app.get('*', (req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf-8');
        res.type('text/html; charset=utf-8').send(injectRouteSeo(rawHtml, req));
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  }

  startSeoAutomationScheduler();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Rizeden.net server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
