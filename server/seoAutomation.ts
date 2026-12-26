import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { CATEGORIES, SEED_PRODUCTS } from '../src/data/seedCatalog.ts';

export type AutomationPreset = 'conservative' | 'balanced' | 'active_catalog';

export interface SeoCatalogProductSnapshot {
  id: string;
  title: string;
  category: string;
  sku: string;
  price: number;
  stock: number;
  description: string;
  material: string;
  dimensions: string;
  imageUrl: string;
  badge?: string;
  variants: string[];
  active: boolean;
  featured: boolean;
}

export interface SeoAutomationConfig {
  enabled: boolean;
  preset: AutomationPreset;
  enableIndexNow: boolean;
  enableRssFeed: boolean;
  changeOnly: boolean;
  autoNotifyOnProductChange: boolean;
  intervalHours: number; // clamped 24..336
  maxDailyUrls: number; // clamped 5..50
  batchSize: number; // clamped 5..25
  minUrlCooldownDays: number; // clamped 3..30
  preferredBaseUrl: string; // optional override or empty to use APP_URL/request host
}

export interface UrlFreshnessState {
  lastHash: string;
  lastModifiedAt: string;
  lastSubmittedAt: string | null;
  submitCount: number;
}

export interface AutomationRunLog {
  id: string;
  timestamp: string;
  trigger: 'scheduled' | 'manual' | 'catalog_change' | 'dry_run';
  status: 'success' | 'skipped' | 'blocked_spam_guard' | 'preview_skipped' | 'error';
  channel: 'indexnow' | 'freshness_only';
  submittedCount: number;
  urls: string[];
  httpStatus: number | null;
  message: string;
}

interface PersistedAutomationState {
  indexNowKey: string;
  config: SeoAutomationConfig;
  catalogSyncedAt: string | null;
  catalogProducts: SeoCatalogProductSnapshot[] | null;
  catalogCategories: string[] | null;
  urlStates: Record<string, UrlFreshnessState>;
  pendingChangedPaths: string[];
  dailyCounter: {
    date: string;
    submittedCount: number;
  };
  lastRunAt: string | null;
  lastRealDispatchAt: string | null;
  nextScheduledRunAt: string | null;
  history: AutomationRunLog[];
}

export const AUTOMATION_PRESETS: Record<
  AutomationPreset,
  {
    label: string;
    badge: string;
    description: string;
    intervalHours: number;
    maxDailyUrls: number;
    batchSize: number;
    minUrlCooldownDays: number;
    changeOnly: boolean;
  }
> = {
  conservative: {
    label: 'Muhafazakâr (Sıfır Spam Riski)',
    badge: 'Önerilen',
    description:
      'Yalnızca gerçek ürün/fiyat/stok değişikliklerini bildirir. Haftada 1 kez sağlık kontrolü yapar, aynı URL’yi 7 gün tekrar göndermez.',
    intervalHours: 168,
    maxDailyUrls: 10,
    batchSize: 10,
    minUrlCooldownDays: 7,
    changeOnly: true,
  },
  balanced: {
    label: 'Dengeli Büyüme',
    badge: 'Güvenli',
    description:
      'Değişen ürünleri önceliklendirir ve 3 günde 1 kontrollü küçük gruplarla (maks. 20 URL/gün) arama motorlarını davet eder.',
    intervalHours: 72,
    maxDailyUrls: 20,
    batchSize: 15,
    minUrlCooldownDays: 5,
    changeOnly: false,
  },
  active_catalog: {
    label: 'Aktif Katalog',
    badge: 'Sık Güncelleme',
    description:
      'Her gün yeni ürün veya stok güncellemesi giren mağazalar için günde en fazla 1 toplu bildirim ve 30 URL sınırı uygular.',
    intervalHours: 24,
    maxDailyUrls: 30,
    batchSize: 20,
    minUrlCooldownDays: 3,
    changeOnly: false,
  },
};

const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
const AUTOMATION_STATE_FILE = path.resolve(process.cwd(), 'data', 'seo-automation.json');
const MAX_HISTORY_ITEMS = 60;
const MANUAL_DISPATCH_COOLDOWN_MS = 15 * 60 * 1000; // 15 min anti-spam floor
const CHANGE_DEBOUNCE_MS = 2 * 60 * 1000; // Batch rapid product edits into 1 single submission

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function hashObject(input: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 16);
}

function defaultSeedSnapshots(): SeoCatalogProductSnapshot[] {
  return SEED_PRODUCTS.map((p) => ({
    id: p.id,
    title: p.title,
    category: p.category,
    sku: p.sku,
    price: p.price,
    stock: p.stock,
    description: p.description,
    material: p.material,
    dimensions: p.dimensions,
    imageUrl: p.imageUrl,
    badge: p.badge,
    variants: Array.isArray(p.variants) ? p.variants : ['Standart'],
    active: p.active,
    featured: p.featured,
  }));
}

