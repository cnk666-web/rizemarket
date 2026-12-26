import { useEffect, useState } from 'react';
import { type User } from '../lib/authClient';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  KeyRound,
  Loader2,
  Play,
  RefreshCw,
  Rss,
  Send,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { CategoryRecord, Product } from '../types';
import {
  type AutomationPreset,
  type AutomationRunLog,
  formatDateTimeTR,
  formatRelativeTimeTR,
  type SeoAutomationStatus,
} from '../lib/seoAudit';

interface AdminSeoAutomationCardProps {
  user: User;
  products: Product[];
  categories: CategoryRecord[];
  automation: SeoAutomationStatus;
  onUpdated: () => Promise<void>;
}

const PRESET_ORDER: AutomationPreset[] = ['conservative', 'balanced', 'active_catalog'];

const TRIGGER_LABELS: Record<AutomationRunLog['trigger'], string> = {
  scheduled: 'Planlı Görev',
  manual: 'Manuel Tetik',
  catalog_change: 'Ürün Değişikliği',
  dry_run: 'Önizleme Testi',
};

const STATUS_META: Record<
  AutomationRunLog['status'],
  { label: string; badgeClass: string }
> = {
  success: {
    label: 'Gönderildi',
    badgeClass: 'bg-[#F0FDF4] text-[#16A34A]',
  },
  skipped: {
    label: 'Atlandı',
    badgeClass: 'bg-[#F1F5F9] text-[#475569]',
  },
  blocked_spam_guard: {
    label: 'Spam Koruması',
    badgeClass: 'bg-[#FFF7ED] text-[#EA580C]',
  },
  preview_skipped: {
    label: 'Canlı Domain Bekliyor',
    badgeClass: 'bg-[#FFF7ED] text-[#EA580C]',
  },
  error: {
    label: 'Hata',
    badgeClass: 'bg-[#FEF2F2] text-[#8C2F2F]',
  },
};

