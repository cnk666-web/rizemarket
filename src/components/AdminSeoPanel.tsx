import { useCallback, useEffect, useMemo, useState } from 'react';
import { type User } from '../lib/authClient';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  FileCode2,
  Globe,
  Info,
  Loader2,
  Pencil,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CategoryRecord, Product } from '../types';
import {
  type BotGroup,
  formatDateTimeTR,
  formatDurationTR,
  formatRelativeTimeTR,
  runCatalogSeoAudit,
  type SeoSeverity,
  type ServerSeoStatusResponse,
} from '../lib/seoAudit';
import { AdminSeoAutomationCard } from './AdminSeoAutomationCard';
import { ProductVisual } from './ProductVisual';

interface AdminSeoPanelProps {
  user: User;
  products: Product[];
  categories: CategoryRecord[];
  onEditProduct: (product: Product) => void;
}

type BotGroupFilter = 'all' | BotGroup;
type BotLogTab = 'sessions' | 'events';
type AlertSeverityFilter = 'all' | SeoSeverity;

const BOT_GROUP_LABELS: Record<BotGroup, string> = {
  google: 'Google',
  ai: 'Yapay Zeka',
  search: 'Arama Motoru',
};

function getScoreBarWidthClass(score: number): string {
  if (score >= 95) return 'w-full';
  if (score >= 85) return 'w-11/12';
  if (score >= 75) return 'w-4/5';
  if (score >= 65) return 'w-2/3';
  if (score >= 50) return 'w-1/2';
  if (score >= 35) return 'w-1/3';
  return 'w-1/4';
}

function getHttpStatusClass(code: number | null): string {
  if (!code) return 'text-[#64748B]';
  if (code >= 200 && code < 300) return 'text-[#16A34A]';
  if (code >= 300 && code < 400) return 'text-[#EA580C]';
  return 'text-[#8C2F2F]';
}