function createInitialState(): PersistedAutomationState {
  const preset = AUTOMATION_PRESETS.conservative;
  const nowIso = new Date().toISOString();
  const initialProducts = defaultSeedSnapshots();
  const urlStates: Record<string, UrlFreshnessState> = {};

  for (const p of initialProducts) {
    if (!p.active) continue;
    const pPath = `/urun/${encodeURIComponent(p.id)}`;
    urlStates[pPath] = {
      lastHash: hashObject(p),
      lastModifiedAt: nowIso,
      lastSubmittedAt: null,
      submitCount: 0,
    };
  }
  urlStates['/'] = {
    lastHash: hashObject(initialProducts.slice(0, 12).map((p) => `${p.id}:${p.price}:${p.stock}`)),
    lastModifiedAt: nowIso,
    lastSubmittedAt: null,
    submitCount: 0,
  };
  urlStates['/urunler'] = {
    lastHash: hashObject(initialProducts.map((p) => `${p.id}:${p.active}`)),
    lastModifiedAt: nowIso,
    lastSubmittedAt: null,
    submitCount: 0,
  };

  return {
    indexNowKey: crypto.randomBytes(16).toString('hex'),
    config: {
      enabled: true,
      preset: 'conservative',
      enableIndexNow: true,
      enableRssFeed: true,
      changeOnly: preset.changeOnly,
      autoNotifyOnProductChange: true,
      intervalHours: preset.intervalHours,
      maxDailyUrls: preset.maxDailyUrls,
      batchSize: preset.batchSize,
      minUrlCooldownDays: preset.minUrlCooldownDays,
      preferredBaseUrl: '',
    },
    catalogSyncedAt: null,
    catalogProducts: null,
    catalogCategories: null,
    urlStates,
    pendingChangedPaths: [],
    dailyCounter: {
      date: todayIsoDate(),
      submittedCount: 0,
    },
    lastRunAt: null,
    lastRealDispatchAt: null,
    nextScheduledRunAt: new Date(Date.now() + preset.intervalHours * 3600 * 1000).toISOString(),
    history: [],
  };
}

let state: PersistedAutomationState = createInitialState();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let changeDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let schedulerInterval: ReturnType<typeof setInterval> | null = null;
let lastKnownBaseUrl = process.env.APP_URL?.trim()?.replace(/\/+$/, '') || '';

function saveStateNow(): void {
  try {
    const dir = path.dirname(AUTOMATION_STATE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(AUTOMATION_STATE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Non-fatal: keep operating in memory
  }
}

function scheduleSave(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    saveStateNow();
  }, 800);
}

function loadState(): void {
  try {
    if (!fs.existsSync(AUTOMATION_STATE_FILE)) {
      saveStateNow();
      return;
    }
    const raw = fs.readFileSync(AUTOMATION_STATE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<PersistedAutomationState>;
    const defaults = createInitialState();
    const loadedKey =
      typeof parsed.indexNowKey === 'string' && /^[a-f0-9]{32}$/i.test(parsed.indexNowKey)
        ? parsed.indexNowKey.toLowerCase()
        : defaults.indexNowKey;

    state = {
      ...defaults,
      ...parsed,
      indexNowKey: loadedKey,
      config: {
        ...defaults.config,
        ...(parsed.config || {}),
        intervalHours: clampInt(parsed.config?.intervalHours, 24, 336, defaults.config.intervalHours),
        maxDailyUrls: clampInt(parsed.config?.maxDailyUrls, 5, 50, defaults.config.maxDailyUrls),
        batchSize: clampInt(parsed.config?.batchSize, 5, 25, defaults.config.batchSize),
        minUrlCooldownDays: clampInt(
          parsed.config?.minUrlCooldownDays,
          3,
          30,
          defaults.config.minUrlCooldownDays,
        ),
      },
      urlStates: parsed.urlStates && typeof parsed.urlStates === 'object' ? parsed.urlStates : defaults.urlStates,
      pendingChangedPaths: Array.isArray(parsed.pendingChangedPaths)
        ? parsed.pendingChangedPaths.filter((p): p is string => typeof p === 'string').slice(0, 100)
        : [],
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, MAX_HISTORY_ITEMS) : [],
    };
  } catch {
    state = createInitialState();
  }
}

loadState();

function ensureDailyCounterCurrent(): void {
  const today = todayIsoDate();
  if (state.dailyCounter.date !== today) {
    state.dailyCounter = { date: today, submittedCount: 0 };
  }
}

