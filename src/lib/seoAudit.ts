import type { CategoryRecord, Product } from '../types';
import { SEED_PRODUCTS } from '../data/seedCatalog';

export type BotGroup = 'google' | 'ai' | 'search';

export interface BotVisitEvent {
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

export interface BotSessionRecord {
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

export interface BotSummaryRecord {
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

export interface TechnicalCheckItem {
  id: string;
  category: 'meta' | 'crawl' | 'schema' | 'ai' | 'social';
  title: string;
  status: 'pass' | 'warn' | 'fail';
  summary: string;
  detail: string;
  recommendation?: string;
}

export interface SiteAuditSummary {
  baseUrl: string;
  environment: 'production' | 'development';
  appUrlConfigured: boolean;
  isHttps: boolean;
  meta: {
    title: string;
    titleLength: number;
    description: string;
    descriptionLength: number;
    canonical: string;
    robots: string;
    ogImage: string;
    twitterCard: string;
    geoRegion: string;
    geoPlace: string;
  };
  schemaTypes: string[];
  dynamicSchemaTypes: string[];
  endpoints: {
    robotsTxt: string;
    sitemapXml: string;
    rssXml?: string;
    llmsTxt: string;
    llmsFullTxt: string;
  };
  sitemapUrlCount: number;
  seedActiveProductCount: number;
  privateRoutes: string[];
  technicalChecks: TechnicalCheckItem[];
}

export interface BotOverviewSummary {
  onlineTotal: number;
  onlineGoogleCount: number;
  onlineAiCount: number;
  onlineSearchCount: number;
  trackedBotCount: number;
  seenBotCount: number;
  totalEvents: number;
  totalSessions: number;
  totalGoogleHits: number;
  totalAiHits: number;
  totalSearchHits: number;
  lastBotVisitAt: string | null;
  lastBotName: string | null;
}

export type AutomationPreset = 'conservative' | 'balanced' | 'active_catalog';

export interface AutomationPresetMeta {
  label: string;
  badge: string;
  description: string;
  intervalHours: number;
  maxDailyUrls: number;
  batchSize: number;
  minUrlCooldownDays: number;
  changeOnly: boolean;
}

export interface SeoAutomationConfig {
  enabled: boolean;
  preset: AutomationPreset;
  enableIndexNow: boolean;
  enableRssFeed: boolean;
  changeOnly: boolean;
  autoNotifyOnProductChange: boolean;
  intervalHours: number;
  maxDailyUrls: number;
  batchSize: number;
  minUrlCooldownDays: number;
  preferredBaseUrl: string;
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

export interface SeoAutomationStatus {
  config: SeoAutomationConfig;
  presets: Record<AutomationPreset, AutomationPresetMeta>;
  indexNowKey: string;
  indexNowKeyUrl: string;
  rssFeedUrl: string;
  effectiveBaseUrl: string;
  domainStatus: {
    validForLiveSubmit: boolean;
    isPreviewHost: boolean;
    host: string;
    reason: string | null;
  };
  spamGuard: {
    safetyLevel: 'safe' | 'caution';
    dailySubmitted: number;
    dailyQuota: number;
    dailyRemaining: number;
    manualCooldownRemainingMin: number;
    minUrlCooldownDays: number;
    changeDebounceMinutes: number;
    minScheduledIntervalHours: number;
  };
  catalogSync: {
    isSyncedFromFirestore: boolean;
    syncedAt: string | null;
    activeProductCount: number;
    totalIndexableUrls: number;
    submittedUrlsCount: number;
    pendingChangedCount: number;
    pendingChangedSample: string[];
  };
  schedule: {
    lastRunAt: string | null;
    lastRealDispatchAt: string | null;
    nextScheduledRunAt: string | null;
  };
  history: AutomationRunLog[];
}

export interface ServerSeoStatusResponse {
  generatedAt: string;
  telemetryStartedAt: string;
  onlineWindowMinutes: number;
  sessionGapMinutes: number;
  siteAudit: SiteAuditSummary;
  botOverview: BotOverviewSummary;
  bots: BotSummaryRecord[];
  sessions: BotSessionRecord[];
  recentEvents: BotVisitEvent[];
  automation?: SeoAutomationStatus;
}

export type SeoSeverity = 'critical' | 'warn' | 'info';

export interface SeoAlertItem {
  id: string;
  severity: SeoSeverity;
  scope: 'teknik' | 'katalog' | 'bot' | 'icerik';
  title: string;
  summary: string;
  recommendation: string;
}

export interface ProductSeoIssueItem {
  product: Product;
  severity: SeoSeverity;
  reasons: string[];
}

export interface CatalogSeoAuditReport {
  score: number;
  scoreLabel: 'Mükemmel' | 'İyi' | 'İyileştirme Gerekli' | 'Kritik';
  scoreTone: 'good' | 'warn' | 'bad';
  criticalCount: number;
  warningCount: number;
  infoCount: number;
  passedTechCount: number;
  totalTechCount: number;
  alerts: SeoAlertItem[];
  productIssues: ProductSeoIssueItem[];
  stats: {
    activeProductCount: number;
    draftProductCount: number;
    outOfStockActiveCount: number;
    missingImageCount: number;
    shortDescriptionCount: number;
    titleLengthIssueCount: number;
    duplicateTitleCount: number;
    duplicateSkuCount: number;
    multiImageProductCount: number;
    customFirestoreOnlyCount: number;
    emptyCategoryCount: number;
    missingCategorySubtitleCount: number;
  };
}

const GENERIC_IMAGE_NAME_RE = /(?:^|\/)(?:img[_-]?\d+|dsc[_-]?\d+|screenshot|image\d*|photo\d*|whatsapp|untitled)/i;

const SEED_PRODUCT_IDS = new Set(SEED_PRODUCTS.map((p) => p.id));

export function runCatalogSeoAudit(
  products: Product[],
  categories: CategoryRecord[],
  serverStatus: ServerSeoStatusResponse | null,
): CatalogSeoAuditReport {
  const activeProducts = products.filter((p) => p.active);
  const draftProducts = products.filter((p) => !p.active);

  const titleCounts = new Map<string, number>();
  const skuCounts = new Map<string, number>();
  for (const p of products) {
    const tKey = p.title.trim().toLowerCase();
    if (tKey) titleCounts.set(tKey, (titleCounts.get(tKey) || 0) + 1);
    const sKey = p.sku.trim().toLowerCase();
    if (sKey) skuCounts.set(sKey, (skuCounts.get(sKey) || 0) + 1);
  }

  let missingImageCount = 0;
  let shortDescriptionCount = 0;
  let titleLengthIssueCount = 0;
  let outOfStockActiveCount = 0;
  let duplicateTitleCount = 0;
  let duplicateSkuCount = 0;
  let multiImageProductCount = 0;
  let customFirestoreOnlyCount = 0;

  const productIssues: ProductSeoIssueItem[] = [];

  for (const p of products) {
    const reasons: string[] = [];
    let severity: SeoSeverity | null = null;

    const bump = (next: SeoSeverity) => {
      if (!severity) {
        severity = next;
        return;
      }
      if (next === 'critical') severity = 'critical';
      else if (next === 'warn' && severity === 'info') severity = 'warn';
    };

    const primaryImg = (p.imageUrl || p.imageUrls?.[0] || '').trim();
    const galleryCount = (p.imageUrls || []).filter((u) => u && u.trim()).length;
    if (galleryCount >= 2) {
      multiImageProductCount += 1;
    }

    if (!primaryImg) {
      missingImageCount += 1;
      reasons.push('Kapak görseli eksik (Google Görseller ve Product şeması etkilenir)');
      bump('critical');
    } else if (GENERIC_IMAGE_NAME_RE.test(primaryImg)) {
      reasons.push('Görsel dosya adı jenerik (anahtar kelime içeren adlandırma önerilir)');
      bump('info');
    }

    const titleLen = p.title.trim().length;
    if (titleLen < 12) {
      titleLengthIssueCount += 1;
      reasons.push(`Ürün başlığı çok kısa (${titleLen} karakter)`);
      bump('warn');
    } else if (titleLen > 70) {
      titleLengthIssueCount += 1;
      reasons.push(`Ürün başlığı arama sonuçlarında kesilebilir (${titleLen} karakter)`);
      bump('warn');
    }

    const descLen = p.description.trim().length;
    if (descLen < 60) {
      shortDescriptionCount += 1;
      reasons.push(`Açıklama çok kısa (${descLen} karakter; en az 80–160 karakter önerilir)`);
      bump('warn');
    }

    const tKey = p.title.trim().toLowerCase();
    if ((titleCounts.get(tKey) || 0) > 1) {
      duplicateTitleCount += 1;
      reasons.push('Aynı başlığa sahip başka bir ürün var (kopya içerik riski)');
      bump('critical');
    }

    const sKey = p.sku.trim().toLowerCase();
    if (sKey && (skuCounts.get(sKey) || 0) > 1) {
      duplicateSkuCount += 1;
      reasons.push('Tekrar eden SKU kodu tespit edildi');
      bump('critical');
    }

    if (p.active && p.stock <= 0) {
      outOfStockActiveCount += 1;
      reasons.push('Aktif ürün stokta yok (Schema.org OutOfStock olarak işaretlenir)');
      bump('warn');
    }

    if (p.active && !SEED_PRODUCT_IDS.has(p.id)) {
      customFirestoreOnlyCount += 1;
    }

    if (reasons.length > 0 && severity) {
      productIssues.push({ product: p, severity, reasons });
    }
  }

  const severityOrder: Record<SeoSeverity, number> = { critical: 0, warn: 1, info: 2 };
  productIssues.sort((a, b) => {
    const diff = severityOrder[a.severity] - severityOrder[b.severity];
    if (diff !== 0) return diff;
    return a.product.title.localeCompare(b.product.title, 'tr');
  });

  // Category audit
  let emptyCategoryCount = 0;
  let missingCategorySubtitleCount = 0;
  for (const cat of categories) {
    const activeInCat = activeProducts.filter((p) => p.category === cat.name).length;
    if (activeInCat === 0) emptyCategoryCount += 1;
    if (!cat.subtitle || cat.subtitle.trim().length < 15) {
      missingCategorySubtitleCount += 1;
    }
  }

  // Build combined actionable alerts
  const alerts: SeoAlertItem[] = [];

  if (serverStatus) {
    for (const check of serverStatus.siteAudit.technicalChecks) {
      if (check.status === 'fail' || check.status === 'warn') {
        alerts.push({
          id: `tech-${check.id}`,
          severity: check.status === 'fail' ? 'critical' : 'warn',
          scope: 'teknik',
          title: check.title,
          summary: check.summary,
          recommendation: check.recommendation || check.detail,
        });
      }
    }

    const has4xx5xxBotErrors = serverStatus.recentEvents.filter((e) => e.statusCode >= 400);
    if (has4xx5xxBotErrors.length > 0) {
      alerts.push({
        id: 'bot-http-errors',
        severity: 'critical',
        scope: 'bot',
        title: `Bot Taramalarında ${has4xx5xxBotErrors.length} HTTP Hata Yanıtı`,
        summary: `Arama/AI botları son isteklerde 4xx veya 5xx yanıtı aldı (ör. ${has4xx5xxBotErrors[0].path} -> ${has4xx5xxBotErrors[0].statusCode}).`,
        recommendation: 'Kırık bağlantıları düzeltin veya kaldırılan ürün URL’lerini ilgili kategoriye yönlendirin.',
      });
    }
  }

  if (missingImageCount > 0) {
    alerts.push({
      id: 'cat-missing-images',
      severity: 'critical',
      scope: 'katalog',
      title: `${missingImageCount} Üründe Kapak Görseli Eksik`,
      summary: 'Görselsiz ürünler Google Alışveriş, Görseller ve Rich Snippets sonuçlarında görünürlük kaybeder.',
      recommendation: 'Aşağıdaki ürün SEO listesinden ilgili ürünleri açıp en az bir yüksek kaliteli ürün görseli ekleyin.',
    });
  }

  if (duplicateTitleCount > 0 || duplicateSkuCount > 0) {
    alerts.push({
      id: 'cat-duplicates',
      severity: 'critical',
      scope: 'katalog',
      title: 'Kopya Ürün Başlığı veya SKU Tespit Edildi',
      summary: `${duplicateTitleCount} kopya başlık, ${duplicateSkuCount} kopya SKU kaydı bulundu.`,
      recommendation: 'Her ürün için benzersiz başlık ve SKU belirleyerek arama motoru indeks çakışmasını önleyin.',
    });
  }

  if (shortDescriptionCount > 0) {
    alerts.push({
      id: 'cat-short-desc',
      severity: 'warn',
      scope: 'icerik',
      title: `${shortDescriptionCount} Ürünün Açıklaması SEO İçin Kısa`,
      summary: '60 karakterin altındaki açıklamalar Google ve yapay zeka asistanlarına yeterli ürün bağlamı sunmaz.',
      recommendation: 'Ürün açıklamalarına yöre, gramaj, üretim yöntemi ve kullanım önerisi içeren özgün metinler ekleyin.',
    });
  }

  if (outOfStockActiveCount > 0) {
    alerts.push({
      id: 'cat-oos',
      severity: 'warn',
      scope: 'katalog',
      title: `${outOfStockActiveCount} Aktif Ürün Stokta Görünmüyor`,
      summary: 'Tükenen ürünler yayında kaldığında kullanıcı hemen çıkma oranı yükselir ve şema "OutOfStock" sinyali gönderir.',
      recommendation: 'Stok yenilenecekse adet girin; sezon dışıysa ürünü geçici olarak taslak/pasif duruma alın.',
    });
  }

  const isSitemapSyncedLive = Boolean(serverStatus?.automation?.catalogSync.isSyncedFromFirestore);
  if (customFirestoreOnlyCount > 0 && !isSitemapSyncedLive) {
    alerts.push({
      id: 'cat-sitemap-sync',
      severity: 'warn',
      scope: 'teknik',
      title: `${customFirestoreOnlyCount} Yeni Eklenen Ürün Statik Sitemap Kapsamı Dışında`,
      summary: '/sitemap.xml, /rss.xml ve /llms.txt henüz canlı veritabanı kataloğuyla eşitlenmedi.',
      recommendation:
        'Bot Davet Otomasyonu bölümündeki "Kataloğu Sitemap & RSS ile Eşitle" butonunu kullanarak tüm yeni ürünleri anında dahil edin.',
    });
  }

  if (emptyCategoryCount > 0) {
    alerts.push({
      id: 'cat-empty-categories',
      severity: 'info',
      scope: 'katalog',
      title: `${emptyCategoryCount} Kategoride Aktif Ürün Bulunmuyor`,
      summary: 'İçeriği boş kategori sayfaları tarama bütçesini zayıflatabilir (Thin Content).',
      recommendation: 'Boş kategorilere ürün ekleyin veya kullanılmıyorsa kategoriyi kaldırın.',
    });
  }

  if (missingCategorySubtitleCount > 0) {
    alerts.push({
      id: 'cat-missing-subtitles',
      severity: 'info',
      scope: 'icerik',
      title: `${missingCategorySubtitleCount} Kategorinin Açıklama Alt Başlığı Eksik/Kısa`,
      summary: 'Kategori açıklamaları Google’ın koleksiyon sayfalarını doğru anahtar kelimelerle eşleştirmesine yardımcı olur.',
      recommendation: 'Kategoriler sekmesinden açıklayıcı, Rize yöresel anahtar kelimeli kısa tanıtımlar ekleyin.',
    });
  }

  if (draftProducts.length > 0) {
    alerts.push({
      id: 'cat-drafts',
      severity: 'info',
      scope: 'katalog',
      title: `${draftProducts.length} Ürün Pasif / Taslak Durumunda`,
      summary: 'Taslak ürünler mağaza vitrininde ve arama sonuçlarında listelenmez.',
      recommendation: 'Satışa hazır olan ürünleri aktif ederek indekslenen ürün sayınızı artırabilirsiniz.',
    });
  }

  alerts.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  // Weighted SEO score calculation (0–100)
  const techChecks = serverStatus?.siteAudit.technicalChecks || [];
  const passedTechCount = techChecks.filter((c) => c.status === 'pass').length;
  const totalTechCount = techChecks.length;

  let score = 100;
  for (const check of techChecks) {
    if (check.status === 'fail') score -= 12;
    else if (check.status === 'warn') score -= 4;
  }

  score -= Math.min(20, missingImageCount * 6);
  score -= Math.min(15, (duplicateTitleCount + duplicateSkuCount) * 5);
  score -= Math.min(10, Math.ceil(shortDescriptionCount * 1.5));
  score -= Math.min(8, outOfStockActiveCount * 2);
  score -= Math.min(6, customFirestoreOnlyCount > 0 && !isSitemapSyncedLive ? 4 : 0);
  score -= Math.min(4, emptyCategoryCount * 2);

  score = Math.max(0, Math.min(100, Math.round(score)));

  let scoreLabel: CatalogSeoAuditReport['scoreLabel'] = 'Mükemmel';
  let scoreTone: CatalogSeoAuditReport['scoreTone'] = 'good';
  if (score < 55) {
    scoreLabel = 'Kritik';
    scoreTone = 'bad';
  } else if (score < 75) {
    scoreLabel = 'İyileştirme Gerekli';
    scoreTone = 'warn';
  } else if (score < 90) {
    scoreLabel = 'İyi';
    scoreTone = 'good';
  }

  return {
    score,
    scoreLabel,
    scoreTone,
    criticalCount: alerts.filter((a) => a.severity === 'critical').length,
    warningCount: alerts.filter((a) => a.severity === 'warn').length,
    infoCount: alerts.filter((a) => a.severity === 'info').length,
    passedTechCount,
    totalTechCount,
    alerts,
    productIssues,
    stats: {
      activeProductCount: activeProducts.length,
      draftProductCount: draftProducts.length,
      outOfStockActiveCount,
      missingImageCount,
      shortDescriptionCount,
      titleLengthIssueCount,
      duplicateTitleCount,
      duplicateSkuCount,
      multiImageProductCount,
      customFirestoreOnlyCount,
      emptyCategoryCount,
      missingCategorySubtitleCount,
    },
  };
}

export function formatDateTimeTR(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatRelativeTimeTR(iso: string | null): string {
  if (!iso) return 'Henüz yok';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const diffSec = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000));
  if (diffSec < 15) return 'Az önce';
  if (diffSec < 60) return `${diffSec} sn önce`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHour = Math.round(diffMin / 60);
  if (diffHour < 24) return `${diffHour} sa önce`;
  const diffDay = Math.round(diffHour / 24);
  return `${diffDay} gün önce`;
}

export function formatDurationTR(seconds: number): string {
  if (seconds <= 0) return '< 1 sn';
  if (seconds < 60) return `${seconds} sn`;
  const mins = Math.floor(seconds / 60);
  const remSec = seconds % 60;
  if (mins < 60) {
    return remSec > 0 ? `${mins} dk ${remSec} sn` : `${mins} dk`;
  }
  const hours = Math.floor(mins / 60);
  const remMin = mins % 60;
  return remMin > 0 ? `${hours} sa ${remMin} dk` : `${hours} sa`;
}