export function AdminSeoPanel({
  user,
  products,
  categories,
  onEditProduct,
}: AdminSeoPanelProps) {
  const [serverData, setServerData] = useState<ServerSeoStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [clearingLogs, setClearingLogs] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const [feedback, setFeedback] = useState('');

  // Bot filters & tabs
  const [botGroupFilter, setBotGroupFilter] = useState<BotGroupFilter>('all');
  const [onlySeenBots, setOnlySeenBots] = useState(false);
  const [botLogTab, setBotLogTab] = useState<BotLogTab>('sessions');
  const [botLogPage, setBotLogPage] = useState(1);

  // Alert & product issue filters
  const [alertFilter, setAlertFilter] = useState<AlertSeverityFilter>('all');
  const [productIssuePage, setProductIssuePage] = useState(1);

  const fetchSeoStatus = useCallback(
    async (silent = false) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg('');
      try {
        const idToken = await user.getIdToken();
        const headers: Record<string, string> = { 'X-Requested-With': 'fetch' };
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
        const res = await fetch('/api/admin/seo-status', {
          method: 'GET',
          headers,
          credentials: 'same-origin',
        });
        const data = (await res.json()) as ServerSeoStatusResponse & { error?: string };
        if (!res.ok) {
          throw new Error(data.error || 'SEO analiz verileri alınamadı.');
        }
        setServerData(data);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'SEO verileri yüklenemedi.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [user],
  );

  useEffect(() => {
    void fetchSeoStatus(false);
  }, [fetchSeoStatus]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      void fetchSeoStatus(true);
    }, 15000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchSeoStatus]);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(''), 4000);
    return () => clearTimeout(t);
  }, [feedback]);

  async function handleClearBotLogs() {
    setClearingLogs(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = { 'X-Requested-With': 'fetch' };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const res = await fetch('/api/admin/seo-bot-logs', {
        method: 'DELETE',
        headers,
        credentials: 'same-origin',
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Bot kayıtları temizlenemedi.');
      }
      setConfirmClearLogs(false);
      setBotLogPage(1);
      setFeedback('Bot ziyaret geçmişi sıfırlandı.');
      await fetchSeoStatus(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Bot kayıtları temizlenirken hata oluştu.');
    } finally {
      setClearingLogs(false);
    }
  }

  const audit = useMemo(
    () => runCatalogSeoAudit(products, categories, serverData),
    [products, categories, serverData],
  );

  const filteredBots = useMemo(() => {
    const list = serverData?.bots || [];
    return list
      .filter((b) => (botGroupFilter === 'all' ? true : b.group === botGroupFilter))
      .filter((b) => (onlySeenBots ? b.totalHits > 0 : true))
      .slice()
      .sort((a, b) => {
        if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
        if (a.totalHits !== b.totalHits) return b.totalHits - a.totalHits;
        return a.label.localeCompare(b.label, 'tr');
      });
  }, [serverData, botGroupFilter, onlySeenBots]);

  const filteredSessions = useMemo(() => {
    const list = serverData?.sessions || [];
    if (botGroupFilter === 'all') return list;
    return list.filter((s) => s.group === botGroupFilter);
  }, [serverData, botGroupFilter]);

  const filteredEvents = useMemo(() => {
    const list = serverData?.recentEvents || [];
    if (botGroupFilter === 'all') return list;
    return list.filter((e) => e.group === botGroupFilter);
  }, [serverData, botGroupFilter]);

  const filteredAlerts = useMemo(() => {
    if (alertFilter === 'all') return audit.alerts;
    return audit.alerts.filter((a) => a.severity === alertFilter);
  }, [audit.alerts, alertFilter]);

  const BOT_LOG_PAGE_SIZE = 8;
  const activeLogCount = botLogTab === 'sessions' ? filteredSessions.length : filteredEvents.length;
  const botLogTotalPages = Math.max(1, Math.ceil(activeLogCount / BOT_LOG_PAGE_SIZE));
  const safeBotLogPage = Math.min(botLogPage, botLogTotalPages);

  const paginatedSessions = useMemo(() => {
    const start = (safeBotLogPage - 1) * BOT_LOG_PAGE_SIZE;
    return filteredSessions.slice(start, start + BOT_LOG_PAGE_SIZE);
  }, [filteredSessions, safeBotLogPage]);

  const paginatedEvents = useMemo(() => {
    const start = (safeBotLogPage - 1) * BOT_LOG_PAGE_SIZE;
    return filteredEvents.slice(start, start + BOT_LOG_PAGE_SIZE);
  }, [filteredEvents, safeBotLogPage]);

  const PRODUCT_ISSUE_PAGE_SIZE = 6;
  const productIssueTotalPages = Math.max(
    1,
    Math.ceil(audit.productIssues.length / PRODUCT_ISSUE_PAGE_SIZE),
  );
  const safeProductIssuePage = Math.min(productIssuePage, productIssueTotalPages);
  const paginatedProductIssues = useMemo(() => {
    const start = (safeProductIssuePage - 1) * PRODUCT_ISSUE_PAGE_SIZE;
    return audit.productIssues.slice(start, start + PRODUCT_ISSUE_PAGE_SIZE);
  }, [audit.productIssues, safeProductIssuePage]);

  useEffect(() => {
    setBotLogPage(1);
  }, [botGroupFilter, botLogTab]);

  if (loading && !serverData) {
    return (
      <div className="border border-[#E2E8F0] rounded-xl p-12 flex flex-col items-center justify-center gap-3 text-center">
        <Loader2 className="w-6 h-6 animate-spin text-[#EA580C]" />
        <p className="text-sm font-medium text-[#0F172A]">
          SEO durumu ve canlı bot verileri analiz ediliyor...
        </p>
        <p className="text-xs text-[#64748B]">
          robots.txt, site haritası, yapısal veriler ve tarayıcı kayıtları kontrol ediliyor.
        </p>
      </div>
    );
  }

  const botOverview = serverData?.botOverview;
  const siteAudit = serverData?.siteAudit;

  const googleBotCount = (serverData?.bots || []).filter((b) => b.group === 'google').length;
  const aiBotCount = (serverData?.bots || []).filter((b) => b.group === 'ai').length;
  const searchBotCount = (serverData?.bots || []).filter((b) => b.group === 'search').length;

  return (
    <div className="space-y-7">
      {/* Live Monitoring Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-[#E2E8F0] rounded-xl bg-[#F8FAFC] px-4 py-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#475569]">
          <span className="inline-flex items-center gap-2 font-medium text-[#0F172A]">
            <span
              className={`w-2 h-2 rounded-full ${
                autoRefresh ? 'bg-[#16A34A] animate-pulse' : 'bg-[#64748B]'
              }`}
            />
            {autoRefresh ? 'Canlı Bot Takibi Aktif (15 sn)' : 'Otomatik Yenileme Duraklatıldı'}
          </span>
          {serverData && (
            <span className="text-[#64748B] tabular-nums">
              Son güncelleme: {formatDateTimeTR(serverData.generatedAt)}
            </span>
          )}
          {serverData && (
            <span className="text-[#64748B] tabular-nums">
              İzleme başlangıcı: {formatDateTimeTR(serverData.telemetryStartedAt)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              autoRefresh
                ? 'border-[#FED7AA] bg-[#FFF7ED] text-[#EA580C]'
                : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Radio className="w-3.5 h-3.5" />
            {autoRefresh ? 'Canlı Takip Açık' : 'Canlı Takibi Aç'}
          </button>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void fetchSeoStatus(true)}
            className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Şimdi Yenile
          </button>

          {confirmClearLogs ? (
            <div className="inline-flex items-center gap-1.5 bg-[#FFFFFF] border border-[#E2E8F0] rounded-lg px-2 py-1">
              <span className="text-[11px] text-[#8C2F2F] font-medium px-1">Emin misiniz?</span>
              <button
                type="button"
                disabled={clearingLogs}
                onClick={handleClearBotLogs}
                className="px-2 py-1 rounded bg-[#8C2F2F] text-[#FFFFFF] text-[11px] font-medium cursor-pointer"
              >
                {clearingLogs ? 'Siliniyor...' : 'Evet, Sıfırla'}
              </button>
              <button
                type="button"
                onClick={() => setConfirmClearLogs(false)}
                className="px-2 py-1 rounded text-[11px] text-[#475569] hover:text-[#0F172A] cursor-pointer"
              >
                Vazgeç
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={!botOverview || botOverview.totalEvents === 0}
              onClick={() => setConfirmClearLogs(true)}
              className="px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#64748B] hover:text-[#8C2F2F] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Logları Sıfırla
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div className="px-4 py-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs text-[#15803D] font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {errorMsg && (
        <div className="px-4 py-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#8C2F2F] font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* 4-Column SEO KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {/* KPI 1: Overall SEO Score */}
        <div className="border border-[#E2E8F0] rounded-xl p-5 bg-[#FFFFFF] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#64748B]">Genel SEO Skoru</p>
            <span
              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                audit.scoreTone === 'good'
                  ? 'bg-[#F0FDF4] text-[#16A34A]'
                  : audit.scoreTone === 'warn'
                    ? 'bg-[#FFF7ED] text-[#EA580C]'
                    : 'bg-[#FEF2F2] text-[#8C2F2F]'
              }`}
            >
              {audit.scoreLabel}
            </span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <p className="font-mono text-3xl font-semibold text-[#0F172A] tabular-nums">
              {audit.score}
            </p>
            <span className="text-xs text-[#64748B]">/ 100</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[#F1F5F9] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all ${getScoreBarWidthClass(audit.score)} ${
                audit.scoreTone === 'good'
                  ? 'bg-[#16A34A]'
                  : audit.scoreTone === 'warn'
                    ? 'bg-[#EA580C]'
                    : 'bg-[#8C2F2F]'
              }`}
            />
          </div>
          <p className="text-xs text-[#64748B] tabular-nums">
            Teknik kontroller: {audit.passedTechCount}/{audit.totalTechCount} geçti
          </p>
        </div>

        {/* KPI 2: Live Bots Online */}
        <div className="border border-[#E2E8F0] rounded-xl p-5 bg-[#FFFFFF] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#64748B]">Şu An Sitedeki Botlar</p>
            <span
              className={`inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-md ${
                (botOverview?.onlineTotal || 0) > 0
                  ? 'bg-[#F0FDF4] text-[#16A34A]'
                  : 'bg-[#F1F5F9] text-[#64748B]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  (botOverview?.onlineTotal || 0) > 0 ? 'bg-[#16A34A] animate-pulse' : 'bg-[#64748B]'
                }`}
              />
              {(botOverview?.onlineTotal || 0) > 0 ? 'Online' : 'Bekleniyor'}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <p className="font-mono text-3xl font-semibold text-[#0F172A] tabular-nums">
              {botOverview?.onlineTotal ?? 0}
            </p>
            <span className="text-xs text-[#64748B]">
              aktif bot (son {serverData?.onlineWindowMinutes ?? 5} dk)
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#475569] tabular-nums">
            <span>Google: {botOverview?.onlineGoogleCount ?? 0}</span>
            <span>Yapay Zeka: {botOverview?.onlineAiCount ?? 0}</span>
            <span>Diğer: {botOverview?.onlineSearchCount ?? 0}</span>
          </div>
          <p className="text-xs text-[#64748B] truncate">
            {botOverview?.lastBotVisitAt
              ? `Son: ${botOverview.lastBotName} (${formatRelativeTimeTR(botOverview.lastBotVisitAt)})`
              : 'Henüz bot girişi tespit edilmedi'}
          </p>
        </div>

        {/* KPI 3: Indexable Pages */}
        <div className="border border-[#E2E8F0] rounded-xl p-5 bg-[#FFFFFF] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#64748B]">İndekslenebilir Yapı</p>
            <Globe className="w-4 h-4 text-[#EA580C]" />
          </div>
          <div className="flex items-baseline gap-2">
            <p className="font-mono text-3xl font-semibold text-[#0F172A] tabular-nums">
              {siteAudit?.sitemapUrlCount ?? 0}
            </p>
            <span className="text-xs text-[#64748B]">sitemap URL</span>
          </div>
          <p className="text-xs text-[#475569] tabular-nums">
            {audit.stats.activeProductCount} aktif ürün · {categories.length} kategori
          </p>
          <p className="text-xs text-[#64748B] tabular-nums">
            {siteAudit?.privateRoutes.length ?? 4} özel sayfa noindex korumalı
          </p>
        </div>

        {/* KPI 4: Warnings & Checks */}
        <div className="border border-[#E2E8F0] rounded-xl p-5 bg-[#FFFFFF] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#64748B]">Kilit Uyarılar</p>
            <AlertTriangle
              className={`w-4 h-4 ${
                audit.criticalCount > 0
                  ? 'text-[#8C2F2F]'
                  : audit.warningCount > 0
                    ? 'text-[#EA580C]'
                    : 'text-[#16A34A]'
              }`}
            />
          </div>
          <div className="flex items-baseline gap-2">
            <p
              className={`font-mono text-3xl font-semibold tabular-nums ${
                audit.criticalCount > 0
                  ? 'text-[#8C2F2F]'
                  : audit.warningCount > 0
                    ? 'text-[#EA580C]'
                    : 'text-[#16A34A]'
              }`}
            >
              {audit.criticalCount + audit.warningCount}
            </p>
            <span className="text-xs text-[#64748B]">aksiyon gereken bulgu</span>
          </div>
          <div className="flex items-center gap-3 text-xs tabular-nums">
            <span className={audit.criticalCount > 0 ? 'text-[#8C2F2F] font-semibold' : 'text-[#64748B]'}>
              {audit.criticalCount} kritik
            </span>
            <span className={audit.warningCount > 0 ? 'text-[#EA580C] font-semibold' : 'text-[#64748B]'}>
              {audit.warningCount} uyarı
            </span>
            <span className="text-[#64748B]">{audit.infoCount} bilgi</span>
          </div>
          <p className="text-xs text-[#64748B] tabular-nums">
            {audit.productIssues.length} üründe iyileştirme fırsatı
          </p>
        </div>
      </div>

      {/* SECTION 1: Live Google & AI Bot Radar + Arrival/Departure Table */}
      <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-[#EA580C]" />
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Google ve Yapay Zeka Botları — Canlı Durum & Geliş/Gidiş Takibi
              </h2>
            </div>
            <p className="text-xs text-[#64748B]">
              Son {serverData?.onlineWindowMinutes ?? 5} dakika içinde istek gönderen botlar
              “Şu An Sitede” olarak işaretlenir. Toplam kayıtlı tarama:{' '}
              <span className="font-mono text-[#0F172A] tabular-nums">
                {botOverview?.totalEvents ?? 0} istek
              </span>{' '}
              (Google: {botOverview?.totalGoogleHits ?? 0} · Yapay Zeka:{' '}
              {botOverview?.totalAiHits ?? 0} · Diğer: {botOverview?.totalSearchHits ?? 0})
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: 'all', label: `Tümü (${serverData?.bots.length ?? 0})` },
                { id: 'google', label: `Google (${googleBotCount})` },
                { id: 'ai', label: `Yapay Zeka (${aiBotCount})` },
                { id: 'search', label: `Diğer Arama (${searchBotCount})` },
              ] as Array<{ id: BotGroupFilter; label: string }>
            ).map((tab) => {
              const active = botGroupFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setBotGroupFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#EA580C] text-[#FFFFFF]'
                      : 'bg-[#FFFFFF] border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}

            {(botOverview?.seenBotCount ?? 0) > 0 && (
              <button
                type="button"
                onClick={() => setOnlySeenBots((v) => !v)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer transition-colors whitespace-nowrap ${
                  onlySeenBots
                    ? 'border-[#FED7AA] bg-[#FFF7ED] text-[#EA580C]'
                    : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569]'
                }`}
              >
                Sadece Gelenler ({botOverview?.seenBotCount})
              </button>
            )}
          </div>
        </div>

        {/* Bot Matrix Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]/60 text-[#64748B]">
                <th className="py-3 px-4 font-medium">Bot / Robot</th>
                <th className="py-3 px-4 font-medium">Canlı Durum</th>
                <th className="py-3 px-4 font-medium">robots.txt</th>
                <th className="py-3 px-4 font-medium">Son Geliş</th>
                <th className="py-3 px-4 font-medium">Son Ayrılış / Aktivite</th>
                <th className="py-3 px-4 font-medium">Son Gezdiği Sayfa</th>
                <th className="py-3 px-4 font-medium text-right">Ziyaret / İstek</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filteredBots.map((bot) => (
                <tr key={bot.id} className="hover:bg-[#F8FAFC]/80">
                  <td className="py-3 px-4">
                    <div className="flex items-start gap-2.5 min-w-[200px]">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-[#0F172A]">{bot.label}</span>
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              bot.group === 'google'
                                ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                                : bot.group === 'ai'
                                  ? 'bg-[#FFF7ED] text-[#EA580C]'
                                  : 'bg-[#F1F5F9] text-[#475569]'
                            }`}
                          >
                            {BOT_GROUP_LABELS[bot.group]}
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-[#64748B] mt-0.5">{bot.name}</p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {bot.isOnline ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F0FDF4] text-[#16A34A] font-semibold">
                        <span className="w-2 h-2 rounded-full bg-[#16A34A] animate-pulse" />
                        Şu An Sitede
                      </span>
                    ) : bot.totalHits > 0 ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#F1F5F9] text-[#475569] font-medium">
                        <span className="w-2 h-2 rounded-full bg-[#64748B]" />
                        Ayrıldı ({formatRelativeTimeTR(bot.lastLeftAt)})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-[#64748B]">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#CBD5E1]" />
                        Henüz ziyaret yok
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    {bot.robotsPolicy === 'allowed' ? (
                      <span className="inline-flex items-center gap-1 text-[#16A34A] font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        İzinli
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[#8C2F2F] font-medium">
                        <AlertCircle className="w-3.5 h-3.5" />
                        Engelli
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap text-[#334155] tabular-nums">
                    {formatDateTimeTR(bot.lastArrivedAt)}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap text-[#334155] tabular-nums">
                    {bot.isOnline ? (
                      <span className="text-[#16A34A] font-medium">Aktif tarıyor...</span>
                    ) : (
                      formatDateTimeTR(bot.lastLeftAt)
                    )}
                  </td>
                  <td className="py-3 px-4 max-w-[240px]">
                    {bot.lastPath ? (
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="font-mono text-[11px] text-[#0F172A] truncate"
                          title={bot.lastPath}
                        >
                          {bot.lastPath}
                        </span>
                        {bot.lastStatusCode && (
                          <span
                            className={`font-mono text-[11px] font-semibold shrink-0 ${getHttpStatusClass(
                              bot.lastStatusCode,
                            )}`}
                          >
                            {bot.lastStatusCode}
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[#64748B]">—</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap font-mono tabular-nums text-[#334155]">
                    {bot.totalHits > 0
                      ? `${bot.totalSessions} oturum · ${bot.totalHits}`
                      : '0'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Sub-section: Arrival/Departure Session Timeline & Raw Requests */}
        <div className="border-t border-[#E2E8F0] p-5 space-y-4 bg-[#F8FAFC]/50">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#EA580C]" />
              <h3 className="text-xs font-semibold text-[#0F172A]">
                Bot Geliş–Gidiş Geçmişi ve Tarama Kayıtları
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setBotLogTab('sessions')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  botLogTab === 'sessions'
                    ? 'bg-[#0F172A] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Geldi / Gitti Oturumları ({filteredSessions.length})
              </button>
              <button
                type="button"
                onClick={() => setBotLogTab('events')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  botLogTab === 'events'
                    ? 'bg-[#0F172A] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                Tekil İstekler ({filteredEvents.length})
              </button>
            </div>
          </div>

          {activeLogCount === 0 ? (
            <div className="border border-dashed border-[#E2E8F0] rounded-xl bg-[#FFFFFF] p-6 text-center space-y-2">
              <Activity className="w-5 h-5 text-[#64748B] mx-auto" />
              <p className="text-sm font-medium text-[#0F172A]">
                Henüz dış arama motoru veya yapay zeka botu girişi kaydedilmedi
              </p>
              <p className="text-xs text-[#64748B] max-w-2xl mx-auto leading-relaxed">
                Bu ekran yalnızca sunucuya gelen gerçek bot isteklerini kaydeder, yapay veri üretmez.
                Siteniz canlı alan adına yayınlandığında veya Google Search Console üzerinden URL
                denetimi / site haritası gönderildiğinde Googlebot, Gemini (Google-Extended),
                ChatGPT (OAI-SearchBot / GPTBot), ClaudeBot ve PerplexityBot ziyaretleri anlık olarak
                geliş–gidiş saatleriyle burada listelenir.
              </p>
            </div>
          ) : botLogTab === 'sessions' ? (
            <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <th className="py-2.5 px-4 font-medium">Bot</th>
                    <th className="py-2.5 px-4 font-medium">Durum</th>
                    <th className="py-2.5 px-4 font-medium">Ne Zaman Geldi</th>
                    <th className="py-2.5 px-4 font-medium">Ne Zaman Gitti</th>
                    <th className="py-2.5 px-4 font-medium">Kalış Süresi</th>
                    <th className="py-2.5 px-4 font-medium">Taradığı Sayfalar</th>
                    <th className="py-2.5 px-4 font-medium text-right">İstek / Yanıt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {paginatedSessions.map((session) => (
                    <tr key={session.id} className="hover:bg-[#F8FAFC]/80">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <p className="font-semibold text-[#0F172A]">{session.botLabel}</p>
                        <p className="font-mono text-[11px] text-[#64748B]">
                          {session.botName} · {session.maskedIp}
                        </p>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        {session.isOnline ? (
                          <span className="inline-flex items-center gap-1.5 text-[#16A34A] font-semibold">
                            <span className="w-2 h-2 rounded-full bg-[#16A34A] animate-pulse" />
                            Sitede
                          </span>
                        ) : (
                          <span className="text-[#475569]">Ayrıldı</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums text-[#334155]">
                        {formatDateTimeTR(session.arrivedAt)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums text-[#334155]">
                        {session.isOnline ? 'Devam ediyor' : formatDateTimeTR(session.leftAt)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums text-[#475569]">
                        {formatDurationTR(session.durationSeconds)}
                      </td>
                      <td className="py-2.5 px-4 max-w-[260px]">
                        <div className="flex flex-wrap gap-1">
                          {session.paths.slice(0, 3).map((p) => (
                            <span
                              key={p}
                              className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#334155] truncate max-w-[160px]"
                              title={p}
                            >
                              {p}
                            </span>
                          ))}
                          {session.paths.length > 3 && (
                            <span className="text-[11px] text-[#64748B]">
                              +{session.paths.length - 3}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap font-mono tabular-nums">
                        <span className="text-[#0F172A] font-medium">{session.requestCount} istek</span>
                        <span className="text-[#64748B]"> · {session.avgDurationMs} ms · </span>
                        <span className={getHttpStatusClass(session.lastStatusCode)}>
                          {session.lastStatusCode}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                    <th className="py-2.5 px-4 font-medium">Zaman</th>
                    <th className="py-2.5 px-4 font-medium">Bot</th>
                    <th className="py-2.5 px-4 font-medium">URL / Sayfa</th>
                    <th className="py-2.5 px-4 font-medium">HTTP</th>
                    <th className="py-2.5 px-4 font-medium text-right">Süre / IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {paginatedEvents.map((ev) => (
                    <tr key={ev.id} className="hover:bg-[#F8FAFC]/80">
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono tabular-nums text-[#334155]">
                        {formatDateTimeTR(ev.timestamp)}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-semibold text-[#0F172A]">{ev.botLabel}</span>
                        <span className="font-mono text-[11px] text-[#64748B] ml-1.5">
                          ({ev.botName})
                        </span>
                      </td>
                      <td className="py-2.5 px-4 max-w-[300px]">
                        <span className="font-mono text-[11px] text-[#64748B] mr-1.5">
                          {ev.method}
                        </span>
                        <span
                          className="font-mono text-[11px] text-[#0F172A] truncate inline-block align-bottom max-w-[240px]"
                          title={ev.path}
                        >
                          {ev.path}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap font-mono font-semibold">
                        <span className={getHttpStatusClass(ev.statusCode)}>{ev.statusCode}</span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap font-mono tabular-nums text-[#64748B]">
                        {ev.durationMs} ms · {ev.maskedIp}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {botLogTotalPages > 1 && (
            <div className="flex items-center justify-between gap-3 pt-1 text-xs text-[#64748B]">
              <span className="tabular-nums">
                Sayfa {safeBotLogPage} / {botLogTotalPages} (Toplam {activeLogCount} kayıt)
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safeBotLogPage <= 1}
                  onClick={() => setBotLogPage((p) => Math.max(1, p - 1))}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  Önceki
                </button>
                <button
                  type="button"
                  disabled={safeBotLogPage >= botLogTotalPages}
                  onClick={() => setBotLogPage((p) => Math.min(botLogTotalPages, p + 1))}
                  className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                >
                  Sonraki
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* SECTION 1.5: White-Hat Bot Invitation & Indexing Automation */}
      {serverData?.automation && (
        <AdminSeoAutomationCard
          user={user}
          products={products}
          categories={categories}
          automation={serverData.automation}
          onUpdated={() => fetchSeoStatus(true)}
        />
      )}

      {/* SECTION 2: Key SEO Warnings & Actionable Recommendations */}
      <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#EA580C]" />
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Kilit SEO Uyarıları ve İyileştirme Önerileri
              </h2>
            </div>
            <p className="text-xs text-[#64748B]">
              Site teknik yapısı, ürün kataloğu ve bot tarama yanıtlarından derlenen öncelikli bulgular
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `Tümü (${audit.alerts.length})` },
                { id: 'critical', label: `Kritik (${audit.criticalCount})` },
                { id: 'warn', label: `Uyarı (${audit.warningCount})` },
                { id: 'info', label: `Bilgi (${audit.infoCount})` },
              ] as Array<{ id: AlertSeverityFilter; label: string }>
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setAlertFilter(f.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                  alertFilter === f.id
                    ? 'bg-[#0F172A] text-[#FFFFFF]'
                    : 'bg-[#FFFFFF] border border-[#E2E8F0] text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5">
          {filteredAlerts.length === 0 ? (
            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-5 flex items-center gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
              <div>
                <p className="text-sm font-semibold text-[#0F172A]">
                  Bu kategoride SEO uyarısı bulunmuyor
                </p>
                <p className="text-xs text-[#475569] mt-0.5">
                  Temel teknik etiketler, yapısal veriler ve katalog kontrolleri sağlıklı görünüyor.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredAlerts.map((alert) => {
                const isCritical = alert.severity === 'critical';
                const isWarn = alert.severity === 'warn';
                return (
                  <div
                    key={alert.id}
                    className={`rounded-xl border p-4 flex items-start gap-3 ${
                      isCritical
                        ? 'border-[#FECACA] bg-[#FEF2F2]/60'
                        : isWarn
                          ? 'border-[#FED7AA] bg-[#FFF7ED]/70'
                          : 'border-[#E2E8F0] bg-[#F8FAFC]'
                    }`}
                  >
                    {isCritical ? (
                      <AlertCircle className="w-4 h-4 text-[#8C2F2F] shrink-0 mt-0.5" />
                    ) : isWarn ? (
                      <AlertTriangle className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
                    ) : (
                      <Info className="w-4 h-4 text-[#475569] shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-semibold text-[#0F172A]">{alert.title}</p>
                        <span
                          className={`text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                            isCritical
                              ? 'bg-[#8C2F2F] text-[#FFFFFF]'
                              : isWarn
                                ? 'bg-[#EA580C] text-[#FFFFFF]'
                                : 'bg-[#E2E8F0] text-[#334155]'
                          }`}
                        >
                          {isCritical ? 'Kritik' : isWarn ? 'Uyarı' : 'Bilgi'}
                        </span>
                        <span className="text-[11px] text-[#64748B] capitalize">{alert.scope}</span>
                      </div>
                      <p className="text-xs text-[#334155] leading-relaxed">{alert.summary}</p>
                      <p className="text-xs text-[#475569] leading-relaxed">
                        <span className="font-semibold text-[#0F172A]">Öneri:</span>{' '}
                        {alert.recommendation}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* SECTION 3: Product-Level SEO Audit */}
      <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-[#EA580C]" />
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Ürün Bazlı SEO Denetimi ({audit.productIssues.length} ürün)
              </h2>
            </div>
            <p className="text-xs text-[#64748B]">
              Eksik görsel, kısa açıklama, başlık uzunluğu, kopya başlık/SKU ve stok sinyali kontrolleri
            </p>
          </div>
          <div className="text-xs text-[#475569] tabular-nums">
            Çoklu görselli ürün: {audit.stats.multiImageProductCount}/{products.length}
          </div>
        </div>

        {audit.productIssues.length === 0 ? (
          <div className="p-6 flex items-center gap-3 text-xs text-[#334155]">
            <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
            <span>
              Katalogdaki tüm ürünlerin başlık, açıklama, görsel, SKU ve stok SEO kriterleri uyumlu.
            </span>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC]/60 text-[#64748B]">
                    <th className="py-3 px-4 font-medium">Ürün</th>
                    <th className="py-3 px-4 font-medium">Önem</th>
                    <th className="py-3 px-4 font-medium">Tespit Edilen SEO Bulguları</th>
                    <th className="py-3 px-4 font-medium text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {paginatedProductIssues.map((item) => (
                    <tr key={item.product.id} className="hover:bg-[#F8FAFC]/80">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3 min-w-[220px]">
                          <div className="w-10 h-10 rounded-lg overflow-hidden border border-[#E2E8F0] shrink-0">
                            <ProductVisual
                              imageUrl={item.product.imageUrl}
                              svgVariant={item.product.svgVariant}
                              title={item.product.title}
                              category={item.product.category}
                              className="w-full h-full"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-[#0F172A] truncate max-w-[220px]">
                              {item.product.title}
                            </p>
                            <p className="font-mono text-[11px] text-[#64748B]">
                              {item.product.sku} · {item.product.category}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-semibold px-2 py-0.5 rounded ${
                            item.severity === 'critical'
                              ? 'bg-[#FEF2F2] text-[#8C2F2F]'
                              : item.severity === 'warn'
                                ? 'bg-[#FFF7ED] text-[#EA580C]'
                                : 'bg-[#F1F5F9] text-[#475569]'
                          }`}
                        >
                          {item.severity === 'critical'
                            ? 'Kritik'
                            : item.severity === 'warn'
                              ? 'Uyarı'
                              : 'Bilgi'}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <ul className="space-y-1 text-[#334155]">
                          {item.reasons.map((reason) => (
                            <li key={reason} className="leading-snug">
                              • {reason}
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => onEditProduct(item.product)}
                          className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Düzenle
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {productIssueTotalPages > 1 && (
              <div className="px-5 py-3 border-t border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between text-xs text-[#64748B]">
                <span className="tabular-nums">
                  Sayfa {safeProductIssuePage} / {productIssueTotalPages}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safeProductIssuePage <= 1}
                    onClick={() => setProductIssuePage((p) => Math.max(1, p - 1))}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Önceki
                  </button>
                  <button
                    type="button"
                    disabled={safeProductIssuePage >= productIssueTotalPages}
                    onClick={() => setProductIssuePage((p) => Math.min(productIssueTotalPages, p + 1))}
                    className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#334155] disabled:opacity-40 cursor-pointer inline-flex items-center gap-1"
                  >
                    Sonraki
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* SECTION 4: Technical SEO, SERP Preview & AI/GEO Endpoints */}
      {siteAudit && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Technical Checklist (7 cols) */}
          <div className="xl:col-span-7 border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#EA580C]" />
              <h2 className="text-sm font-semibold text-[#0F172A]">
                Teknik SEO & Yapay Zeka (GEO) Kontrol Listesi
              </h2>
            </div>
            <div className="divide-y divide-[#E2E8F0]">
              {siteAudit.technicalChecks.map((check) => (
                <div key={check.id} className="p-4 flex items-start gap-3">
                  {check.status === 'pass' ? (
                    <CheckCircle2 className="w-4 h-4 text-[#16A34A] shrink-0 mt-0.5" />
                  ) : check.status === 'warn' ? (
                    <AlertTriangle className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#8C2F2F] shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#0F172A]">{check.title}</p>
                      <span
                        className={`text-[11px] font-medium shrink-0 ${
                          check.status === 'pass'
                            ? 'text-[#16A34A]'
                            : check.status === 'warn'
                              ? 'text-[#EA580C]'
                              : 'text-[#8C2F2F]'
                        }`}
                      >
                        {check.status === 'pass'
                          ? 'Uygun'
                          : check.status === 'warn'
                            ? 'Dikkat'
                            : 'Eksik'}
                      </span>
                    </div>
                    <p className="text-xs text-[#334155]">{check.summary}</p>
                    <p className="text-[11px] text-[#64748B] break-words">{check.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right Column: Google SERP Preview, Schema Badges, Crawler Files (5 cols) */}
          <div className="xl:col-span-5 space-y-5">
            {/* Google SERP Preview */}
            <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-[#EA580C]" />
                  Google Arama Sonucu Önizlemesi
                </h3>
                <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                  {siteAudit.meta.titleLength} / {siteAudit.meta.descriptionLength} krk
                </span>
              </div>

              <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-1.5">
                <p className="text-[11px] text-[#475569] truncate">
                  {siteAudit.meta.canonical || siteAudit.baseUrl}
                </p>
                <p className="text-sm font-semibold text-[#1D4ED8] leading-snug">
                  {siteAudit.meta.title || 'Başlık tanımlı değil'}
                </p>
                <p className="text-xs text-[#475569] leading-relaxed">
                  {siteAudit.meta.description || 'Meta açıklama tanımlı değil'}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px]">
                <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
                  <p className="text-[#64748B]">Başlık Uzunluğu</p>
                  <p className="font-mono font-semibold text-[#0F172A] tabular-nums mt-0.5">
                    {siteAudit.meta.titleLength} krk{' '}
                    <span className="font-normal text-[#64748B]">(30–60 ideal)</span>
                  </p>
                </div>
                <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2">
                  <p className="text-[#64748B]">Açıklama Uzunluğu</p>
                  <p className="font-mono font-semibold text-[#0F172A] tabular-nums mt-0.5">
                    {siteAudit.meta.descriptionLength} krk{' '}
                    <span className="font-normal text-[#64748B]">(120–160 ideal)</span>
                  </p>
                </div>
              </div>
            </div>

            {/* Active Schemas & Crawler Endpoints */}
            <div className="border border-[#E2E8F0] rounded-xl bg-[#FFFFFF] p-5 space-y-4">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                  <FileCode2 className="w-4 h-4 text-[#EA580C]" />
                  Aktif Yapısal Veriler (Schema.org)
                </h3>
                <div className="flex flex-wrap gap-1.5">
                  {[...siteAudit.schemaTypes, ...siteAudit.dynamicSchemaTypes].map((schema) => (
                    <span
                      key={schema}
                      className="font-mono text-[11px] px-2 py-1 rounded-md bg-[#F8FAFC] border border-[#E2E8F0] text-[#334155]"
                    >
                      {schema}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                <h3 className="text-xs font-semibold text-[#0F172A] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#EA580C]" />
                  Bot & Yapay Zeka Dosyaları (Canlı Bağlantılar)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { label: 'robots.txt', desc: 'Tarayıcı izin kuralları', href: '/robots.txt' },
                    {
                      label: 'sitemap.xml',
                      desc: `${siteAudit.sitemapUrlCount} URL haritası`,
                      href: '/sitemap.xml',
                    },
                    { label: 'rss.xml', desc: 'Canlı ürün & tazelik akışı', href: '/rss.xml' },
                    { label: 'llms.txt', desc: 'Yapay zeka özet rehberi', href: '/llms.txt' },
                    {
                      label: 'llms-full.txt',
                      desc: 'Tam ürün & SSS verisi',
                      href: '/llms-full.txt',
                    },
                  ].map((item) => (
                    <a
                      key={item.href}
                      href={item.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:border-[#EA580C] transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-[#0F172A]">
                          {item.label}
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate">{item.desc}</p>
                      </div>
                      <ExternalLink className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                    </a>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-[#E2E8F0] space-y-1.5">
                <p className="text-xs font-semibold text-[#0F172A]">
                  Arama Motorlarından Gizlenen Özel Rotalar
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {['/api/*', ...siteAudit.privateRoutes].map((route) => (
                    <span
                      key={route}
                      className="font-mono text-[11px] px-2 py-0.5 rounded bg-[#FEF2F2] text-[#8C2F2F]"
                    >
                      {route}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