export function getIndexNowKey(): string {
  return state.indexNowKey;
}

export function rotateIndexNowKey(): string {
  state.indexNowKey = crypto.randomBytes(16).toString('hex');
  saveStateNow();
  return state.indexNowKey;
}

export function isRssFeedEnabled(): boolean {
  return state.config.enableRssFeed;
}

export function getLiveSeoCatalog(): {
  products: SeoCatalogProductSnapshot[];
  activeProducts: SeoCatalogProductSnapshot[];
  categories: string[];
  isSyncedFromFirestore: boolean;
  catalogSyncedAt: string | null;
} {
  const products =
    state.catalogProducts && state.catalogProducts.length > 0
      ? state.catalogProducts
      : defaultSeedSnapshots();
  const activeProducts = products.filter((p) => p.active);
  const defaultCats = CATEGORIES.filter((c) => c !== 'Tümü') as string[];
  const categories =
    state.catalogCategories && state.catalogCategories.length > 0
      ? state.catalogCategories
      : Array.from(new Set([...defaultCats, ...activeProducts.map((p) => p.category)]));

  return {
    products,
    activeProducts,
    categories,
    isSyncedFromFirestore: Boolean(state.catalogProducts && state.catalogProducts.length > 0),
    catalogSyncedAt: state.catalogSyncedAt,
  };
}

export function getUrlLastModDate(urlPath: string): string {
  const entry = state.urlStates[urlPath];
  if (entry?.lastModifiedAt) {
    return entry.lastModifiedAt.slice(0, 10);
  }
  return state.catalogSyncedAt ? state.catalogSyncedAt.slice(0, 10) : todayIsoDate();
}

export function getCatalogFreshnessToken(): string {
  const { activeProducts, categories } = getLiveSeoCatalog();
  return hashObject({
    count: activeProducts.length,
    cats: categories.length,
    synced: state.catalogSyncedAt,
    latestMod: Object.values(state.urlStates)
      .map((s) => s.lastModifiedAt)
      .sort()
      .slice(-1)[0],
  });
}

export function validatePublicHttpsBaseUrl(rawUrl: string): {
  valid: boolean;
  isPreviewHost: boolean;
  normalized: string;
  host: string;
  reason?: string;
} {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') {
      return {
        valid: false,
        isPreviewHost: true,
        normalized: rawUrl,
        host: parsed.hostname,
        reason: 'IndexNow yalnızca HTTPS (SSL) protokolündeki canlı alan adlarına gönderim yapar.',
      };
    }
    const host = parsed.hostname.toLowerCase();
    const isPrivateOrLocal =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host === '169.254.169.254';

    if (isPrivateOrLocal) {
      return {
        valid: false,
        isPreviewHost: true,
        normalized: parsed.origin,
        host,
        reason: 'Yerel/özel ağ adresleri arama motorlarına bildirilmez (spam ve hata koruması).',
      };
    }

    const isPreviewHost = /^ais-(dev|pre)-/i.test(host);
    return {
      valid: true,
      isPreviewHost,
      normalized: parsed.origin,
      host,
      reason: isPreviewHost
        ? 'Geçici önizleme adresi algılandı; canlı alan adınızı (APP_URL veya Tercih Edilen Alan Adı) tanımladığınızda otomatik gönderim aktif olur.'
        : undefined,
    };
  } catch {
    return {
      valid: false,
      isPreviewHost: true,
      normalized: rawUrl,
      host: '',
      reason: 'Geçerli bir HTTPS alan adı yapılandırılmamış.',
    };
  }
}

export function resolveEffectiveBaseUrl(requestBaseUrl?: string): string {
  const configuredPreferred = state.config.preferredBaseUrl?.trim();
  if (configuredPreferred) {
    try {
      const parsed = new URL(configuredPreferred);
      if (parsed.protocol === 'https:') {
        return parsed.origin;
      }
    } catch {
      // Fall back below
    }
  }
  const envUrl = process.env.APP_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, '');
  }
  if (requestBaseUrl) {
    lastKnownBaseUrl = requestBaseUrl.replace(/\/+$/, '');
    return lastKnownBaseUrl;
  }
  return lastKnownBaseUrl || 'https://rizeden.net';
}

function buildAllIndexablePaths(): string[] {
  const { activeProducts, categories } = getLiveSeoCatalog();
  const paths: string[] = [
    '/',
    '/urunler',
    '/danisman',
    '/hakkimizda',
    ...categories.map((cat) => `/urunler?kategori=${encodeURIComponent(cat)}`),
    ...activeProducts.map((p) => `/urun/${encodeURIComponent(p.id)}`),
  ];
  return Array.from(new Set(paths));
}