export function AdminSeoAutomationCard({
  user,
  products,
  categories,
  automation,
  onUpdated,
}: AdminSeoAutomationCardProps) {
  const [savingConfig, setSavingConfig] = useState(false);
  const [runningCycle, setRunningCycle] = useState<'dry' | 'real' | null>(null);
  const [syncingCatalog, setSyncingCatalog] = useState(false);
  const [rotatingKey, setRotatingKey] = useState(false);
  const [preferredDomainDraft, setPreferredDomainDraft] = useState(
    automation.config.preferredBaseUrl || '',
  );
  const [statusMessage, setStatusMessage] = useState('');
  const [statusTone, setStatusTone] = useState<'success' | 'warn' | 'error'>('success');

  useEffect(() => {
    setPreferredDomainDraft(automation.config.preferredBaseUrl || '');
  }, [automation.config.preferredBaseUrl]);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(''), 6000);
    return () => clearTimeout(t);
  }, [statusMessage]);

  async function saveConfigPatch(patch: Record<string, unknown>, successText: string) {
    setSavingConfig(true);
    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/admin/seo-automation/config', {
        method: 'PUT',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify(patch),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Otomasyon ayarları kaydedilemedi.');
      }
      setStatusTone('success');
      setStatusMessage(successText);
      await onUpdated();
    } catch (err) {
      setStatusTone('error');
      setStatusMessage(err instanceof Error ? err.message : 'Ayarlar güncellenemedi.');
    } finally {
      setSavingConfig(false);
    }
  }

  async function handleRunCycle(dryRun: boolean) {
    setRunningCycle(dryRun ? 'dry' : 'real');
    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/admin/seo-automation/run', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({ dryRun }),
      });
      const data = (await res.json()) as {
        log?: AutomationRunLog;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Otomasyon çalıştırılamadı.');
      }
      const log = data.log;
      if (log) {
        setStatusTone(
          log.status === 'success'
            ? 'success'
            : log.status === 'error'
              ? 'error'
              : 'warn',
        );
        setStatusMessage(log.message);
      }
      await onUpdated();
    } catch (err) {
      setStatusTone('error');
      setStatusMessage(err instanceof Error ? err.message : 'İşlem başarısız oldu.');
    } finally {
      setRunningCycle(null);
    }
  }

  async function handleSyncCatalog() {
    setSyncingCatalog(true);
    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/admin/seo-automation/sync-catalog', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          products: products.map((p) => ({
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
            variants: p.variants,
            active: p.active,
            featured: p.featured,
          })),
          categories: categories.map((c) => c.name),
        }),
      });
      const data = (await res.json()) as {
        syncedCount?: number;
        changedUrlsCount?: number;
        queuedAutoDispatch?: boolean;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error || 'Katalog eşitlenemedi.');
      }
      setStatusTone('success');
      setStatusMessage(
        `${data.syncedCount ?? products.length} ürün Sitemap, RSS ve llms.txt ile eşitlendi (${
          data.changedUrlsCount ?? 0
        } yeni/güncel sayfa tespit edildi${
          data.queuedAutoDispatch ? '; 2 dk sonra toplu güvenli bildirim sıraya alındı' : ''
        }).`,
      );
      await onUpdated();
    } catch (err) {
      setStatusTone('error');
      setStatusMessage(err instanceof Error ? err.message : 'Eşitleme hatası.');
    } finally {
      setSyncingCatalog(false);
    }
  }

  async function handleRotateKey() {
    setRotatingKey(true);
    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = { 'X-Requested-With': 'fetch' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/admin/seo-automation/rotate-key', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Doğrulama anahtarı yenilenemedi.');
      }
      setStatusTone('success');
      setStatusMessage('Yeni IndexNow doğrulama anahtarı oluşturuldu ve yayına alındı.');
      await onUpdated();
    } catch (err) {
      setStatusTone('error');
      setStatusMessage(err instanceof Error ? err.message : 'Anahtar yenilenemedi.');
    } finally {
      setRotatingKey(false);
    }
  }

  const { config, spamGuard, catalogSync, domainStatus, schedule, history, presets } = automation;

  return (
    <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden">
      {/* Section Header */}
      <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <Zap className="w-4 h-4 text-[#EA580C]" />
            <h2 className="text-sm font-semibold text-[#0F172A]">
              Bot Davet & İndeksleme Otomasyonu
            </h2>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#F0FDF4] text-[#16A34A] text-[11px] font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" />
              Anti-Spam Korumalı
            </span>
          </div>
          <p className="text-xs text-[#64748B]">
            IndexNow (Bing, Yandex, DuckDuckGo, ChatGPT Arama), gerçek değişiklik tarihli Sitemap,
            RSS akışı ve llms.txt ile botları spam riski olmadan düzenli olarak siteye davet eder.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            disabled={savingConfig}
            onClick={() =>
              void saveConfigPatch(
                { enabled: !config.enabled },
                !config.enabled
                  ? 'Bot davet otomasyonu etkinleştirildi.'
                  : 'Bot davet otomasyonu duraklatıldı.',
              )
            }
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap ${
              config.enabled
                ? 'bg-[#16A34A] text-[#FFFFFF] hover:opacity-90'
                : 'bg-[#FFFFFF] border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                config.enabled ? 'bg-[#FFFFFF] animate-pulse' : 'bg-[#64748B]'
              }`}
            />
            {config.enabled ? 'Otomasyon Aktif' : 'Otomasyon Kapalı — Aç'}
          </button>
        </div>
      </div>

      <div className="p-5 space-y-5">
        {statusMessage && (
          <div
            className={`px-4 py-3 rounded-lg border text-xs font-medium flex items-center gap-2 ${
              statusTone === 'success'
                ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#15803D]'
                : statusTone === 'warn'
                  ? 'bg-[#FFF7ED] border-[#FED7AA] text-[#EA580C]'
                  : 'bg-[#FEF2F2] border-[#FECACA] text-[#8C2F2F]'
            }`}
          >
            {statusTone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : statusTone === 'warn' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Anti-Spam Guardrail Metrics Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-1">
            <p className="text-[11px] font-medium text-[#64748B]">Günlük Güvenli Kota</p>
            <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums">
              {spamGuard.dailySubmitted} / {spamGuard.dailyQuota} URL
            </p>
            <p className="text-[11px] text-[#475569] tabular-nums">
              Bugün kalan hak: {spamGuard.dailyRemaining} URL
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-1">
            <p className="text-[11px] font-medium text-[#64748B]">Aynı URL Tekrar Kalkanı</p>
            <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums">
              {spamGuard.minUrlCooldownDays} gün
            </p>
            <p className="text-[11px] text-[#475569]">
              Değişmeyen sayfa tekrar pinglenmez
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-1">
            <p className="text-[11px] font-medium text-[#64748B]">Katalog & Bekleyen Değişiklik</p>
            <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums">
              {catalogSync.pendingChangedCount} bekleyen URL
            </p>
            <p className="text-[11px] text-[#475569] tabular-nums">
              {catalogSync.isSyncedFromFirestore
                ? `Canlı eşitli (${catalogSync.totalIndexableUrls} URL)`
                : `Başlangıç kataloğu (${catalogSync.totalIndexableUrls} URL)`}
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-1">
            <p className="text-[11px] font-medium text-[#64748B]">Sonraki Planlı Davet</p>
            <p className="font-mono text-xs font-semibold text-[#0F172A] tabular-nums pt-0.5">
              {config.enabled && schedule.nextScheduledRunAt
                ? formatDateTimeTR(schedule.nextScheduledRunAt)
                : 'Duraklatıldı'}
            </p>
            <p className="text-[11px] text-[#475569]">
              {spamGuard.manualCooldownRemainingMin > 0
                ? `Manuel bekleme: ${spamGuard.manualCooldownRemainingMin} dk`
                : schedule.lastRunAt
                  ? `Son çalışma: ${formatRelativeTimeTR(schedule.lastRunAt)}`
                  : 'İlk güvenli çalışma bekliyor'}
            </p>
          </div>
        </div>

        {/* White-Hat Cadence Presets */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-[#0F172A]">
              Spam Korumalı Çalışma Modu Seçin
            </p>
            <span className="text-[11px] text-[#64748B]">
              Sunucu en sık 24 saatte 1 planlı gönderime izin verir
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {PRESET_ORDER.map((presetKey) => {
              const meta = presets[presetKey];
              const isSelected = config.preset === presetKey;
              return (
                <button
                  key={presetKey}
                  type="button"
                  disabled={savingConfig}
                  onClick={() =>
                    void saveConfigPatch(
                      { preset: presetKey, applyPresetDefaults: true },
                      `"${meta.label}" modu uygulandı.`,
                    )
                  }
                  className={`text-left rounded-xl border p-4 transition-colors cursor-pointer space-y-2 ${
                    isSelected
                      ? 'border-[#EA580C] bg-[#FFF7ED]/70'
                      : 'border-[#E2E8F0] bg-[#FFFFFF] hover:bg-[#F8FAFC]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#0F172A]">{meta.label}</span>
                    <span
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded shrink-0 ${
                        isSelected
                          ? 'bg-[#EA580C] text-[#FFFFFF]'
                          : 'bg-[#F1F5F9] text-[#475569]'
                      }`}
                    >
                      {meta.badge}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#475569] leading-relaxed">{meta.description}</p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-[11px] font-mono text-[#64748B] tabular-nums">
                    <span>{Math.round(meta.intervalHours / 24)} günde 1</span>
                    <span>Maks. {meta.maxDailyUrls} URL/gün</span>
                    <span>{meta.minUrlCooldownDays}g tekrar koruma</span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 2-Column Configuration & Controls */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left: Channels & Anti-Spam Switches (7 cols) */}
          <div className="xl:col-span-7 border border-[#E2E8F0] rounded-xl p-4 space-y-3 bg-[#FFFFFF]">
            <h3 className="text-xs font-semibold text-[#0F172A]">
              Aktif Kanallar ve Anti-Spam Kuralları
            </h3>

            <div className="divide-y divide-[#E2E8F0]">
              {/* IndexNow Toggle */}
              <div className="py-3 first:pt-1 flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-semibold text-[#0F172A]">
                    IndexNow Anlık Davet Protokolü
                  </p>
                  <p className="text-[11px] text-[#475569] leading-relaxed">
                    Resmî IndexNow API ile Bing, Yandex, DuckDuckGo ve ChatGPT Arama (OAI-SearchBot)
                    dizinlerine yalnızca güncel sayfaları toplu ve kontrollü bildirir.
                  </p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <a
                      href={`/${automation.indexNowKey}.txt`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-mono text-[11px] text-[#EA580C] hover:underline"
                    >
                      <KeyRound className="w-3 h-3" />/{automation.indexNowKey.slice(0, 12)}...txt
                      <ExternalLink className="w-3 h-3" />
                    </a>
                    <button
                      type="button"
                      disabled={rotatingKey}
                      onClick={() => void handleRotateKey()}
                      className="text-[11px] text-[#64748B] hover:text-[#0F172A] underline cursor-pointer"
                    >
                      {rotatingKey ? 'Yenileniyor...' : 'Anahtarı Yenile'}
                    </button>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={config.enableIndexNow}
                  disabled={savingConfig}
                  onChange={(e) =>
                    void saveConfigPatch(
                      { enableIndexNow: e.target.checked },
                      e.target.checked
                        ? 'IndexNow protokolü etkinleştirildi.'
                        : 'IndexNow gönderimleri kapatıldı.',
                    )
                  }
                  aria-label="IndexNow protokolünü aç veya kapat"
                  className="mt-1 w-4 h-4 accent-[#EA580C] cursor-pointer shrink-0"
                />
              </div>

              {/* RSS Feed Toggle */}
              <div className="py-3 flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold text-[#0F172A]">
                      Otomatik RSS 2.0 Ürün Akışı (/rss.xml)
                    </p>
                    <a
                      href="/rss.xml"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-mono text-[#EA580C] hover:underline"
                    >
                      <Rss className="w-3 h-3" />
                      Önizle
                    </a>
                  </div>
                  <p className="text-[11px] text-[#475569] leading-relaxed">
                    Google, Bing ve yapay zeka keşif botlarının yeni ürünleri ve stok güncellemelerini
                    düzenli olarak taraması için ETag destekli canlı RSS akışı yayınlar.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={config.enableRssFeed}
                  disabled={savingConfig}
                  onChange={(e) =>
                    void saveConfigPatch(
                      { enableRssFeed: e.target.checked },
                      e.target.checked
                        ? 'RSS 2.0 ürün akışı yayına alındı.'
                        : 'RSS 2.0 ürün akışı kapatıldı.',
                    )
                  }
                  aria-label="RSS akışını aç veya kapat"
                  className="mt-1 w-4 h-4 accent-[#EA580C] cursor-pointer shrink-0"
                />
              </div>

              {/* Change Only Mode */}
              <div className="py-3 flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-semibold text-[#0F172A]">
                    Yalnızca Gerçek Değişiklikte Bildir (En Güvenli Anti-Spam)
                  </p>
                  <p className="text-[11px] text-[#475569] leading-relaxed">
                    Açıkken içerik, fiyat veya stok değişmediyse dış arama motorlarına boş ping
                    atılmaz. Yapay güncelleme (spam) riskini tamamen sıfırlar.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={config.changeOnly}
                  disabled={savingConfig}
                  onChange={(e) =>
                    void saveConfigPatch(
                      { changeOnly: e.target.checked },
                      e.target.checked
                        ? 'Yalnızca gerçek değişiklik modu açıldı.'
                        : 'Kontrollü periyodik keşif davetleri açıldı.',
                    )
                  }
                  aria-label="Yalnızca gerçek değişiklikte bildir"
                  className="mt-1 w-4 h-4 accent-[#EA580C] cursor-pointer shrink-0"
                />
              </div>

              {/* Auto-notify on product edits */}
              <div className="py-3 last:pb-1 flex items-start justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <p className="text-xs font-semibold text-[#0F172A]">
                    Ürün Ekleme/Düzenlemede Akıllı Gruplama ({spamGuard.changeDebounceMinutes} dk)
                  </p>
                  <p className="text-[11px] text-[#475569] leading-relaxed">
                    Panelden peş peşe ürün veya stok düzenlediğinizde her kayıt için ayrı ping atmak
                    yerine {spamGuard.changeDebounceMinutes} dakika bekleyip tüm değişiklikleri tek
                    bir temiz pakette bildirir.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={config.autoNotifyOnProductChange}
                  disabled={savingConfig}
                  onChange={(e) =>
                    void saveConfigPatch(
                      { autoNotifyOnProductChange: e.target.checked },
                      e.target.checked
                        ? 'Ürün değişikliklerinde otomatik gruplu bildirim açıldı.'
                        : 'Ürün değişikliklerinde otomatik bildirim kapatıldı.',
                    )
                  }
                  aria-label="Ürün düzenlemede otomatik gruplu bildirim"
                  className="mt-1 w-4 h-4 accent-[#EA580C] cursor-pointer shrink-0"
                />
              </div>
            </div>
          </div>

          {/* Right: Domain Guard, Manual Actions & Google White-Hat Guide (5 cols) */}
          <div className="xl:col-span-5 space-y-4">
            {/* Domain Guard + Optional Live Domain Input */}
            <div className="border border-[#E2E8F0] rounded-xl p-4 space-y-3 bg-[#F8FAFC]">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#0F172A]">
                  Canlı Alan Adı & Güvenli Gönderim
                </h3>
                <span
                  className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                    domainStatus.validForLiveSubmit
                      ? 'bg-[#F0FDF4] text-[#16A34A]'
                      : 'bg-[#FFF7ED] text-[#EA580C]'
                  }`}
                >
                  {domainStatus.validForLiveSubmit ? 'Canlı Hazır' : 'Önizleme Koruması'}
                </span>
              </div>

              <p className="text-[11px] text-[#475569] leading-relaxed">
                Hedef adres:{' '}
                <span className="font-mono text-[#0F172A] font-medium">
                  {automation.effectiveBaseUrl}
                </span>
              </p>

              {domainStatus.reason && (
                <div className="rounded-lg border border-[#FED7AA] bg-[#FFF7ED] p-2.5 text-[11px] text-[#9A3412] leading-relaxed">
                  {domainStatus.reason}
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="url"
                  value={preferredDomainDraft}
                  onChange={(e) => setPreferredDomainDraft(e.target.value)}
                  placeholder="https://rizeden.net"
                  aria-label="Canlı alan adı (HTTPS)"
                  className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs text-[#0F172A] placeholder:text-[#64748B]"
                />
                <button
                  type="button"
                  disabled={savingConfig}
                  onClick={() =>
                    void saveConfigPatch(
                      { preferredBaseUrl: preferredDomainDraft.trim() },
                      preferredDomainDraft.trim()
                        ? 'Canlı alan adı kaydedildi.'
                        : 'Özel alan adı temizlendi; sunucu adresi kullanılacak.',
                    )
                  }
                  className="btn-secondary px-3 py-1.5 text-xs whitespace-nowrap"
                >
                  Kaydet
                </button>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 border-t border-[#E2E8F0] space-y-2">
                <button
                  type="button"
                  disabled={syncingCatalog}
                  onClick={() => void handleSyncCatalog()}
                  className="w-full btn-secondary px-3.5 py-2 text-xs inline-flex items-center justify-center gap-2"
                >
                  {syncingCatalog ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Kataloğu Sitemap, RSS ve llms.txt ile Eşitle
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={runningCycle !== null}
                    onClick={() => void handleRunCycle(true)}
                    className="btn-secondary px-3 py-2 text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    {runningCycle === 'dry' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                    Güvenli Önizleme
                  </button>

                  <button
                    type="button"
                    disabled={
                      runningCycle !== null ||
                      spamGuard.manualCooldownRemainingMin > 0 ||
                      spamGuard.dailyRemaining <= 0
                    }
                    onClick={() => void handleRunCycle(false)}
                    className="btn-primary px-3 py-2 text-xs inline-flex items-center justify-center gap-1.5"
                  >
                    {runningCycle === 'real' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    Şimdi Davet Gönder
                  </button>
                </div>
              </div>
            </div>

            {/* Googlebot & Gemini Compliance Box */}
            <div className="border border-[#E2E8F0] rounded-xl p-4 bg-[#FFFFFF] space-y-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#EA580C]" />
                <h3 className="text-xs font-semibold text-[#0F172A]">
                  Googlebot & Gemini Nasıl Davet Edilir?
                </h3>
              </div>
              <p className="text-[11px] text-[#475569] leading-relaxed">
                Google eski manuel ping yöntemini kaldırdı ve yapay tarih güncellemelerini spam
                sayıyor. Bu sistem Googlebot ve Gemini için yalnızca gerçek değişikliklerde güncellenen{' '}
                <span className="font-mono text-[#0F172A]">&lt;lastmod&gt;</span> tarihleri,{' '}
                <span className="font-mono text-[#0F172A]">ETag</span> önbellek başlıkları,{' '}
                <span className="font-mono text-[#0F172A]">/rss.xml</span> ve{' '}
                <span className="font-mono text-[#0F172A]">/llms.txt</span> sinyalleri üretir.
              </p>
              <a
                href="https://search.google.com/search-console"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#EA580C] hover:underline pt-0.5"
              >
                Google Search Console’da Sitemap Bildir
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        </div>

        {/* Automation History Log */}
        <div className="border border-[#E2E8F0] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#EA580C]" />
              <h3 className="text-xs font-semibold text-[#0F172A]">
                Otomasyon Çalışma Geçmişi ({history.length})
              </h3>
            </div>
            <span className="text-[11px] text-[#64748B]">
              Son 30 gerçek işlem ve spam koruma kaydı
            </span>
          </div>

          {history.length === 0 ? (
            <div className="p-5 text-center space-y-1">
              <Play className="w-4 h-4 text-[#64748B] mx-auto" />
              <p className="text-xs font-medium text-[#0F172A]">
                Henüz otomasyon çalıştırma kaydı bulunmuyor
              </p>
              <p className="text-[11px] text-[#64748B]">
                “Güvenli Önizleme” ile hangi sayfaların bildirileceğini dış ping atmadan hemen test
                edebilirsiniz.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]/60 text-[#64748B]">
                    <th className="py-2.5 px-4 font-medium">Zaman</th>
                    <th className="py-2.5 px-4 font-medium">Tetikleyici</th>
                    <th className="py-2.5 px-4 font-medium">Durum</th>
                    <th className="py-2.5 px-4 font-medium">URL</th>
                    <th className="py-2.5 px-4 font-medium">Sonuç Detayı</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {history.slice(0, 8).map((item) => {
                    const meta = STATUS_META[item.status];
                    return (
                      <tr key={item.id} className="hover:bg-[#F8FAFC]/80">
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums text-[#334155]">
                          {formatDateTimeTR(item.timestamp)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap text-[#475569]">
                          {TRIGGER_LABELS[item.trigger]}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`text-[11px] font-semibold px-2 py-0.5 rounded ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums text-[#0F172A]">
                          {item.submittedCount}
                        </td>
                        <td className="py-2.5 px-4 text-[#334155] leading-snug max-w-[420px]">
                          <p>{item.message}</p>
                          {item.urls.length > 0 && (
                            <p className="font-mono text-[10px] text-[#64748B] truncate mt-0.5">
                              {item.urls.slice(0, 2).join(' · ')}
                              {item.urls.length > 2 ? ` (+${item.urls.length - 2})` : ''}
                            </p>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