function selectEligiblePathsForSubmission(nowMs: number, remainingDailyQuota: number): {
  selected: string[];
  changedCount: number;
  skippedByCooldownCount: number;
} {
  const maxBatch = Math.min(state.config.batchSize, remainingDailyQuota);
  if (maxBatch <= 0) {
    return { selected: [], changedCount: 0, skippedByCooldownCount: 0 };
  }

  const allValidPaths = new Set(buildAllIndexablePaths());
  const cooldownMs = state.config.minUrlCooldownDays * 24 * 60 * 60 * 1000;
  const selected: string[] = [];
  let changedCount = 0;
  let skippedByCooldownCount = 0;

  // Priority 1: Genuinely changed paths queued since last submission
  const pending = state.pendingChangedPaths.filter((p) => allValidPaths.has(p));
  for (const p of pending) {
    if (selected.length >= maxBatch) break;
    if (!selected.includes(p)) {
      selected.push(p);
      changedCount += 1;
    }
  }

  // Priority 2: If changeOnly is OFF, drip-select oldest/never-submitted URLs outside cooldown window
  if (!state.config.changeOnly && selected.length < maxBatch) {
    const candidates = Array.from(allValidPaths)
      .filter((p) => !selected.includes(p))
      .map((p) => {
        const st = state.urlStates[p];
        const lastSubMs = st?.lastSubmittedAt ? new Date(st.lastSubmittedAt).getTime() : 0;
        return { path: p, lastSubMs };
      })
      .sort((a, b) => a.lastSubMs - b.lastSubMs);

    for (const c of candidates) {
      if (selected.length >= maxBatch) break;
      if (c.lastSubMs > 0 && nowMs - c.lastSubMs < cooldownMs) {
        skippedByCooldownCount += 1;
        continue;
      }
      selected.push(c.path);
    }
  }

  return { selected, changedCount, skippedByCooldownCount };
}

function pushRunLog(log: AutomationRunLog): void {
  state.history.unshift(log);
  if (state.history.length > MAX_HISTORY_ITEMS) {
    state.history = state.history.slice(0, MAX_HISTORY_ITEMS);
  }
}

export async function runAutomationCycle(options: {
  trigger: AutomationRunLog['trigger'];
  requestBaseUrl?: string;
  dryRun?: boolean;
}): Promise<{ log: AutomationRunLog; status: ReturnType<typeof getAutomationStatus> }> {
  ensureDailyCounterCurrent();
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const effectiveBaseUrl = resolveEffectiveBaseUrl(options.requestBaseUrl);
  const domainCheck = validatePublicHttpsBaseUrl(effectiveBaseUrl);

  const remainingDailyQuota = Math.max(
    0,
    state.config.maxDailyUrls - state.dailyCounter.submittedCount,
  );

  // Cooldown guard for real non-dry-run dispatches
  if (!options.dryRun && state.lastRealDispatchAt) {
    const elapsedMs = nowMs - new Date(state.lastRealDispatchAt).getTime();
    if (elapsedMs < MANUAL_DISPATCH_COOLDOWN_MS) {
      const waitMin = Math.max(1, Math.ceil((MANUAL_DISPATCH_COOLDOWN_MS - elapsedMs) / 60000));
      const log: AutomationRunLog = {
        id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
        timestamp: nowIso,
        trigger: options.trigger,
        status: 'blocked_spam_guard',
        channel: 'freshness_only',
        submittedCount: 0,
        urls: [],
        httpStatus: null,
        message: `Spam koruma bekleme süresi aktif. Yeni dış bildirim için ${waitMin} dakika bekleniyor.`,
      };
      pushRunLog(log);
      saveStateNow();
      return { log, status: getAutomationStatus(effectiveBaseUrl) };
    }
  }

  // Daily quota guard
  if (!options.dryRun && remainingDailyQuota <= 0) {
    const log: AutomationRunLog = {
      id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: nowIso,
      trigger: options.trigger,
      status: 'blocked_spam_guard',
      channel: 'freshness_only',
      submittedCount: 0,
      urls: [],
      httpStatus: null,
      message: `Günlük güvenli gönderim sınırı (${state.config.maxDailyUrls} URL) doldu. Yarın otomatik olarak devam edecek.`,
    };
    pushRunLog(log);
    state.lastRunAt = nowIso;
    state.nextScheduledRunAt = new Date(
      nowMs + state.config.intervalHours * 3600 * 1000,
    ).toISOString();
    saveStateNow();
    return { log, status: getAutomationStatus(effectiveBaseUrl) };
  }

  const selection = selectEligiblePathsForSubmission(
    nowMs,
    options.dryRun ? state.config.batchSize : remainingDailyQuota,
  );

  if (selection.selected.length === 0) {
    const log: AutomationRunLog = {
      id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: nowIso,
      trigger: options.dryRun ? 'dry_run' : options.trigger,
      status: 'skipped',
      channel: 'freshness_only',
      submittedCount: 0,
      urls: [],
      httpStatus: null,
      message: state.config.changeOnly
        ? 'Yeni veya güncellenmiş sayfa değişikliği olmadığı için gereksiz ping atılmadı (spam koruması).'
        : `Tüm sayfalar son ${state.config.minUrlCooldownDays} gün içinde zaten bildirildi; tekrar bildirim atlandı.`,
    };
    pushRunLog(log);
    if (!options.dryRun) {
      state.lastRunAt = nowIso;
      state.nextScheduledRunAt = new Date(
        nowMs + state.config.intervalHours * 3600 * 1000,
      ).toISOString();
    }
    saveStateNow();
    return { log, status: getAutomationStatus(effectiveBaseUrl) };
  }

  const fullUrls = selection.selected.map((p) => `${domainCheck.normalized}${p}`);

  // Dry run preview (zero outbound traffic)
  if (options.dryRun) {
    const log: AutomationRunLog = {
      id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: nowIso,
      trigger: 'dry_run',
      status: 'skipped',
      channel: state.config.enableIndexNow ? 'indexnow' : 'freshness_only',
      submittedCount: fullUrls.length,
      urls: fullUrls.slice(0, 10),
      httpStatus: null,
      message: `Önizleme tamamlandı: Gerçek gönderimde ${fullUrls.length} URL (${selection.changedCount} değişiklik) güvenli şekilde IndexNow’a iletilecek.`,
    };
    pushRunLog(log);
    saveStateNow();
    return { log, status: getAutomationStatus(effectiveBaseUrl) };
  }

  // If IndexNow is disabled, only keep sitemap/RSS/llms freshness updated
  if (!state.config.enableIndexNow) {
    const log: AutomationRunLog = {
      id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: nowIso,
      trigger: options.trigger,
      status: 'skipped',
      channel: 'freshness_only',
      submittedCount: 0,
      urls: fullUrls.slice(0, 10),
      httpStatus: null,
      message:
        'IndexNow bildirimleri kapalı; yalnızca sitemap.xml, rss.xml ve llms.txt tazelik sinyalleri güncel tutuldu.',
    };
    pushRunLog(log);
    state.lastRunAt = nowIso;
    state.nextScheduledRunAt = new Date(
      nowMs + state.config.intervalHours * 3600 * 1000,
    ).toISOString();
    saveStateNow();
    return { log, status: getAutomationStatus(effectiveBaseUrl) };
  }

  // Domain safety guard: never submit localhost or temporary preview URLs to public search engines
  if (!domainCheck.valid || domainCheck.isPreviewHost) {
    const log: AutomationRunLog = {
      id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: nowIso,
      trigger: options.trigger,
      status: 'preview_skipped',
      channel: 'indexnow',
      submittedCount: 0,
      urls: fullUrls.slice(0, 5),
      httpStatus: null,
      message:
        domainCheck.reason ||
        'Canlı alan adı bekleniyor: Geçici önizleme/yerel adresler spam koruması gereği IndexNow’a gönderilmedi.',
    };
    pushRunLog(log);
    state.lastRunAt = nowIso;
    state.nextScheduledRunAt = new Date(
      nowMs + state.config.intervalHours * 3600 * 1000,
    ).toISOString();
    saveStateNow();
    return { log, status: getAutomationStatus(effectiveBaseUrl) };
  }

  // Execute real white-hat IndexNow batch submission to official endpoint (hardcoded allowlisted URL)
  try {
    const payload = {
      host: domainCheck.host,
      key: state.indexNowKey,
      keyLocation: `${domainCheck.normalized}/${state.indexNowKey}.txt`,
      urlList: fullUrls,
    };

    const response = await fetch(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'rizeden-seo-automation/1.0',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });

    const isAccepted = response.status === 200 || response.status === 202;

    if (isAccepted) {
      state.dailyCounter.submittedCount += fullUrls.length;
      state.lastRealDispatchAt = nowIso;
      state.lastRunAt = nowIso;
      state.nextScheduledRunAt = new Date(
        nowMs + state.config.intervalHours * 3600 * 1000,
      ).toISOString();

      const submittedSet = new Set(selection.selected);
      state.pendingChangedPaths = state.pendingChangedPaths.filter((p) => !submittedSet.has(p));

      for (const p of selection.selected) {
        const existing = state.urlStates[p];
        state.urlStates[p] = {
          lastHash: existing?.lastHash || hashObject(p),
          lastModifiedAt: existing?.lastModifiedAt || nowIso,
          lastSubmittedAt: nowIso,
          submitCount: (existing?.submitCount || 0) + 1,
        };
      }

      const log: AutomationRunLog = {
        id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
        timestamp: nowIso,
        trigger: options.trigger,
        status: 'success',
        channel: 'indexnow',
        submittedCount: fullUrls.length,
        urls: fullUrls.slice(0, 10),
        httpStatus: response.status,
        message: `${fullUrls.length} URL IndexNow üzerinden Bing, Yandex, DuckDuckGo ve ChatGPT arama dizinine güvenli biçimde bildirildi.`,
      };
      pushRunLog(log);
      saveStateNow();
      return { log, status: getAutomationStatus(effectiveBaseUrl) };
    }

    const log: AutomationRunLog = {
      id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: nowIso,
      trigger: options.trigger,
      status: 'error',
      channel: 'indexnow',
      submittedCount: 0,
      urls: fullUrls.slice(0, 5),
      httpStatus: response.status,
      message: `IndexNow HTTP ${response.status} yanıtı döndü. Alan adının canlı yayında ve /${state.indexNowKey}.txt dosyasının erişilebilir olduğundan emin olun.`,
    };
    pushRunLog(log);
    state.lastRunAt = nowIso;
    saveStateNow();
    return { log, status: getAutomationStatus(effectiveBaseUrl) };
  } catch (err) {
    const log: AutomationRunLog = {
      id: `${nowMs}-${crypto.randomBytes(2).toString('hex')}`,
      timestamp: nowIso,
      trigger: options.trigger,
      status: 'error',
      channel: 'indexnow',
      submittedCount: 0,
      urls: fullUrls.slice(0, 5),
      httpStatus: null,
      message: `IndexNow bağlantısı kurulamadı: ${err instanceof Error ? err.message : 'Ağ hatası'}.`,
    };
    pushRunLog(log);
    state.lastRunAt = nowIso;
    saveStateNow();
    return { log, status: getAutomationStatus(effectiveBaseUrl) };
  }
}

export function syncCatalogSnapshot(
  rawProducts: unknown[],
  rawCategories: unknown[],
  requestBaseUrl?: string,
): {
  syncedCount: number;
  changedUrlsCount: number;
  changedPaths: string[];
  queuedAutoDispatch: boolean;
} {
  const nowIso = new Date().toISOString();
  const cleanedProducts: SeoCatalogProductSnapshot[] = [];

  for (const item of rawProducts.slice(0, 500)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const id = String(obj.id || '').trim().slice(0, 120);
    const title = String(obj.title || '').trim().slice(0, 160);
    if (!id || !title) continue;

    cleanedProducts.push({
      id,
      title,
      category: String(obj.category || 'Yöresel Ürünler').trim().slice(0, 80),
      sku: String(obj.sku || '').trim().slice(0, 40),
      price: Number.isFinite(Number(obj.price)) ? Math.max(0, Math.round(Number(obj.price))) : 0,
      stock: Number.isFinite(Number(obj.stock)) ? Math.max(0, Math.round(Number(obj.stock))) : 0,
      description: String(obj.description || '').trim().slice(0, 1500),
      material: String(obj.material || '').trim().slice(0, 200),
      dimensions: String(obj.dimensions || '').trim().slice(0, 120),
      imageUrl: String(obj.imageUrl || '').trim().slice(0, 300),
      badge: obj.badge ? String(obj.badge).trim().slice(0, 40) : undefined,
      variants: Array.isArray(obj.variants)
        ? obj.variants
            .map((v) => String(v || '').trim().slice(0, 60))
            .filter(Boolean)
            .slice(0, 8)
        : ['Standart'],
      active: Boolean(obj.active),
      featured: Boolean(obj.featured),
    });
  }

  const cleanedCategories = Array.from(
    new Set(
      rawCategories
        .map((c) => String(c || '').trim().slice(0, 80))
        .filter((c) => c.length > 0 && c !== 'Tümü'),
    ),
  ).slice(0, 40);

  if (cleanedProducts.length === 0) {
    return { syncedCount: 0, changedUrlsCount: 0, changedPaths: [], queuedAutoDispatch: false };
  }

  const changedPaths: string[] = [];
  const changedCategories = new Set<string>();

  for (const p of cleanedProducts) {
    if (!p.active) continue;
    const pPath = `/urun/${encodeURIComponent(p.id)}`;
    const nextHash = hashObject({
      title: p.title,
      category: p.category,
      price: p.price,
      stock: p.stock > 0 ? 'in_stock' : 'out_of_stock',
      description: p.description,
      imageUrl: p.imageUrl,
      badge: p.badge || '',
      dimensions: p.dimensions,
    });
    const prev = state.urlStates[pPath];
    if (!prev || prev.lastHash !== nextHash) {
      state.urlStates[pPath] = {
        lastHash: nextHash,
        lastModifiedAt: nowIso,
        lastSubmittedAt: prev?.lastSubmittedAt || null,
        submitCount: prev?.submitCount || 0,
      };
      changedPaths.push(pPath);
      changedCategories.add(p.category);
    }
  }

  if (changedPaths.length > 0) {
    // Also mark storefront root, catalog page, and affected categories genuinely updated
    const structuralPaths = [
      '/',
      '/urunler',
      ...Array.from(changedCategories).map((c) => `/urunler?kategori=${encodeURIComponent(c)}`),
    ];
    for (const sp of structuralPaths) {
      const prev = state.urlStates[sp];
      state.urlStates[sp] = {
        lastHash: hashObject(`${sp}:${nowIso}:${changedPaths.length}`),
        lastModifiedAt: nowIso,
        lastSubmittedAt: prev?.lastSubmittedAt || null,
        submitCount: prev?.submitCount || 0,
      };
    }

    const queueSet = new Set(state.pendingChangedPaths);
    for (const cp of [...changedPaths, ...structuralPaths]) {
      queueSet.add(cp);
    }
    state.pendingChangedPaths = Array.from(queueSet).slice(0, 120);
  }

  state.catalogProducts = cleanedProducts;
  if (cleanedCategories.length > 0) {
    state.catalogCategories = cleanedCategories;
  }
  state.catalogSyncedAt = nowIso;
  scheduleSave();

  let queuedAutoDispatch = false;
  if (
    changedPaths.length > 0 &&
    state.config.enabled &&
    state.config.enableIndexNow &&
    state.config.autoNotifyOnProductChange
  ) {
    queuedAutoDispatch = true;
    if (changeDebounceTimer) {
      clearTimeout(changeDebounceTimer);
    }
    const baseForDispatch = resolveEffectiveBaseUrl(requestBaseUrl);
    changeDebounceTimer = setTimeout(() => {
      changeDebounceTimer = null;
      void runAutomationCycle({
        trigger: 'catalog_change',
        requestBaseUrl: baseForDispatch,
      });
    }, CHANGE_DEBOUNCE_MS);
  }

  return {
    syncedCount: cleanedProducts.length,
    changedUrlsCount: changedPaths.length,
    changedPaths: changedPaths.slice(0, 15),
    queuedAutoDispatch,
  };
}

export function updateAutomationConfig(
  input: Record<string, unknown>,
  requestBaseUrl?: string,
): ReturnType<typeof getAutomationStatus> {
  const requestedPreset =
    typeof input.preset === 'string' && input.preset in AUTOMATION_PRESETS
      ? (input.preset as AutomationPreset)
      : state.config.preset;

  const presetChanged = requestedPreset !== state.config.preset && input.applyPresetDefaults === true;
  const presetDefaults = AUTOMATION_PRESETS[requestedPreset];

  const nextPreferred =
    typeof input.preferredBaseUrl === 'string'
      ? input.preferredBaseUrl.trim().replace(/\/+$/, '').slice(0, 180)
      : state.config.preferredBaseUrl;

  // Validate preferredBaseUrl if non-empty (must be https://)
  let cleanPreferred = state.config.preferredBaseUrl;
  if (nextPreferred === '') {
    cleanPreferred = '';
  } else {
    const check = validatePublicHttpsBaseUrl(nextPreferred);
    if (check.valid && !check.isPreviewHost) {
      cleanPreferred = check.normalized;
    } else if (/^https:\/\//i.test(nextPreferred)) {
      try {
        cleanPreferred = new URL(nextPreferred).origin;
      } catch {
        // Keep previous
      }
    }
  }

  state.config = {
    enabled: typeof input.enabled === 'boolean' ? input.enabled : state.config.enabled,
    preset: requestedPreset,
    enableIndexNow:
      typeof input.enableIndexNow === 'boolean' ? input.enableIndexNow : state.config.enableIndexNow,
    enableRssFeed:
      typeof input.enableRssFeed === 'boolean' ? input.enableRssFeed : state.config.enableRssFeed,
    changeOnly: presetChanged
      ? presetDefaults.changeOnly
      : typeof input.changeOnly === 'boolean'
        ? input.changeOnly
        : state.config.changeOnly,
    autoNotifyOnProductChange:
      typeof input.autoNotifyOnProductChange === 'boolean'
        ? input.autoNotifyOnProductChange
        : state.config.autoNotifyOnProductChange,
    intervalHours: presetChanged
      ? presetDefaults.intervalHours
      : clampInt(input.intervalHours, 24, 336, state.config.intervalHours),
    maxDailyUrls: presetChanged
      ? presetDefaults.maxDailyUrls
      : clampInt(input.maxDailyUrls, 5, 50, state.config.maxDailyUrls),
    batchSize: presetChanged
      ? presetDefaults.batchSize
      : clampInt(input.batchSize, 5, 25, state.config.batchSize),
    minUrlCooldownDays: presetChanged
      ? presetDefaults.minUrlCooldownDays
      : clampInt(input.minUrlCooldownDays, 3, 30, state.config.minUrlCooldownDays),
    preferredBaseUrl: cleanPreferred,
  };

  if (state.config.enabled) {
    const baseTime = state.lastRunAt ? new Date(state.lastRunAt).getTime() : Date.now();
    state.nextScheduledRunAt = new Date(
      Math.max(Date.now() + 60_000, baseTime + state.config.intervalHours * 3600 * 1000),
    ).toISOString();
  } else {
    state.nextScheduledRunAt = null;
  }

  saveStateNow();
  return getAutomationStatus(requestBaseUrl);
}

export function getAutomationStatus(requestBaseUrl?: string) {
  ensureDailyCounterCurrent();
  const nowMs = Date.now();
  const effectiveBaseUrl = resolveEffectiveBaseUrl(requestBaseUrl);
  const domainCheck = validatePublicHttpsBaseUrl(effectiveBaseUrl);
  const catalog = getLiveSeoCatalog();
  const totalIndexableUrls = buildAllIndexablePaths().length;

  let manualCooldownRemainingMin = 0;
  if (state.lastRealDispatchAt) {
    const elapsed = nowMs - new Date(state.lastRealDispatchAt).getTime();
    if (elapsed < MANUAL_DISPATCH_COOLDOWN_MS) {
      manualCooldownRemainingMin = Math.max(
        1,
        Math.ceil((MANUAL_DISPATCH_COOLDOWN_MS - elapsed) / 60000),
      );
    }
  }

  const submittedUrlsCount = Object.values(state.urlStates).filter(
    (u) => Boolean(u.lastSubmittedAt),
  ).length;

  // Anti-spam safety grade calculation
  let safetyLevel: 'safe' | 'caution' = 'safe';
  if (state.config.maxDailyUrls > 35 || state.config.minUrlCooldownDays < 3) {
    safetyLevel = 'caution';
  }

  return {
    config: state.config,
    presets: AUTOMATION_PRESETS,
    indexNowKey: state.indexNowKey,
    indexNowKeyUrl: `${domainCheck.normalized}/${state.indexNowKey}.txt`,
    rssFeedUrl: `${domainCheck.normalized}/rss.xml`,
    effectiveBaseUrl: domainCheck.normalized,
    domainStatus: {
      validForLiveSubmit: domainCheck.valid && !domainCheck.isPreviewHost,
      isPreviewHost: domainCheck.isPreviewHost,
      host: domainCheck.host,
      reason: domainCheck.reason || null,
    },
    spamGuard: {
      safetyLevel,
      dailySubmitted: state.dailyCounter.submittedCount,
      dailyQuota: state.config.maxDailyUrls,
      dailyRemaining: Math.max(0, state.config.maxDailyUrls - state.dailyCounter.submittedCount),
      manualCooldownRemainingMin,
      minUrlCooldownDays: state.config.minUrlCooldownDays,
      changeDebounceMinutes: Math.round(CHANGE_DEBOUNCE_MS / 60000),
      minScheduledIntervalHours: 24,
    },
    catalogSync: {
      isSyncedFromFirestore: catalog.isSyncedFromFirestore,
      syncedAt: catalog.catalogSyncedAt,
      activeProductCount: catalog.activeProducts.length,
      totalIndexableUrls,
      submittedUrlsCount,
      pendingChangedCount: state.pendingChangedPaths.length,
      pendingChangedSample: state.pendingChangedPaths.slice(0, 8),
    },
    schedule: {
      lastRunAt: state.lastRunAt,
      lastRealDispatchAt: state.lastRealDispatchAt,
      nextScheduledRunAt: state.config.enabled ? state.nextScheduledRunAt : null,
    },
    history: state.history.slice(0, 30),
  };
}

export function startSeoAutomationScheduler(): void {
  if (schedulerInterval) return;
  // Lightweight check every 15 minutes; actual runs obey intervalHours (>= 24h) + daily quotas
  schedulerInterval = setInterval(() => {
    if (!state.config.enabled) return;
    if (!state.nextScheduledRunAt) return;
    const dueAt = new Date(state.nextScheduledRunAt).getTime();
    if (Number.isNaN(dueAt) || Date.now() < dueAt) return;
    void runAutomationCycle({ trigger: 'scheduled' });
  }, 15 * 60 * 1000);
}
