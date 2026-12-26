import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type User } from '../lib/authClient';
import {
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  writeBatch,
  type DocumentSnapshot,
} from '../lib/firestoreCompat';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  BarChart3,
  Bell,
  Boxes,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ClipboardList,
  Clock,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileText,
  Globe,
  HandHeart,
  Headphones,
  History,
  ImagePlus,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  MessageCircle,
  MessageSquareText,
  Package,
  Pencil,
  Plus,
  PlusCircle,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Tags,
  Ticket,
  Trash2,
  Upload,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AdminRole,
  AdminSection,
  CategoryIconKey,
  CategoryRecord,
  InvoiceType,
  OrderItemRecord,
  OrderRecord,
  OrderSource,
  OrderStatus,
  OrderStatusHistoryEntry,
  PaymentStatus,
  Product,
  ProductCategory,
  ProductVariantOption,
  ReturnStatus,
  StoreInsight,
  StoreSettings,
} from '../types';
import { DEFAULT_CATEGORIES, SEED_PRODUCTS } from '../data/seedCatalog';
import { logAdminAction } from '../lib/adminAudit';
import { CATEGORY_ICON_LIST, getCategoryIcon } from '../lib/categoryIcons';
import { db, formatTRY, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatBytesTR,
  optimizeProductImage,
  SITE_IMAGE_MAX_EDGE,
} from '../lib/imageOptimizer';
import { logStockMovement, queueStockMovementInBatch } from '../lib/stockLedger';
import {
  checkReviewCustomerSeedStatus,
  syncAllReviewsAndCustomersToFirestore,
  type ReviewSeedStatus,
} from '../lib/reviewSeedSync';
import { DEFAULT_STORE_SETTINGS } from '../lib/storeSettings';
import {
  estimateVariantOptionsFromLabels,
  getProductPriceRange,
  getProductVariantOptions,
} from '../lib/productVariants';
import {
  ADMIN_ROLE_LABELS,
  canAccessAdminSection,
  INVOICE_TYPES,
  isSafeHttpUrl,
  PAYMENT_STATUSES,
  PRODUCT_LIMITS,
  sanitizeSku,
  sanitizeSlugId,
  SHIPPING_CARRIERS,
  TAX_RATES,
  validateCategoryForm,
  validateProductForm,
} from '../lib/validation';
import { isValidTrackingCodeFormat } from '../lib/orderTracking';
import {
  extractErrorCode,
  getErrorLogs,
  recordErrorLog,
  subscribeErrorLogs,
} from '../lib/errorLogs';
import { AdminSeoPanel } from './AdminSeoPanel';
import { AdminWomenApplicationsPanel } from './AdminWomenApplicationsPanel';
import { ProductVisual } from './ProductVisual';
import { AdminAuditLogPanel } from './admin/AdminAuditLogPanel';
import { AdminErrorLogsPanel } from './admin/AdminErrorLogsPanel';
import { AdminBulkPickingModal } from './admin/AdminBulkPickingModal';
import { AdminCmsPagesPanel } from './admin/AdminCmsPagesPanel';
import { AdminCommandPalette } from './admin/AdminCommandPalette';
import { AdminCouponsPanel } from './admin/AdminCouponsPanel';
import { AdminCsvImportModal } from './admin/AdminCsvImportModal';
import { AdminManualOrderModal } from './admin/AdminManualOrderModal';
import { AdminOverviewSection } from './admin/AdminOverviewSection';
import { AdminCustomersAndRolesPanel } from './admin/AdminCustomersAndRolesPanel';
import { AdminOrderPrintModal } from './admin/AdminOrderModals';
import { AdminProductAnalyticsPanel } from './admin/AdminProductAnalyticsPanel';
import { AdminReturnsPanel } from './admin/AdminReturnsPanel';
import { AdminReviewsPanel } from './admin/AdminReviewsPanel';
import { AdminStockLedgerTab } from './admin/AdminStockLedgerTab';
import { AdminStorefrontSettingsPanel } from './admin/AdminStorefrontSettingsPanel';
import { AdminSupportPanel } from './admin/AdminSupportPanel';

interface AdminViewProps {
  user: User | null;
  isAdmin: boolean;
  adminRole?: AdminRole;
  products: Product[];
  categories: CategoryRecord[];
  catalogSynced: boolean;
  categoriesSynced: boolean;
  storeSettings?: StoreSettings;
  onStoreSettingsChanged?: (next: StoreSettings) => void;
  onOpenStore?: () => void;
  onSignOut?: () => void;
  onPreviewProduct?: (product: Product) => void;
  onSignIn: () => Promise<void>;
  onCatalogChanged: () => Promise<void>;
  onCategoriesChanged: () => Promise<void>;
  onProductStatsChanged?: () => Promise<void> | void;
}

type StockFilter = 'all' | 'low' | 'out';
type ProductSortKey = 'title' | 'price' | 'stock' | 'category' | 'createdAt';

const ORDER_STATUSES: OrderStatus[] = [
  'Hazırlanıyor',
  'Kargoda',
  'Teslim Edildi',
  'İptal Edildi',
];

const MIN_IMAGE_SLOTS = 5;
const MAX_IMAGE_SLOTS = 8;

function isSafeImageUrl(raw: string): boolean {
  const clean = raw.trim();
  if (!clean || clean.length > PRODUCT_LIMITS.imageUrlMax) return false;
  return /^\/[^/].*/.test(clean) || /^https?:\/\/.+/.test(clean);
}

function formatProductSaveError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const message = err instanceof Error ? err.message : String(err || '');
  const lower = `${code} ${message}`.toLowerCase();

  if (lower.includes('permission-denied') || lower.includes('insufficient permissions')) {
    return `Ürün kaydedilirken yetki/kural hatası oluştu (permission-denied). Oturumunuzu yenileyip tekrar deneyin veya görsel/alan değerlerini kontrol edin.`;
  }
  if (lower.includes('unauthenticated')) {
    return 'Oturum süreniz dolmuş olabilir (unauthenticated). Lütfen çıkış yapıp tekrar giriş yapın.';
  }
  if (lower.includes('resource-exhausted') || lower.includes('quota')) {
    return 'Günlük veritabanı yazma kotası doldu (resource-exhausted). Kota yenilendikten sonra tekrar deneyin.';
  }
  if (lower.includes('not-found')) {
    return 'Güncellenmek istenen ürün veritabanında bulunamadı (not-found). Sayfayı yenileyip tekrar deneyin.';
  }
  if (lower.includes('invalid-argument')) {
    return `Geçersiz ürün verisi gönderildi (invalid-argument). Görsel bağlantısı ve sayısal alanları kontrol edin.`;
  }
  if (lower.includes('unavailable') || lower.includes('deadline-exceeded') || lower.includes('network')) {
    return 'Veritabanına şu anda ulaşılamıyor. İnternet bağlantınızı kontrol edip tekrar deneyin.';
  }
  const detail = code ? ` (${code})` : message ? ` (${message.slice(0, 140)})` : '';
  return `Ürün kaydedilirken bir hata oluştu${detail}.`;
}

function normalizeImageSlots(primary: string, extras?: string[]): string[] {
  const list: string[] = [];
  if (primary?.trim()) list.push(primary.trim());
  if (Array.isArray(extras)) {
    for (const url of extras) {
      const clean = String(url || '').trim();
      if (clean && !list.includes(clean)) {
        list.push(clean);
      }
    }
  }
  while (list.length < MIN_IMAGE_SLOTS) list.push('');
  return list.slice(0, MAX_IMAGE_SLOTS);
}

const EMPTY_FORM = {
  title: '',
  category: 'Bal & Kahvaltılık' as ProductCategory,
  sku: '',
  price: 450,
  compareAtPrice: 0,
  costPrice: 0,
  taxRate: 10,
  barcode: '',
  weightGrams: 0,
  seoTitle: '',
  seoDescription: '',
  stock: 15,
  description: '',
  material: '',
  dimensions: '',
  badge: '',
  variantsText: '500 g, 1 kg',
  variantOptions: [
    { label: '500 g', price: 450, stock: 15 },
    { label: '1 kg', price: 850, stock: 10 },
  ] as ProductVariantOption[],
  isWomenCraft: false,
  imageUrl: '',
  imageUrls: ['', '', '', '', ''],
  svgVariant: '',
  active: true,
  featured: true,
};

function buildWhatsAppOrderMessage(order: OrderRecord): string {
  const parts = [
    `Merhaba ${order.customerName}, Rizeden.net siparişiniz (${order.orderNumber}) hakkında bilgilendirme:`,
    `Sipariş Durumu: ${order.status}`,
  ];
  if (order.trackingCode) parts.push(`Site Takip Kodu: ${order.trackingCode}`);
  if (order.carrier) parts.push(`Kargo Firması: ${order.carrier}`);
  if (order.cargoTrackingNumber) parts.push(`Kargo Takip No: ${order.cargoTrackingNumber}`);
  if (order.cargoTrackingUrl) parts.push(`Takip Linki: ${order.cargoTrackingUrl}`);
  if (order.estimatedDelivery) parts.push(`Tahmini Teslim: ${order.estimatedDelivery}`);
  parts.push(`Toplam Tutar: ${formatTRY(order.total)}`);
  parts.push('Rize’nin en taze yöresel lezzetlerini tercih ettiğiniz için teşekkür ederiz.');
  return parts.join('\n');
}

function buildWhatsAppUrl(phone: string, message: string): string | null {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 10) return null;
  let normalized = digits;
  if (normalized.length === 10 && normalized.startsWith('5')) {
    normalized = `90${normalized}`;
  } else if (normalized.length === 11 && normalized.startsWith('05')) {
    normalized = `9${normalized}`;
  }
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

function getOrderStatusColor(status: OrderStatus): string {
  switch (status) {
    case 'Teslim Edildi':
      return 'text-[#16A34A]';
    case 'Kargoda':
      return 'text-[#EA580C]';
    case 'İptal Edildi':
      return 'text-[#8C2F2F]';
    default:
      return 'text-[#D97706]';
  }
}

function getStockLabel(stock: number): { label: string; colorClass: string } {
  if (stock <= 0) return { label: 'Tükendi', colorClass: 'text-[#8C2F2F]' };
  if (stock <= 10) return { label: 'Kritik', colorClass: 'text-[#D97706]' };
  return { label: 'Yeterli', colorClass: 'text-[#16A34A]' };
}

function buildPaginationItems(currentPage: number, totalPages: number): Array<number | 'ellipsis'> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, idx) => idx + 1);
  }
  const items: Array<number | 'ellipsis'> = [1];
  let start = Math.max(2, currentPage - 1);
  let end = Math.min(totalPages - 1, currentPage + 1);
  if (currentPage <= 3) {
    end = Math.max(end, 4);
  }
  if (currentPage >= totalPages - 2) {
    start = Math.min(start, totalPages - 3);
  }
  if (start > 2) items.push('ellipsis');
  for (let p = start; p <= end; p += 1) {
    items.push(p);
  }
  if (end < totalPages - 1) items.push('ellipsis');
  items.push(totalPages);
  return items;
}

interface AdminPaginationBarProps {
  currentPage: number;
  totalItems: number;
  unfilteredTotal?: number;
  pageSize: number;
  pageSizeOptions?: number[];
  itemLabel: string;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

function AdminPaginationBar({
  currentPage,
  totalItems,
  unfilteredTotal,
  pageSize,
  pageSizeOptions = [10, 20, 50],
  itemLabel,
  onPageChange,
  onPageSizeChange,
}: AdminPaginationBarProps) {
  if (totalItems === 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const rangeStart = (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, totalItems);
  const pageItems = buildPaginationItems(safePage, totalPages);

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#64748B]">
        <p className="tabular-nums">
          <span className="font-semibold text-[#0F172A]">
            {rangeStart}–{rangeEnd}
          </span>{' '}
          / <span className="font-semibold text-[#0F172A]">{totalItems}</span> {itemLabel}
          {typeof unfilteredTotal === 'number' && unfilteredTotal !== totalItems && (
            <span> (toplam {unfilteredTotal})</span>
          )}
        </p>

        <label className="inline-flex items-center gap-1.5">
          <span>Sayfa başına:</span>
          <select
            aria-label="Sayfa başına kayıt sayısı"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="px-2 py-1 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-mono tabular-nums text-[#0F172A] focus:outline-none focus:border-[#EA580C] cursor-pointer"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </div>

      {totalPages > 1 && (
        <nav aria-label="Sayfalama" className="flex items-center gap-1 self-start sm:self-auto">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(safePage - 1)}
            aria-label="Önceki sayfa"
            className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-[#E2E8F0] disabled:hover:text-[#334155] inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Önceki</span>
          </button>

          <div className="flex items-center gap-1">
            {pageItems.map((item, idx) =>
              item === 'ellipsis' ? (
                <span
                  key={`ellipsis-${idx}`}
                  aria-hidden="true"
                  className="w-7 h-8 inline-flex items-center justify-center text-xs text-[#94A3B8] select-none"
                >
                  …
                </span>
              ) : (
                <button
                  key={item}
                  type="button"
                  onClick={() => onPageChange(item)}
                  aria-label={`Sayfa ${item}`}
                  aria-current={item === safePage ? 'page' : undefined}
                  className={`min-w-[32px] h-8 px-2 rounded-lg border text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                    item === safePage
                      ? 'bg-[#EA580C] border-[#EA580C] text-[#FFFFFF] font-semibold'
                      : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C]'
                  }`}
                >
                  {item}
                </button>
              ),
            )}
          </div>

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(safePage + 1)}
            aria-label="Sonraki sayfa"
            className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:border-[#EA580C] hover:text-[#EA580C] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:border-[#E2E8F0] disabled:hover:text-[#334155] inline-flex items-center gap-1 transition-colors cursor-pointer"
          >
            <span className="hidden md:inline">Sonraki</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </nav>
      )}
    </div>
  );
}

export function AdminView({
  user,
  isAdmin,
  adminRole = 'super_admin',
  products,
  categories,
  catalogSynced,
  categoriesSynced,
  storeSettings,
  onStoreSettingsChanged,
  onOpenStore,
  onSignOut,
  onPreviewProduct,
  onSignIn,
  onCatalogChanged,
  onCategoriesChanged,
  onProductStatsChanged,
}: AdminViewProps) {
  const [activeSection, setActiveSection] = useState<AdminSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openNavGroups, setOpenNavGroups] = useState<Record<string, boolean>>({
    catalog: true,
    customers: false,
    system: false,
  });

  const toggleNavGroup = (groupKey: string) => {
    setOpenNavGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  // Product editor state
  const [form, setForm] = useState(EMPTY_FORM);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [aiIdea, setAiIdea] = useState('');
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState('');
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [syncingVariantPrices, setSyncingVariantPrices] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const hydratedVariantProducts = useMemo(
    () => products.filter((p) => p.fromFirestore && p.variantOptionsHydrated),
    [products],
  );

  // Product image upload & optimization state
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadingSlotIndex, setUploadingSlotIndex] = useState<number | null>(null);
  const [dragOverGallery, setDragOverGallery] = useState(false);
  const [lastUploadStats, setLastUploadStats] = useState('');

  // Category management state
  const [categorySearch, setCategorySearch] = useState('');
  const [editingCategory, setEditingCategory] = useState<CategoryRecord | null>(null);
  const [categoryForm, setCategoryForm] = useState<{
    name: string;
    subtitle: string;
    icon: CategoryIconKey;
    sortOrder: number;
  }>({
    name: '',
    subtitle: '',
    icon: 'tag',
    sortOrder: categories.length,
  });
  const [savingCategory, setSavingCategory] = useState(false);
  const [deletingCategoryId, setDeletingCategoryId] = useState<string | null>(null);
  const [confirmDeleteCategoryId, setConfirmDeleteCategoryId] = useState<string | null>(null);

  const [reassignTargetByCat, setReassignTargetByCat] = useState<Record<string, string>>({});

  // Product list filters, sorting, bulk actions & pagination
  const [productSearch, setProductSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'Tümü' | ProductCategory>('Tümü');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');
  const [productSortBy, setProductSortBy] = useState<ProductSortKey>('createdAt');
  const [productSortDir, setProductSortDir] = useState<'asc' | 'desc'>('desc');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [bulkPriceDeltaPct, setBulkPriceDeltaPct] = useState('');
  const [bulkActionBusy, setBulkActionBusy] = useState(false);
  const [editorDirty, setEditorDirty] = useState(false);
  const [pendingNavSection, setPendingNavSection] = useState<AdminSection | null>(null);
  const [productsPage, setProductsPage] = useState(1);
  const [productsPageSize, setProductsPageSize] = useState(10);

  // Category list pagination
  const [categoriesPage, setCategoriesPage] = useState(1);
  const [categoriesPageSize, setCategoriesPageSize] = useState(10);

  // Inline inventory updates & pagination
  const [stockDrafts, setStockDrafts] = useState<Record<string, number>>({});
  const [updatingStockId, setUpdatingStockId] = useState<string | null>(null);
  const [inventorySearch, setInventorySearch] = useState('');
  const [inventoryPage, setInventoryPage] = useState(1);
  const [inventoryPageSize, setInventoryPageSize] = useState(10);

  // Orders state, cursor pagination & shipping meta
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [totalOrdersCount, setTotalOrdersCount] = useState<number>(0);
  const [ordersCursor, setOrdersCursor] = useState<DocumentSnapshot | null>(null);
  const [hasMoreOrders, setHasMoreOrders] = useState(false);
  const [loadingMoreOrders, setLoadingMoreOrders] = useState(false);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersLoaded, setOrdersLoaded] = useState(false);
  const [orderStatusFilter, setOrderStatusFilter] = useState<'Tümü' | OrderStatus>('Tümü');
  const [orderSearch, setOrderSearch] = useState('');
  const [ordersPage, setOrdersPage] = useState(1);
  const [ordersPageSize, setOrdersPageSize] = useState(10);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);
  const [itemsByOrder, setItemsByOrder] = useState<Record<string, OrderItemRecord[]>>({});
  const [loadingItemsId, setLoadingItemsId] = useState<string | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  const [orderMetaDrafts, setOrderMetaDrafts] = useState<
    Record<
      string,
      {
        carrier: string;
        cargoTrackingNumber: string;
        cargoTrackingUrl: string;
        estimatedDelivery: string;
        adminNote: string;
        cancelReason: string;
        paymentStatus: PaymentStatus;
        invoiceType: InvoiceType;
        invoiceTitle: string;
        invoiceTaxNumber: string;
        invoiceTaxOffice: string;
        invoiceNumber: string;
      }
    >
  >({});
  const [printingOrderId, setPrintingOrderId] = useState<string | null>(null);
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [bulkOrderBusy, setBulkOrderBusy] = useState(false);
  const [bulkPickingOpen, setBulkPickingOpen] = useState(false);
  const [manualOrderModalOpen, setManualOrderModalOpen] = useState(false);
  const [csvImportModalOpen, setCsvImportModalOpen] = useState(false);
  const [inventoryTab, setInventoryTab] = useState<'quick' | 'ledger'>('quick');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [copiedWhatsAppOrderId, setCopiedWhatsAppOrderId] = useState<string | null>(null);

  // Sidebar live badge counters
  const [womenPendingCount, setWomenPendingCount] = useState(0);
  const [pendingReviewsCount, setPendingReviewsCount] = useState(0);
  const [reviewSeedStatus, setReviewSeedStatus] = useState<ReviewSeedStatus | null>(null);
  const [syncingReviewsSeed, setSyncingReviewsSeed] = useState(false);
  const [reviewSyncProgress, setReviewSyncProgress] = useState('');
  const [openSupportCount, setOpenSupportCount] = useState(0);

  // Global Ctrl+K / Cmd+K quick search palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const workspaceContentRef = useRef<HTMLDivElement | null>(null);

  // AI Insights state
  const [insightsHeadline, setInsightsHeadline] = useState('');
  const [insights, setInsights] = useState<StoreInsight[]>([]);
  const [insightsLoading, setInsightsLoading] = useState(false);

  // Global feedback banners
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [errorLogsCount, setErrorLogsCount] = useState<number>(() => getErrorLogs().length);
  const [dbHealth, setDbHealth] = useState<{
    mode: 'postgres' | 'local';
    configured: boolean;
    connected: boolean;
    strict: boolean;
    reason?: string;
  } | null>(null);
  const [dbHealthLoading, setDbHealthLoading] = useState(false);

  const loadDbHealth = useCallback(async () => {
    setDbHealthLoading(true);
    try {
      const res = await fetch('/api/db/health', { cache: 'no-store' });
      if (!res.ok) throw new Error('health-check-failed');
      const data = await res.json();
      setDbHealth({
        mode: data.mode === 'postgres' ? 'postgres' : 'local',
        configured: Boolean(data.configured),
        connected: Boolean(data.connected),
        strict: Boolean(data.strict),
        reason: typeof data.reason === 'string' ? data.reason : undefined,
      });
    } catch {
      setDbHealth(null);
    } finally {
      setDbHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeSection === 'settings') {
      void loadDbHealth();
    }
  }, [activeSection, loadDbHealth]);

  useEffect(() => {
    setErrorLogsCount(getErrorLogs().length);
    return subscribeErrorLogs((entries) => setErrorLogsCount(entries.length));
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(''), 4500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const mapOrderDoc = useCallback((d: DocumentSnapshot): OrderRecord => {
    const data = (d.data() || {}) as Record<string, unknown>;
    const toDateSafe = (val: unknown): Date | null => {
      if (val && typeof (val as { toDate?: () => Date }).toDate === 'function') {
        return (val as { toDate: () => Date }).toDate();
      }
      return null;
    };
    const rawHistory = Array.isArray(data.statusHistory)
      ? data.statusHistory
          .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
          .map((h) => ({
            status: String(h.status || ''),
            at: String(h.at || ''),
            ...(h.note ? { note: String(h.note) } : {}),
            ...(h.actor ? { actor: String(h.actor) } : {}),
          }))
          .filter((h) => h.status && h.at)
      : undefined;
    return {
      id: d.id,
      orderNumber: String(data.orderNumber || d.id),
      userId: String(data.userId || ''),
      isGuest: Boolean(data.isGuest),
      trackingCode: data.trackingCode ? String(data.trackingCode) : undefined,
      customerName: String(data.customerName || ''),
      customerPhone: String(data.customerPhone || ''),
      shippingAddress: String(data.shippingAddress || ''),
      shippingCity: String(data.shippingCity || ''),
      postalCode: String(data.postalCode || ''),
      paymentMethod: data.paymentMethod as OrderRecord['paymentMethod'],
      paymentStatus: data.paymentStatus ? (String(data.paymentStatus) as PaymentStatus) : undefined,
      status: data.status as OrderStatus,
      returnStatus: data.returnStatus ? (String(data.returnStatus) as ReturnStatus) : undefined,
      returnReason: data.returnReason ? String(data.returnReason) : undefined,
      refundAmount:
        data.refundAmount !== undefined && Number.isFinite(Number(data.refundAmount))
          ? Number(data.refundAmount)
          : undefined,
      invoiceType: data.invoiceType ? (String(data.invoiceType) as InvoiceType) : undefined,
      invoiceTitle: data.invoiceTitle ? String(data.invoiceTitle) : undefined,
      invoiceTaxNumber: data.invoiceTaxNumber ? String(data.invoiceTaxNumber) : undefined,
      invoiceTaxOffice: data.invoiceTaxOffice ? String(data.invoiceTaxOffice) : undefined,
      invoiceNumber: data.invoiceNumber ? String(data.invoiceNumber) : undefined,
      source: data.source ? (String(data.source) as OrderSource) : undefined,
      statusHistory: rawHistory && rawHistory.length > 0 ? rawHistory : undefined,
      subtotal: Number(data.subtotal) || 0,
      shippingFee: Number(data.shippingFee) || 0,
      discountAmount: Number(data.discountAmount) || 0,
      couponCode: data.couponCode ? String(data.couponCode) : undefined,
      total: Number(data.total) || 0,
      itemCount: Number(data.itemCount) || 1,
      customerNote: data.customerNote ? String(data.customerNote) : undefined,
      adminNote: data.adminNote ? String(data.adminNote) : undefined,
      carrier: data.carrier ? String(data.carrier) : undefined,
      cargoTrackingNumber: data.cargoTrackingNumber ? String(data.cargoTrackingNumber) : undefined,
      cargoTrackingUrl: data.cargoTrackingUrl ? String(data.cargoTrackingUrl) : undefined,
      estimatedDelivery: data.estimatedDelivery ? String(data.estimatedDelivery) : undefined,
      cancelReason: data.cancelReason ? String(data.cancelReason) : undefined,
      stockAdjusted: data.stockAdjusted === true,
      createdAt: toDateSafe(data.createdAt),
      updatedAt: toDateSafe(data.updatedAt),
    };
  }, []);

  const loadOrders = useCallback(async () => {
    if (!user || !isAdmin) return;
    if (!canAccessAdminSection(adminRole, 'orders')) {
      setOrdersLoaded(true);
      return;
    }
    setOrdersLoading(true);
    try {
      const ORDERS_PAGE_FETCH = 200;
      const [snap, countSnap] = await Promise.all([
        getDocs(query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(ORDERS_PAGE_FETCH))),
        getCountFromServer(collection(db, 'orders')).catch(() => null),
      ]);
      const mapped = snap.docs.map(mapOrderDoc);
      setOrders(mapped);
      setOrdersCursor(snap.docs[snap.docs.length - 1] ?? null);
      setHasMoreOrders(snap.docs.length === ORDERS_PAGE_FETCH);
      setTotalOrdersCount(countSnap ? countSnap.data().count : mapped.length);
      setOrderMetaDrafts((prev) => {
        const next = { ...prev };
        for (const o of mapped) {
          if (!next[o.id]) {
            next[o.id] = {
              carrier: o.carrier || '',
              cargoTrackingNumber: o.cargoTrackingNumber || '',
              cargoTrackingUrl: o.cargoTrackingUrl || '',
              estimatedDelivery: o.estimatedDelivery || '',
              adminNote: o.adminNote || '',
              cancelReason: o.cancelReason || '',
              paymentStatus: o.paymentStatus || 'Ödeme Bekliyor',
              invoiceType: o.invoiceType || 'Bireysel',
              invoiceTitle: o.invoiceTitle || '',
              invoiceTaxNumber: o.invoiceTaxNumber || '',
              invoiceTaxOffice: o.invoiceTaxOffice || '',
              invoiceNumber: o.invoiceNumber || '',
            };
          }
        }
        return next;
      });
      setOrdersLoaded(true);
    } catch (err) {
      setErrorMsg('Siparişler yüklenirken bir hata oluştu. Lütfen yenilemeyi deneyin.');
      try {
        handleFirestoreError(err, OperationType.LIST, 'orders');
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setOrdersLoading(false);
    }
  }, [user, isAdmin, adminRole, mapOrderDoc]);

  const loadMoreOrders = useCallback(async () => {
    if (!user || !isAdmin || !canAccessAdminSection(adminRole, 'orders') || !ordersCursor || loadingMoreOrders) {
      return;
    }
    setLoadingMoreOrders(true);
    try {
      const ORDERS_PAGE_FETCH = 200;
      const snap = await getDocs(
        query(
          collection(db, 'orders'),
          orderBy('createdAt', 'desc'),
          startAfter(ordersCursor),
          limit(ORDERS_PAGE_FETCH),
        ),
      );
      const mapped = snap.docs.map(mapOrderDoc);
      setOrders((prev) => {
        const existingIds = new Set(prev.map((o) => o.id));
        return [...prev, ...mapped.filter((o) => !existingIds.has(o.id))];
      });
      setOrdersCursor(snap.docs[snap.docs.length - 1] ?? null);
      setHasMoreOrders(snap.docs.length === ORDERS_PAGE_FETCH);
    } catch {
      setErrorMsg('Ek siparişler yüklenemedi.');
    } finally {
      setLoadingMoreOrders(false);
    }
  }, [user, isAdmin, adminRole, ordersCursor, loadingMoreOrders, mapOrderDoc]);

  const loadSidebarBadgeCounts = useCallback(async () => {
    if (!user || !isAdmin) return;
    try {
      const [womenSnap, reviewsSnap, supportSnap] = await Promise.all([
        canAccessAdminSection(adminRole, 'women-applications')
          ? getDocs(query(collection(db, 'womenProducerApplications'), limit(200))).catch(() => null)
          : Promise.resolve(null),
        canAccessAdminSection(adminRole, 'reviews')
          ? getDocs(query(collection(db, 'reviews'), limit(600))).catch(() => null)
          : Promise.resolve(null),
        canAccessAdminSection(adminRole, 'support')
          ? getDocs(query(collection(db, 'supportRequests'), limit(200))).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (womenSnap) {
        setWomenPendingCount(
          womenSnap.docs.filter((d) => String(d.data().status || '') === 'Yeni Başvuru').length,
        );
      }
      if (reviewsSnap) {
        setPendingReviewsCount(reviewsSnap.docs.filter((d) => d.data().approved !== true).length);
      }
      if (supportSnap) {
        setOpenSupportCount(
          supportSnap.docs.filter((d) => {
            const st = String(d.data().status || '');
            return st === 'Yanıt Bekliyor' || st === 'İnceleniyor';
          }).length,
        );
      }
    } catch {
      // Non-blocking badge fetch
    }
    if (adminRole === 'super_admin') {
      try {
        const status = await checkReviewCustomerSeedStatus(products);
        setReviewSeedStatus(status);
      } catch {
        // Non-blocking status check
      }
    }
  }, [user, isAdmin, adminRole, products]);

  const handleSyncReviewsAndCustomers = async () => {
    if (!user || !isAdmin || adminRole !== 'super_admin' || syncingReviewsSeed) return;
    setSyncingReviewsSeed(true);
    setErrorMsg('');
    setFeedback('');
    setReviewSyncProgress('Başlatılıyor…');
    try {
      const result = await syncAllReviewsAndCustomersToFirestore(user, products, {
        canSeedProducts: true,
        onCatalogSeeded: onCatalogChanged,
        onProgress: setReviewSyncProgress,
      });
      await loadSidebarBadgeCounts();
      setFeedback(
        result.usersCreated === 0 && result.reviewsCreated === 0
          ? 'Tüm yorumlar ve müşteri profilleri zaten veritabanında güncel.'
          : `${result.usersCreated} müşteri hesabı ve ${result.reviewsCreated} yorum${
              result.productsCreated > 0 ? ` (${result.productsCreated} ürünle birlikte)` : ''
            } sisteme işlendi.`,
      );
    } catch (err) {
      let detail = '';
      if (err instanceof Error && err.message) {
        try {
          const parsed = JSON.parse(err.message) as { path?: string; error?: string };
          if (parsed.path || parsed.error) {
            detail = ` (${parsed.path ?? ''}${parsed.path && parsed.error ? ': ' : ''}${parsed.error ?? ''})`;
          }
        } catch {
          detail = ` (${err.message})`;
        }
      }
      setErrorMsg(`Yorum ve müşteri aktarımı sırasında bir hata oluştu${detail}`);
    } finally {
      setSyncingReviewsSeed(false);
      setReviewSyncProgress('');
    }
  };

  useEffect(() => {
    if (user && isAdmin && !ordersLoaded) {
      void loadOrders();
      void loadSidebarBadgeCounts();
    }
  }, [user, isAdmin, ordersLoaded, loadOrders, loadSidebarBadgeCounts]);

  // Silently sync live catalog snapshot to server sitemap.xml / rss.xml / llms.txt & anti-spam IndexNow queue
  const lastSeoSyncFingerprintRef = useRef('');
  useEffect(() => {
    if (!user || !isAdmin || products.length === 0) return;
    const fingerprint = `${products
      .map(
        (p) =>
          `${p.id}:${p.title}:${p.category}:${p.price}:${p.stock > 0 ? 1 : 0}:${p.active ? 1 : 0}:${p.imageUrl}`,
      )
      .join('|')}#${categories.map((c) => c.name).join(',')}`;
    if (fingerprint === lastSeoSyncFingerprintRef.current) return;

    const timer = setTimeout(async () => {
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
        if (res.ok) {
          lastSeoSyncFingerprintRef.current = fingerprint;
        }
      } catch {
        // Non-blocking background SEO sync
      }
    }, 2000);

    return () => clearTimeout(timer);
  }, [user, isAdmin, products, categories]);

  // Derived metrics
  const totalInventoryValue = useMemo(
    () => products.reduce((sum, p) => sum + p.price * p.stock, 0),
    [products],
  );
  const lowStockProducts = useMemo(
    () => products.filter((p) => p.stock <= 10).sort((a, b) => a.stock - b.stock),
    [products],
  );
  const pendingOrdersCount = useMemo(
    () => orders.filter((o) => o.status === 'Hazırlanıyor').length,
    [orders],
  );
  const openReturnsCount = useMemo(
    () =>
      orders.filter(
        (o) =>
          o.returnStatus &&
          (o.returnStatus === 'İade Talep Edildi' ||
            o.returnStatus === 'İnceleniyor' ||
            o.returnStatus === 'İade Onaylandı'),
      ).length,
    [orders],
  );

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLocaleLowerCase('tr-TR');
    const list = products.filter((p) => {
      if (categoryFilter !== 'Tümü' && p.category !== categoryFilter) return false;
      if (stockFilter === 'low' && (p.stock <= 0 || p.stock > 10)) return false;
      if (stockFilter === 'out' && p.stock > 0) return false;
      if (q) {
        const hay = `${p.title} ${p.sku} ${p.category}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const mult = productSortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      if (productSortBy === 'createdAt') {
        const aTime = a.createdAt ?? 0;
        const bTime = b.createdAt ?? 0;
        if (aTime !== bTime) return (aTime - bTime) * mult;
        return a.title.localeCompare(b.title, 'tr-TR');
      }
      if (productSortBy === 'price') return (a.price - b.price) * mult;
      if (productSortBy === 'stock') return (a.stock - b.stock) * mult;
      if (productSortBy === 'category') {
        return a.category.localeCompare(b.category, 'tr-TR') * mult;
      }
      return a.title.localeCompare(b.title, 'tr-TR') * mult;
    });
  }, [products, productSearch, categoryFilter, stockFilter, productSortBy, productSortDir]);

  const sortedInventoryProducts = useMemo(() => {
    const q = inventorySearch.trim().toLocaleLowerCase('tr-TR');
    return [...products]
      .filter((p) => {
        if (!q) return true;
        return `${p.title} ${p.sku} ${p.category}`.toLocaleLowerCase('tr-TR').includes(q);
      })
      .sort((a, b) => a.stock - b.stock);
  }, [products, inventorySearch]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLocaleLowerCase('tr-TR');
    return orders.filter((o) => {
      if (orderStatusFilter !== 'Tümü' && o.status !== orderStatusFilter) return false;
      if (q) {
        const hay = `${o.orderNumber} ${o.trackingCode || ''} ${o.customerName} ${o.shippingCity}`.toLocaleLowerCase('tr-TR');
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, orderStatusFilter, orderSearch]);

  const categoryNames = useMemo(() => categories.map((c) => c.name), [categories]);

  const categoryBreakdown = useMemo(() => {
    const orderedNames = [...categoryNames];
    for (const p of products) {
      if (p.category && !orderedNames.includes(p.category)) {
        orderedNames.push(p.category);
      }
    }
    return orderedNames.map((category) => {
      const items = products.filter((p) => p.category === category);
      const totalStock = items.reduce((s, p) => s + p.stock, 0);
      const totalValue = items.reduce((s, p) => s + p.price * p.stock, 0);
      return { category, count: items.length, totalStock, totalValue };
    });
  }, [products, categoryNames]);

  const filteredCategories = useMemo(() => {
    const q = categorySearch.trim().toLocaleLowerCase('tr-TR');
    if (!q) return categories;
    return categories.filter((c) =>
      `${c.name} ${c.subtitle}`.toLocaleLowerCase('tr-TR').includes(q),
    );
  }, [categories, categorySearch]);

  // Reset pagination when filters or page sizes change
  useEffect(() => {
    setProductsPage(1);
  }, [productSearch, categoryFilter, stockFilter, productsPageSize]);

  useEffect(() => {
    setCategoriesPage(1);
  }, [categorySearch, categoriesPageSize]);

  useEffect(() => {
    setInventoryPage(1);
  }, [inventorySearch, inventoryPageSize]);

  useEffect(() => {
    setOrdersPage(1);
  }, [orderSearch, orderStatusFilter, ordersPageSize]);

  // Clamp current page when item counts shrink (e.g. after deletions)
  const productsTotalPages = Math.max(1, Math.ceil(filteredProducts.length / productsPageSize));
  const safeProductsPage = Math.min(productsPage, productsTotalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safeProductsPage - 1) * productsPageSize;
    return filteredProducts.slice(start, start + productsPageSize);
  }, [filteredProducts, safeProductsPage, productsPageSize]);

  const categoriesTotalPages = Math.max(1, Math.ceil(filteredCategories.length / categoriesPageSize));
  const safeCategoriesPage = Math.min(categoriesPage, categoriesTotalPages);
  const paginatedCategories = useMemo(() => {
    const start = (safeCategoriesPage - 1) * categoriesPageSize;
    return filteredCategories.slice(start, start + categoriesPageSize);
  }, [filteredCategories, safeCategoriesPage, categoriesPageSize]);

  const inventoryTotalPages = Math.max(
    1,
    Math.ceil(sortedInventoryProducts.length / inventoryPageSize),
  );
  const safeInventoryPage = Math.min(inventoryPage, inventoryTotalPages);
  const paginatedInventoryProducts = useMemo(() => {
    const start = (safeInventoryPage - 1) * inventoryPageSize;
    return sortedInventoryProducts.slice(start, start + inventoryPageSize);
  }, [sortedInventoryProducts, safeInventoryPage, inventoryPageSize]);

  const ordersTotalPages = Math.max(1, Math.ceil(filteredOrders.length / ordersPageSize));
  const safeOrdersPage = Math.min(ordersPage, ordersTotalPages);
  const paginatedOrders = useMemo(() => {
    const start = (safeOrdersPage - 1) * ordersPageSize;
    return filteredOrders.slice(start, start + ordersPageSize);
  }, [filteredOrders, safeOrdersPage, ordersPageSize]);

  function scrollWorkspaceTop() {
    const el = workspaceContentRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.top < 72) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  if (!user) {
    return (
      <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-16">
        <div className="max-w-md rounded-xl bg-[#FFFFFF] border border-[#E2E8F0] p-8 space-y-4">
          <h1 className="font-display text-2xl font-semibold text-[#0F172A]">
            Mağaza Yönetim Paneli
          </h1>
          <p className="text-sm text-[#475569] leading-relaxed">
            Ürün, stok ve sipariş yönetimi için yetkili mağaza yöneticisi hesabınızla giriş yapın.
          </p>
          <button
            type="button"
            onClick={onSignIn}
            className="btn-primary px-5 py-2.5 text-sm"
          >
            Google ile Giriş Yap
          </button>
        </div>
      </section>
    );
  }

  if (!isAdmin) {
    return (
      <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-16">
        <div className="max-w-lg rounded-xl bg-[#FFFFFF] border border-[#E2E8F0] p-8 space-y-3">
          <h1 className="font-display text-2xl font-semibold text-[#0F172A]">Yetkisiz Erişim</h1>
          <p className="text-sm text-[#475569] leading-relaxed">
            Bu panel yalnızca mağaza yöneticisi hesabına açıktır. Şu an{' '}
            <span className="font-mono text-[#0F172A]">{user.email}</span> ile oturum açtınız.
          </p>
        </div>
      </section>
    );
  }

  function navigateTo(section: AdminSection, force = false) {
    if (!canAccessAdminSection(adminRole, section)) {
      setErrorMsg(`Bu bölüm (${ADMIN_ROLE_LABELS[adminRole]}) rolünüzün yetki kapsamında değildir.`);
      return;
    }
    if (!force && activeSection === 'editor' && section !== 'editor' && editorDirty) {
      setPendingNavSection(section);
      return;
    }
    setPendingNavSection(null);
    setActiveSection(section);
    setMobileMenuOpen(false);
    setNotificationsOpen(false);
    setErrorMsg('');
    setFeedback('');
    setConfirmDeleteId(null);
    setConfirmDeleteCategoryId(null);
  }

  function resetCategoryForm(nextSortOrder?: number) {
    setEditingCategory(null);
    setCategoryForm({
      name: '',
      subtitle: '',
      icon: 'tag',
      sortOrder:
        typeof nextSortOrder === 'number'
          ? nextSortOrder
          : categories.reduce((max, c) => Math.max(max, c.sortOrder), -1) + 1,
    });
  }

  function startEditCategory(cat: CategoryRecord) {
    setEditingCategory(cat);
    setCategoryForm({
      name: cat.name,
      subtitle: cat.subtitle,
      icon: cat.icon,
      sortOrder: cat.sortOrder,
    });
    setErrorMsg('');
    setFeedback('');
  }

  async function handleSaveCategory(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');

    const cleanName = categoryForm.name.trim().slice(0, 60);
    const cleanSubtitle = categoryForm.subtitle.trim().slice(0, 140);
    const cleanSortOrder = Math.max(0, Math.min(1000, Math.round(Number(categoryForm.sortOrder) || 0)));

    const validationError = validateCategoryForm({
      name: cleanName,
      subtitle: cleanSubtitle,
      icon: categoryForm.icon,
      sortOrder: cleanSortOrder,
    });
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    const duplicate = categories.find(
      (c) =>
        c.id !== editingCategory?.id &&
        c.name.toLocaleLowerCase('tr-TR') === cleanName.toLocaleLowerCase('tr-TR'),
    );
    if (duplicate) {
      setErrorMsg(`"${cleanName}" adında bir kategori zaten mevcut.`);
      return;
    }

    setSavingCategory(true);
    try {
      if (!categoriesSynced) {
        // First persistence write: seed default categories + apply creation/edit atomically
        const batch = writeBatch(db);
        const baseList = DEFAULT_CATEGORIES;
        if (editingCategory) {
          for (const cat of baseList) {
            const ref = doc(db, 'categories', cat.id);
            if (cat.id === editingCategory.id) {
              batch.set(ref, {
                name: cleanName,
                subtitle: cleanSubtitle,
                icon: categoryForm.icon,
                sortOrder: cleanSortOrder,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            } else {
              batch.set(ref, {
                name: cat.name,
                subtitle: cat.subtitle,
                icon: cat.icon,
                sortOrder: cat.sortOrder,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
          }
        } else {
          for (const cat of baseList) {
            batch.set(doc(db, 'categories', cat.id), {
              name: cat.name,
              subtitle: cat.subtitle,
              icon: cat.icon,
              sortOrder: cat.sortOrder,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          const existingIds = new Set(baseList.map((c) => c.id));
          let newId = sanitizeSlugId(cleanName, 'kategori');
          if (existingIds.has(newId)) {
            newId = `${newId}-${Date.now().toString().slice(-4)}`;
          }
          batch.set(doc(db, 'categories', newId), {
            name: cleanName,
            subtitle: cleanSubtitle,
            icon: categoryForm.icon,
            sortOrder: cleanSortOrder,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } else if (editingCategory) {
        const ref = doc(db, 'categories', editingCategory.id);
        await updateDoc(ref, {
          name: cleanName,
          subtitle: cleanSubtitle,
          icon: categoryForm.icon,
          sortOrder: cleanSortOrder,
          updatedAt: serverTimestamp(),
        });

        // Keep ALL Firestore products synchronized if the category name changed (chunked batches of 400)
        if (editingCategory.name !== cleanName) {
          const affectedProducts = products.filter(
            (p) => p.fromFirestore && p.category === editingCategory.name,
          );
          if (affectedProducts.length > 0) {
            for (let i = 0; i < affectedProducts.length; i += 400) {
              const prodBatch = writeBatch(db);
              affectedProducts.slice(i, i + 400).forEach((p) => {
                prodBatch.update(doc(db, 'products', p.id), {
                  category: cleanName,
                  updatedAt: serverTimestamp(),
                });
              });
              await prodBatch.commit();
            }
            await onCatalogChanged();
          }
          await logAdminAction(user, {
            action: 'category_renamed',
            targetType: 'category',
            targetId: editingCategory.id,
            summary: `Kategori yeniden adlandırıldı: ${editingCategory.name} -> ${cleanName} (${affectedProducts.length} ürün güncellendi).`,
          });
        }
      } else {
        const existingIds = new Set(categories.map((c) => c.id));
        let newId = sanitizeSlugId(cleanName, 'kategori');
        if (existingIds.has(newId)) {
          newId = `${newId}-${Date.now().toString().slice(-4)}`;
        }
        await setDoc(doc(db, 'categories', newId), {
          name: cleanName,
          subtitle: cleanSubtitle,
          icon: categoryForm.icon,
          sortOrder: cleanSortOrder,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const wasEditing = Boolean(editingCategory);
      await onCategoriesChanged();
      resetCategoryForm(
        wasEditing
          ? undefined
          : Math.max(cleanSortOrder + 1, categories.length + 1),
      );
      setFeedback(
        wasEditing
          ? `"${cleanName}" kategorisi güncellendi.`
          : `"${cleanName}" kategorisi eklendi.`,
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'categories');
    } finally {
      setSavingCategory(false);
    }
  }

  async function handleDeleteCategory(cat: CategoryRecord) {
    if (categories.length <= 1) {
      setErrorMsg('Mağazada en az 1 kategori bulunmalıdır.');
      setConfirmDeleteCategoryId(null);
      return;
    }

    const linkedProducts = products.filter((p) => p.fromFirestore && p.category === cat.name);
    const fallbackTarget = categories.find((c) => c.id !== cat.id)?.name || '';
    const reassignTo = reassignTargetByCat[cat.id] || fallbackTarget;

    setDeletingCategoryId(cat.id);
    setErrorMsg('');
    setFeedback('');
    try {
      if (linkedProducts.length > 0 && reassignTo) {
        for (let i = 0; i < linkedProducts.length; i += 400) {
          const moveBatch = writeBatch(db);
          linkedProducts.slice(i, i + 400).forEach((p) => {
            moveBatch.update(doc(db, 'products', p.id), {
              category: reassignTo,
              updatedAt: serverTimestamp(),
            });
          });
          await moveBatch.commit();
        }
        await onCatalogChanged();
      }

      if (!categoriesSynced) {
        const remaining = categories.filter((c) => c.id !== cat.id);
        const batch = writeBatch(db);
        remaining.forEach((item, idx) => {
          batch.set(doc(db, 'categories', item.id), {
            name: item.name,
            subtitle: item.subtitle,
            icon: item.icon,
            sortOrder: idx,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      } else {
        await deleteDoc(doc(db, 'categories', cat.id));
      }

      if (editingCategory?.id === cat.id) {
        resetCategoryForm();
      }
      if (categoryFilter === cat.name) {
        setCategoryFilter('Tümü');
      }
      await logAdminAction(user, {
        action: 'category_deleted',
        targetType: 'category',
        targetId: cat.id,
        summary:
          linkedProducts.length > 0 && reassignTo
            ? `Kategori silindi (${cat.name}); ${linkedProducts.length} ürün "${reassignTo}" kategorisine taşındı.`
            : `Kategori silindi: ${cat.name}`,
      });
      setConfirmDeleteCategoryId(null);
      await onCategoriesChanged();
      setFeedback(
        linkedProducts.length > 0 && reassignTo
          ? `"${cat.name}" kaldırıldı; ${linkedProducts.length} ürün "${reassignTo}" kategorisine taşındı.`
          : `"${cat.name}" kategorisi kaldırıldı.`,
      );
    } catch (err) {
      setErrorMsg('Kategori silinirken bir hata oluştu.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `categories/${cat.id}`);
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setDeletingCategoryId(null);
    }
  }

  function openNewProductEditor() {
    setEditingProduct(null);
    setForm({
      ...EMPTY_FORM,
      category: categories[0]?.name || EMPTY_FORM.category,
    });
    setEditorDirty(false);
    setAiIdea('');
    setAiError('');
    setLastUploadStats('');
    setFeedback('');
    setErrorMsg('');
    navigateTo('editor');
  }

  function startEdit(product: Product) {
    const resolvedOpts = getProductVariantOptions(product).map((opt) => ({ ...opt }));
    setEditingProduct(product);
    setForm({
      title: product.title,
      category: product.category,
      sku: product.sku,
      price: resolvedOpts[0]?.price ?? product.price,
      compareAtPrice: product.compareAtPrice ?? 0,
      costPrice: product.costPrice ?? 0,
      taxRate: product.taxRate && [1, 10, 20].includes(product.taxRate) ? product.taxRate : 10,
      barcode: product.barcode ?? '',
      weightGrams: product.weightGrams ?? 0,
      seoTitle: product.seoTitle ?? '',
      seoDescription: product.seoDescription ?? '',
      stock: product.stock,
      description: product.description,
      material: product.material,
      dimensions: product.dimensions,
      badge: product.badge,
      variantsText: resolvedOpts.map((o) => o.label).join(', '),
      variantOptions: resolvedOpts,
      isWomenCraft: product.isWomenCraft === true,
      imageUrl: product.imageUrl,
      imageUrls: normalizeImageSlots(product.imageUrl, product.imageUrls),
      svgVariant: product.svgVariant,
      active: product.active,
      featured: product.featured,
    });
    setEditorDirty(false);
    setAiIdea('');
    setLastUploadStats('');
    setFeedback('');
    setErrorMsg('');
    navigateTo('editor', true);
  }

  function duplicateProduct(product: Product) {
    const resolvedOpts = getProductVariantOptions(product).map((opt) => ({ ...opt }));
    setEditingProduct(null);
    setForm({
      title: `${product.title} (Kopya)`.slice(0, 120),
      category: product.category,
      sku: sanitizeSku(`${product.sku}-KOPYA`),
      price: resolvedOpts[0]?.price ?? product.price,
      compareAtPrice: product.compareAtPrice ?? 0,
      costPrice: product.costPrice ?? 0,
      taxRate: product.taxRate && [1, 10, 20].includes(product.taxRate) ? product.taxRate : 10,
      barcode: '',
      weightGrams: product.weightGrams ?? 0,
      seoTitle: product.seoTitle ?? '',
      seoDescription: product.seoDescription ?? '',
      stock: product.stock,
      description: product.description,
      material: product.material,
      dimensions: product.dimensions,
      badge: product.badge,
      variantsText: resolvedOpts.map((o) => o.label).join(', '),
      variantOptions: resolvedOpts,
      isWomenCraft: product.isWomenCraft === true,
      imageUrl: product.imageUrl,
      imageUrls: normalizeImageSlots(product.imageUrl, product.imageUrls),
      svgVariant: product.svgVariant,
      active: false,
      featured: false,
    });
    setEditorDirty(true);
    setFeedback('Ürün kopyalandı. Kaydetmeden önce başlık ve SKU bilgisini kontrol edin.');
    navigateTo('editor', true);
  }

  function handleSortProducts(key: ProductSortKey) {
    if (productSortBy === key) {
      setProductSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setProductSortBy(key);
      setProductSortDir(key === 'createdAt' ? 'desc' : 'asc');
    }
  }

  function moveGalleryImage(index: number, dir: -1 | 1) {
    const nextIdx = index + dir;
    setForm((prev) => {
      if (nextIdx < 0 || nextIdx >= prev.imageUrls.length) return prev;
      const copy = [...prev.imageUrls];
      const tmp = copy[index];
      copy[index] = copy[nextIdx];
      copy[nextIdx] = tmp;
      const firstNonEmpty = copy.find((u) => u.trim()) || prev.imageUrl;
      return { ...prev, imageUrls: copy, imageUrl: firstNonEmpty };
    });
    setEditorDirty(true);
  }

  async function handleQuickToggleProduct(product: Product, field: 'active' | 'featured') {
    if (!product.fromFirestore) {
      setErrorMsg('Örnek katalog ürününü hızlı güncellemek için önce veritabanına aktarın.');
      return;
    }
    const nextValue = !product[field];
    setErrorMsg('');
    try {
      await updateDoc(doc(db, 'products', product.id), {
        [field]: nextValue,
        updatedAt: serverTimestamp(),
      });
      await onCatalogChanged();
      setFeedback(
        `"${product.title}" ${
          field === 'active'
            ? nextValue
              ? 'yayına alındı.'
              : 'taslağa alındı.'
            : nextValue
              ? 'öne çıkarıldı.'
              : 'öne çıkanlardan kaldırıldı.'
        }`,
      );
    } catch {
      setErrorMsg('Ürün durumu güncellenemedi.');
    }
  }

  async function handleBulkProductAction(
    action: 'publish' | 'draft' | 'price-adjust' | 'delete' | 'export-csv',
  ) {
    const targets = products.filter((p) => selectedProductIds.includes(p.id));
    if (targets.length === 0) return;

    if (action === 'export-csv') {
      const header = ['ID', 'SKU', 'Ürün Adı', 'Kategori', 'Fiyat', 'Stok', 'Durum', 'Öne Çıkan'];
      const rows = targets.map((p) => [
        p.id,
        p.sku,
        `"${p.title.replace(/"/g, '""')}"`,
        `"${p.category.replace(/"/g, '""')}"`,
        String(p.price),
        String(p.stock),
        p.active ? 'Yayında' : 'Taslak',
        p.featured ? 'Evet' : 'Hayır',
      ]);
      const csv = '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rizeden-urunler-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const fsTargets = targets.filter((p) => p.fromFirestore);
    if (fsTargets.length === 0) {
      setErrorMsg('Toplu işlem için seçili ürünlerin veritabanında kayıtlı olması gerekir.');
      return;
    }

    setBulkActionBusy(true);
    setErrorMsg('');
    try {
      if (action === 'price-adjust') {
        const pct = Number(bulkPriceDeltaPct);
        if (!Number.isFinite(pct) || pct === 0 || pct < -90 || pct > 500) {
          setErrorMsg('Geçerli bir yüzde girin (-90 ile +500 arası).');
          return;
        }
        for (let i = 0; i < fsTargets.length; i += 400) {
          const batch = writeBatch(db);
          fsTargets.slice(i, i + 400).forEach((p) => {
            const factor = 1 + pct / 100;
            const scaledOptions = getProductVariantOptions(p)
              .slice(0, 8)
              .map((opt) => ({
                label: opt.label.trim().slice(0, 60),
                price: Math.max(1, Math.min(10000000, Math.round(opt.price * factor))),
                stock: Math.max(0, Math.min(100000, Math.round(opt.stock))),
              }))
              .filter((opt) => opt.label.length > 0);
            const nextPrice =
              scaledOptions[0]?.price ??
              Math.max(1, Math.min(10000000, Math.round(p.price * factor)));
            batch.update(doc(db, 'products', p.id), {
              price: nextPrice,
              ...(scaledOptions.length > 0
                ? {
                    variantOptions: scaledOptions,
                    variants: scaledOptions.map((o) => o.label),
                  }
                : {}),
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
        }
        await logAdminAction(user, {
          action: 'products_bulk_price',
          targetType: 'product',
          targetId: 'bulk',
          summary: `${fsTargets.length} ürün ve varyant fiyatları %${pct} güncellendi.`,
        });
        setBulkPriceDeltaPct('');
        setFeedback(`${fsTargets.length} ürünün tüm varyant fiyatları %${pct} oranında güncellendi.`);
      } else if (action === 'delete') {
        for (let i = 0; i < fsTargets.length; i += 400) {
          const batch = writeBatch(db);
          fsTargets.slice(i, i + 400).forEach((p) => batch.delete(doc(db, 'products', p.id)));
          await batch.commit();
        }
        await logAdminAction(user, {
          action: 'products_bulk_deleted',
          targetType: 'product',
          targetId: 'bulk',
          summary: `${fsTargets.length} ürün toplu silindi.`,
        });
        setFeedback(`${fsTargets.length} ürün silindi.`);
      } else {
        const activeVal = action === 'publish';
        for (let i = 0; i < fsTargets.length; i += 400) {
          const batch = writeBatch(db);
          fsTargets.slice(i, i + 400).forEach((p) => {
            batch.update(doc(db, 'products', p.id), {
              active: activeVal,
              updatedAt: serverTimestamp(),
            });
          });
          await batch.commit();
        }
        setFeedback(`${fsTargets.length} ürün ${activeVal ? 'yayına' : 'taslağa'} alındı.`);
      }
      setSelectedProductIds([]);
      await onCatalogChanged();
    } catch {
      setErrorMsg('Toplu işlem sırasında bir hata oluştu.');
    } finally {
      setBulkActionBusy(false);
    }
  }

  async function handleUploadImageFiles(files: FileList | File[], targetSlot?: number) {
    if (!user) return;
    const fileArray = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (fileArray.length === 0) {
      setErrorMsg('Lütfen geçerli bir görsel dosyası (JPG, PNG veya WebP) seçin.');
      return;
    }

    setErrorMsg('');
    setUploadingImages(true);
    if (typeof targetSlot === 'number') {
      setUploadingSlotIndex(targetSlot);
    }

    try {
      const idToken = await user.getIdToken();
      const maxToProcess = typeof targetSlot === 'number' ? 1 : MAX_IMAGE_SLOTS;
      const selectedFiles = fileArray.slice(0, maxToProcess);

      let totalOriginalBytes = 0;
      let totalOptimizedBytes = 0;
      let lastDims = '';
      let lastFormat = 'WebP';
      let lastFilename = '';
      const uploadedUrls: string[] = [];

      // Compute intended 1-based slot numbers for SEO suffix numbering
      const slotNumbers: number[] = [];
      if (typeof targetSlot === 'number') {
        slotNumbers.push(targetSlot + 1);
      } else {
        const previewSlots = [...form.imageUrls];
        for (let fIdx = 0; fIdx < selectedFiles.length; fIdx += 1) {
          const emptyIdx = previewSlots.findIndex((u) => !u.trim());
          if (emptyIdx !== -1) {
            previewSlots[emptyIdx] = '__pending__';
            slotNumbers.push(emptyIdx + 1);
          } else if (previewSlots.length < MAX_IMAGE_SLOTS) {
            previewSlots.push('__pending__');
            slotNumbers.push(previewSlots.length);
          } else {
            slotNumbers.push(previewSlots.length);
          }
        }
      }

      for (let i = 0; i < selectedFiles.length; i += 1) {
        const file = selectedFiles[i];
        const optimized = await optimizeProductImage(file);
        const uploadHeaders: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        };
        if (idToken) uploadHeaders.Authorization = `Bearer ${idToken}`;
        const response = await fetch('/api/admin/upload-image', {
          method: 'POST',
          headers: uploadHeaders,
          credentials: 'same-origin',
          body: JSON.stringify({
            imageData: optimized.dataUrl,
            productTitle: form.title,
            category: form.category,
            originalFilename: file.name,
            slotNumber: slotNumbers[i],
          }),
        });
        const rawUploadText = await response.text();
        let data: { error?: string; url?: string; bytes?: unknown; filename?: unknown } = {};
        try {
          data = rawUploadText ? (JSON.parse(rawUploadText) as typeof data) : {};
        } catch {
          data = {};
        }
        if (!response.ok || typeof data.url !== 'string') {
          throw new Error(data.error || 'Görsel sunucuya yüklenemedi.');
        }

        uploadedUrls.push(data.url);
        totalOriginalBytes += optimized.originalBytes;
        totalOptimizedBytes += Number(data.bytes) || optimized.optimizedBytes;
        lastDims = `${optimized.width}×${optimized.height}`;
        lastFormat = optimized.format === 'webp' ? 'WebP' : 'JPEG';
        lastFilename = typeof data.filename === 'string' ? data.filename : '';
      }

      if (uploadedUrls.length > 0) {
        setForm((prev) => {
          const next = [...prev.imageUrls];
          if (typeof targetSlot === 'number') {
            while (next.length <= targetSlot) next.push('');
            next[targetSlot] = uploadedUrls[0];
          } else {
            let cursor = 0;
            // First fill existing empty slots
            for (let i = 0; i < next.length && cursor < uploadedUrls.length; i += 1) {
              if (!next[i].trim()) {
                next[i] = uploadedUrls[cursor];
                cursor += 1;
              }
            }
            // Append remaining up to MAX_IMAGE_SLOTS
            while (cursor < uploadedUrls.length && next.length < MAX_IMAGE_SLOTS) {
              next.push(uploadedUrls[cursor]);
              cursor += 1;
            }
            // If all slots were full, overwrite from the end for any leftover single upload
            if (cursor < uploadedUrls.length) {
              next[next.length - 1] = uploadedUrls[cursor];
            }
          }
          const primary = next.find((u) => u.trim()) || '';
          return { ...prev, imageUrls: next, imageUrl: primary };
        });

        const savedPct =
          totalOriginalBytes > 0
            ? Math.max(0, Math.round(((totalOriginalBytes - totalOptimizedBytes) / totalOriginalBytes) * 100))
            : 0;
        const summary =
          uploadedUrls.length === 1
            ? `${lastFilename ? `${lastFilename} · ` : ''}${lastDims} ${lastFormat} · ${formatBytesTR(totalOriginalBytes)} → ${formatBytesTR(totalOptimizedBytes)} (%${savedPct} küçültüldü)`
            : `${uploadedUrls.length} görsel SEO adıyla optimize edildi · ${formatBytesTR(totalOriginalBytes)} → ${formatBytesTR(totalOptimizedBytes)} (%${savedPct} tasarruf)`;
        setLastUploadStats(summary);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Görsel yükleme sırasında hata oluştu.';
      recordErrorLog({
        source: 'upload',
        code: extractErrorCode(err),
        operation: 'upload-image',
        path: '/api/admin/upload-image',
        message: msg,
        details: {
          productId: editingProduct?.id || null,
          sku: form.sku || null,
          productTitle: form.title || null,
          targetSlot: typeof targetSlot === 'number' ? targetSlot : null,
          fileCount: fileArray.length,
        },
      });
      setErrorMsg(msg);
    } finally {
      setUploadingImages(false);
      setUploadingSlotIndex(null);
      setDragOverGallery(false);
    }
  }

  async function handleSeedCatalog() {
    setSeeding(true);
    setErrorMsg('');
    setFeedback('');
    try {
      const existingIds = new Set(products.filter((p) => p.fromFirestore).map((p) => p.id));
      const toSeed = SEED_PRODUCTS.filter((item) => !existingIds.has(item.id));
      if (toSeed.length === 0) {
        setFeedback('Tüm Rize kataloğu zaten veritabanında güncel.');
        setSeeding(false);
        return;
      }

      const batch = writeBatch(db);
      toSeed.forEach((item) => {
        const ref = doc(db, 'products', item.id);
        const seedVariantOptions = getProductVariantOptions(item)
          .slice(0, 8)
          .map((opt) => ({
            label: opt.label.trim().slice(0, 60),
            price: Math.max(1, Math.min(10000000, Math.round(opt.price))),
            stock: Math.max(0, Math.min(100000, Math.round(opt.stock))),
          }))
          .filter((opt) => opt.label.length > 0);
        batch.set(ref, {
          title: item.title,
          category: item.category,
          sku: item.sku,
          price: Math.round(seedVariantOptions[0]?.price ?? item.price),
          stock: Math.round(item.stock),
          description: item.description,
          material: item.material,
          dimensions: item.dimensions,
          imageUrl: item.imageUrl,
          svgVariant: item.svgVariant,
          badge: item.badge,
          variants:
            seedVariantOptions.length > 0
              ? seedVariantOptions.map((o) => o.label)
              : item.variants,
          variantOptions: seedVariantOptions,
          active: item.active,
          featured: item.featured,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      await onCatalogChanged();
      setFeedback(`${toSeed.length} yeni yöresel Rize ürünü varyant fiyatlarıyla veritabanına aktarıldı.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'products');
    } finally {
      setSeeding(false);
    }
  }

  async function handleSyncVariantPricesToFirestore() {
    if (hydratedVariantProducts.length === 0) {
      setFeedback('Tüm kayıtlı ürünlerin varyant fiyatları veritabanında güncel.');
      return;
    }
    setSyncingVariantPrices(true);
    setErrorMsg('');
    setFeedback('');
    try {
      for (let i = 0; i < hydratedVariantProducts.length; i += 400) {
        const chunk = hydratedVariantProducts.slice(i, i + 400);
        const batch = writeBatch(db);
        chunk.forEach((prod) => {
          const cleanOptions = getProductVariantOptions(prod)
            .slice(0, 8)
            .map((opt) => ({
              label: opt.label.trim().slice(0, 60),
              price: Math.max(1, Math.min(10000000, Math.round(opt.price))),
              stock: Math.max(0, Math.min(100000, Math.round(opt.stock))),
            }))
            .filter((opt) => opt.label.length > 0);
          if (cleanOptions.length === 0) return;
          batch.update(doc(db, 'products', prod.id), {
            variants: cleanOptions.map((o) => o.label),
            variantOptions: cleanOptions,
            updatedAt: serverTimestamp(),
          });
        });
        await batch.commit();
      }
      await logAdminAction(user, {
        action: 'products_variant_prices_synced',
        targetType: 'product',
        targetId: 'bulk',
        summary: `${hydratedVariantProducts.length} ürünün varyant fiyatları veritabanına kaydedildi.`,
      });
      await onCatalogChanged();
      setFeedback(
        `${hydratedVariantProducts.length} ürünün tüm gramaj ve varyant fiyatları veritabanına kalıcı olarak kaydedildi.`,
      );
    } catch (err) {
      setErrorMsg('Varyant fiyatları kaydedilirken bir hata oluştu.');
      handleFirestoreError(err, OperationType.UPDATE, 'products');
    } finally {
      setSyncingVariantPrices(false);
    }
  }

  async function handleGenerateWithAi() {
    if (!aiIdea.trim() || !user) return;
    setAiGenerating(true);
    setAiError('');
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const response = await fetch('/api/ai/generate-listing', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          idea: aiIdea.trim(),
          targetCategory: form.category,
          availableCategories: categoryNames,
        }),
      });
      const rawText = await response.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawText ? (JSON.parse(rawText) as Record<string, unknown>) : {};
      } catch {
        data = {};
      }
      if (!response.ok) {
        throw new Error(
          typeof data.error === 'string' && data.error
            ? data.error
            : 'Ürün metni oluşturulamadı. Lütfen manuel olarak doldurup kaydedebilirsiniz.',
        );
      }
      const nextPrice = Math.max(1, Math.round(Number(data.price) || 450));
      const nextStock = form.stock || 15;
      const aiLabels =
        Array.isArray(data.variants) && data.variants.length > 0
          ? data.variants.map((v: unknown) => String(v).trim().slice(0, 60)).filter(Boolean).slice(0, 8)
          : ['500 g', '1 kg'];
      const rawAiOptions: ProductVariantOption[] = Array.isArray(data.variantOptions)
        ? data.variantOptions
            .filter((v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object'))
            .map((v: Record<string, unknown>) => ({
              label: String(v.label || '').trim().slice(0, 60),
              price: Math.max(1, Math.min(10000000, Math.round(Number(v.price) || nextPrice))),
              stock: Math.max(0, Math.min(100000, Math.round(Number(v.stock) || nextStock))),
            }))
            .filter((v: ProductVariantOption) => v.label.length > 0)
            .slice(0, 8)
        : [];
      const resolvedAiOptions =
        rawAiOptions.length > 0
          ? rawAiOptions
          : estimateVariantOptionsFromLabels(aiLabels, nextPrice, nextStock);
      const rawTitle = String(data.title || aiIdea.trim()).trim().slice(0, 120);
      const rawDesc = String(data.description || '').trim().slice(0, 1500);
      const safeDesc =
        rawDesc.length >= 10
          ? rawDesc
          : `${rawTitle} — Rize yöresinden özenle hazırlanmış doğal ürün.`;
      const rawMaterial = String(data.material || '').trim().slice(0, 200);
      const rawDimensions = String(data.dimensions || '').trim().slice(0, 120);
      const catStr = String(data.category || '');
      setForm((prev) => ({
        ...prev,
        title: rawTitle,
        category: categoryNames.includes(catStr) ? (catStr as ProductCategory) : prev.category,
        sku: sanitizeSku(String(data.sku || '')),
        price: resolvedAiOptions[0]?.price ?? nextPrice,
        stock: prev.stock || nextStock,
        description: safeDesc,
        material: rawMaterial.length >= 2 ? rawMaterial : 'Yöresel Doğal İçerik',
        dimensions: rawDimensions.length >= 2 ? rawDimensions : 'Standart Paket',
        badge: String(data.badge || '').slice(0, 40),
        variantsText: resolvedAiOptions.map((o) => o.label).join(', '),
        variantOptions: resolvedAiOptions,
      }));
      setEditorDirty(true);
      setFeedback('Ürün bilgileri ve varyant fiyatları yapay zeka ile dolduruldu. Kontrol edip kaydedebilirsiniz.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Oluşturma hatası.';
      setAiError(msg);
      setErrorMsg(msg);
    } finally {
      setAiGenerating(false);
    }
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setAiError('');
    setFeedback('');

    const sanitizedPrice = Math.round(Number(form.price));
    const sanitizedCompareAt = Math.max(0, Math.round(Number(form.compareAtPrice || 0)));
    const sanitizedStock = Math.round(Number(form.stock));
    const cleanedSku = sanitizeSku(form.sku || form.title.slice(0, 8));

    const validationError = validateProductForm({
      title: form.title,
      category: form.category,
      sku: cleanedSku,
      price: sanitizedPrice,
      compareAtPrice: sanitizedCompareAt,
      stock: sanitizedStock,
      description: form.description,
      material: form.material,
      dimensions: form.dimensions,
    });
    if (validationError) {
      setErrorMsg(validationError);
      return;
    }

    const parsedTextVariants = form.variantsText
      .split(',')
      .map((v) => v.trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 8);

    const explicitVariantOptions: ProductVariantOption[] = form.variantOptions
      .map((opt) => ({
        label: opt.label.trim().slice(0, 60),
        price: Math.max(1, Math.min(10000000, Math.round(Number(opt.price) || sanitizedPrice))),
        stock: Math.max(0, Math.min(100000, Math.round(Number(opt.stock) || 0))),
      }))
      .filter((opt) => opt.label.length > 0)
      .slice(0, 8);

    const cleanVariantOptions: ProductVariantOption[] =
      explicitVariantOptions.length > 0
        ? explicitVariantOptions
        : estimateVariantOptionsFromLabels(
            parsedTextVariants.length > 0 ? parsedTextVariants : ['Standart'],
            sanitizedPrice,
            sanitizedStock,
          );

    const effectiveBasePrice = cleanVariantOptions[0]?.price ?? sanitizedPrice;
    const variants = cleanVariantOptions.map((o) => o.label);

    if (uploadingImages) {
      setErrorMsg('Görsel yüklemesi tamamlanana kadar lütfen bekleyin.');
      return;
    }

    const rawImageSlots = form.imageUrls.map((u) => u.trim()).filter(Boolean);
    const overlongImage = rawImageSlots.find((u) => u.length > PRODUCT_LIMITS.imageUrlMax);
    if (overlongImage) {
      const msg = `Görsel bağlantısı en fazla ${PRODUCT_LIMITS.imageUrlMax} karakter olabilir. Uzun bağlantıyı kısaltın veya görseli bilgisayardan yükleyin.`;
      recordErrorLog({
        source: 'validation',
        code: 'image-url-too-long',
        operation: editingProduct?.fromFirestore ? 'update' : 'create',
        path: `products/${editingProduct?.id || form.sku || 'yeni-urun'}`,
        message: msg,
        details: {
          length: overlongImage.length,
          maxAllowed: PRODUCT_LIMITS.imageUrlMax,
          urlPreview: overlongImage.slice(0, 120),
          sku: cleanedSku,
        },
      });
      setErrorMsg(msg);
      return;
    }
    const invalidImage = rawImageSlots.find((u) => !isSafeImageUrl(u));
    if (invalidImage) {
      const msg =
        'Geçersiz görsel bağlantısı tespit edildi. Görsel URL’si http://, https:// veya /uploads/... ile başlamalıdır (base64/data URI kabul edilmez).';
      recordErrorLog({
        source: 'validation',
        code: 'invalid-image-url',
        operation: editingProduct?.fromFirestore ? 'update' : 'create',
        path: `products/${editingProduct?.id || form.sku || 'yeni-urun'}`,
        message: msg,
        details: {
          urlPreview: invalidImage.slice(0, 120),
          sku: cleanedSku,
        },
      });
      setErrorMsg(msg);
      return;
    }

    const cleanedImages = rawImageSlots.slice(0, MAX_IMAGE_SLOTS);
    const fallbackImage = form.imageUrl.trim();
    const primaryImage =
      cleanedImages[0] || (isSafeImageUrl(fallbackImage) ? fallbackImage : '');

    const sanitizedCostPrice = Math.max(
      0,
      Math.min(10000000, Math.round(Number(form.costPrice) || 0)),
    );
    const sanitizedTaxRate = [1, 10, 20].includes(Number(form.taxRate)) ? Number(form.taxRate) : 10;
    const sanitizedWeightGrams = Math.max(
      0,
      Math.min(1000000, Math.round(Number(form.weightGrams) || 0)),
    );

    const productId = editingProduct?.id || sanitizeSlugId(form.title, 'kackar-urun');
    setSaving(true);
    try {
      const ref = doc(db, 'products', productId);
      const basePayload = {
        title: form.title.trim().slice(0, 120),
        category: form.category,
        sku: cleanedSku,
        price: effectiveBasePrice,
        compareAtPrice: sanitizedCompareAt > effectiveBasePrice ? sanitizedCompareAt : 0,
        costPrice: sanitizedCostPrice,
        taxRate: sanitizedTaxRate,
        barcode: form.barcode.trim().slice(0, 40),
        weightGrams: sanitizedWeightGrams,
        seoTitle: form.seoTitle.trim().slice(0, 120),
        seoDescription: form.seoDescription.trim().slice(0, 240),
        stock: sanitizedStock,
        description: form.description.trim().slice(0, 1500),
        material: form.material.trim().slice(0, 200),
        dimensions: form.dimensions.trim().slice(0, 120),
        imageUrl: primaryImage,
        imageUrls: cleanedImages,
        svgVariant: form.svgVariant.trim().slice(0, 40),
        badge: form.badge.trim().slice(0, 40),
        variants,
        variantOptions: cleanVariantOptions,
        isWomenCraft: Boolean(form.isWomenCraft),
        active: form.active,
        featured: form.featured,
        updatedAt: serverTimestamp(),
      };

      if (editingProduct && editingProduct.fromFirestore) {
        await updateDoc(ref, basePayload);
        if (sanitizedStock !== editingProduct.stock) {
          await logStockMovement(user, {
            productId,
            sku: cleanedSku,
            productTitle: basePayload.title,
            previousStock: editingProduct.stock,
            nextStock: sanitizedStock,
            reason: 'Manuel Güncelleme',
          });
        }
        await logAdminAction(user, {
          action: 'product_updated',
          targetType: 'product',
          targetId: productId,
          summary: `Ürün güncellendi: ${basePayload.title} (${formatTRY(sanitizedPrice)}, stok: ${sanitizedStock})`,
        });
        setFeedback(`"${basePayload.title}" güncellendi.`);
      } else {
        await setDoc(ref, {
          ...basePayload,
          createdAt: serverTimestamp(),
        });
        if (sanitizedStock > 0) {
          await logStockMovement(user, {
            productId,
            sku: cleanedSku,
            productTitle: basePayload.title,
            previousStock: 0,
            nextStock: sanitizedStock,
            reason: 'İlk Sayım',
          });
        }
        await logAdminAction(user, {
          action: 'product_created',
          targetType: 'product',
          targetId: productId,
          summary: `Yeni ürün eklendi: ${basePayload.title} (${formatTRY(sanitizedPrice)})`,
        });
        setFeedback(
          editingProduct
            ? `"${basePayload.title}" veritabanına kaydedildi.`
            : `"${basePayload.title}" kataloğa eklendi.`,
        );
      }
      setForm({ ...EMPTY_FORM, category: categories[0]?.name || EMPTY_FORM.category });
      setEditingProduct(null);
      setEditorDirty(false);
      setAiIdea('');
      await onCatalogChanged();
      setActiveSection('products');
    } catch (err) {
      const formattedMsg = formatProductSaveError(err);
      const rawMsg = err instanceof Error ? err.message : String(err || '');
      const opType = editingProduct && editingProduct.fromFirestore ? OperationType.UPDATE : OperationType.CREATE;
      let tokenInfo: Record<string, unknown> = {};
      if (user) {
        try {
          const tokenResult = await user.getIdTokenResult();
          tokenInfo = {
            tokenEmail: tokenResult.claims?.email ?? null,
            tokenEmailVerified: tokenResult.claims?.email_verified ?? null,
            signInProvider: tokenResult.signInProvider ?? null,
          };
        } catch {
          tokenInfo = { tokenReadError: true };
        }
      }
      recordErrorLog({
        source: 'database',
        code: extractErrorCode(err),
        operation: opType,
        path: `products/${productId}`,
        message: `${formattedMsg}${rawMsg ? ` — ${rawMsg}` : ''}`,
        details: {
          productId,
          sku: cleanedSku,
          mode: opType,
          fromFirestore: Boolean(editingProduct?.fromFirestore),
          existingImageUrl: editingProduct?.imageUrl ?? null,
          existingImageUrls: editingProduct?.imageUrls ?? null,
          existingHasCreatedAt: Boolean(editingProduct?.createdAt),
          imageUrlLen: primaryImage.length,
          imageUrl: primaryImage,
          imageUrlsCount: cleanedImages.length,
          imageUrls: cleanedImages,
          titleLen: form.title.trim().length,
          category: form.category,
          descLen: form.description.trim().length,
          materialLen: form.material.trim().length,
          dimensionsLen: form.dimensions.trim().length,
          barcode: form.barcode.trim().slice(0, 40),
          svgVariant: form.svgVariant.trim().slice(0, 40),
          badge: form.badge.trim().slice(0, 40),
          seoTitleLen: form.seoTitle.trim().length,
          seoDescriptionLen: form.seoDescription.trim().length,
          price: effectiveBasePrice,
          compareAtPrice: sanitizedCompareAt > effectiveBasePrice ? sanitizedCompareAt : 0,
          costPrice: sanitizedCostPrice,
          taxRate: sanitizedTaxRate,
          weightGrams: sanitizedWeightGrams,
          stock: sanitizedStock,
          variants,
          variantOptions: cleanVariantOptions,
          isWomenCraft: Boolean(form.isWomenCraft),
          active: form.active,
          featured: form.featured,
          uid: user?.uid || null,
          userEmail: user?.email || null,
          emailVerified: user?.emailVerified ?? null,
          providerIds: (user?.providerData || []).map((p) => p.providerId),
          ...tokenInfo,
        },
      });
      setErrorMsg(formattedMsg);
      try {
        handleFirestoreError(err, OperationType.WRITE, `products/${productId}`, { skipErrorLog: true });
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteProduct(productId: string) {
    setDeletingId(productId);
    setErrorMsg('');
    const targetProduct = products.find((p) => p.id === productId);
    try {
      await deleteDoc(doc(db, 'products', productId));

      // Clean up orphaned uploaded images not referenced by any other product
      if (targetProduct && user) {
        const candidateUrls = Array.from(
          new Set([targetProduct.imageUrl, ...(targetProduct.imageUrls || [])]),
        ).filter((u) => u && u.startsWith('/uploads/products/'));
        const usedByOthers = new Set<string>();
        for (const p of products) {
          if (p.id === productId) continue;
          if (p.imageUrl) usedByOthers.add(p.imageUrl);
          if (Array.isArray(p.imageUrls)) {
            p.imageUrls.forEach((u) => usedByOthers.add(u));
          }
        }
        const orphanUrls = candidateUrls.filter((u) => !usedByOthers.has(u));
        if (orphanUrls.length > 0) {
          try {
            const idToken = await user.getIdToken();
            const delHeaders: Record<string, string> = {
              'Content-Type': 'application/json',
              'X-Requested-With': 'fetch',
            };
            if (idToken) delHeaders.Authorization = `Bearer ${idToken}`;
            await fetch('/api/admin/delete-image', {
              method: 'POST',
              headers: delHeaders,
              credentials: 'same-origin',
              body: JSON.stringify({ urls: orphanUrls }),
            });
          } catch {
            // Non-blocking orphan file cleanup
          }
        }
      }

      await logAdminAction(user, {
        action: 'product_deleted',
        targetType: 'product',
        targetId: productId,
        summary: `Ürün silindi: ${targetProduct?.title || productId}`,
      });
      await onCatalogChanged();
      setConfirmDeleteId(null);
      setFeedback('Ürün katalogdan silindi.');
    } catch (err) {
      setErrorMsg('Ürün silinirken bir hata oluştu.');
      try {
        handleFirestoreError(err, OperationType.DELETE, `products/${productId}`);
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setDeletingId(null);
    }
  }

  async function handleQuickStockSave(product: Product, nextStock: number) {
    const cleanStock = Math.max(0, Math.min(100000, Math.round(nextStock)));
    setUpdatingStockId(product.id);
    setErrorMsg('');
    try {
      const ref = doc(db, 'products', product.id);
      if (product.fromFirestore) {
        await updateDoc(ref, {
          stock: cleanStock,
          updatedAt: serverTimestamp(),
        });
      } else {
        const resolvedOpts = getProductVariantOptions(product)
          .slice(0, 8)
          .map((opt) => ({
            label: opt.label.trim().slice(0, 60),
            price: Math.max(1, Math.min(10000000, Math.round(opt.price))),
            stock: cleanStock,
          }))
          .filter((opt) => opt.label.length > 0);
        await setDoc(ref, {
          title: product.title,
          category: product.category,
          sku: product.sku,
          price: Math.round(resolvedOpts[0]?.price ?? product.price),
          stock: cleanStock,
          description: product.description,
          material: product.material,
          dimensions: product.dimensions,
          imageUrl: product.imageUrl,
          ...(product.imageUrls ? { imageUrls: product.imageUrls } : {}),
          svgVariant: product.svgVariant,
          badge: product.badge,
          variants:
            resolvedOpts.length > 0
              ? resolvedOpts.map((o) => o.label)
              : product.variants.length > 0
                ? product.variants
                : ['Standart'],
          variantOptions: resolvedOpts,
          active: product.active,
          featured: product.featured,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      if (cleanStock !== product.stock) {
        await logStockMovement(user, {
          productId: product.id,
          sku: product.sku,
          productTitle: product.title,
          previousStock: product.stock,
          nextStock: cleanStock,
          reason: 'Manuel Güncelleme',
        });
      }
      setStockDrafts((prev) => {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      });
      await onCatalogChanged();
      setFeedback(`"${product.title}" stok adedi ${cleanStock} olarak güncellendi.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `products/${product.id}`);
    } finally {
      setUpdatingStockId(null);
    }
  }

  async function toggleOrderExpand(orderId: string) {
    if (expandedOrderId === orderId) {
      setExpandedOrderId(null);
      return;
    }
    setExpandedOrderId(orderId);
    if (itemsByOrder[orderId]) return;

    setLoadingItemsId(orderId);
    try {
      const snap = await getDocs(query(collection(db, `orders/${orderId}/items`), limit(50)));
      const loadedItems: OrderItemRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          orderId: String(data.orderId || orderId),
          productId: String(data.productId || ''),
          title: String(data.title || ''),
          variant: String(data.variant || ''),
          category: data.category ? String(data.category) : undefined,
          quantity: Number(data.quantity) || 1,
          unitPrice: Number(data.unitPrice) || 0,
          imageUrl: String(data.imageUrl || ''),
          svgVariant: String(data.svgVariant || ''),
        };
      });
      setItemsByOrder((prev) => ({ ...prev, [orderId]: loadedItems }));
    } catch (err) {
      setErrorMsg('Sipariş kalemleri yüklenemedi.');
      try {
        handleFirestoreError(err, OperationType.LIST, `orders/${orderId}/items`);
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setLoadingItemsId(null);
    }
  }

  async function ensureOrderItemsLoaded(orderId: string): Promise<OrderItemRecord[]> {
    if (itemsByOrder[orderId]) return itemsByOrder[orderId];
    const snap = await getDocs(query(collection(db, `orders/${orderId}/items`), limit(50)));
    const loadedItems: OrderItemRecord[] = snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        orderId: String(data.orderId || orderId),
        productId: String(data.productId || ''),
        title: String(data.title || ''),
        variant: String(data.variant || ''),
        category: data.category ? String(data.category) : undefined,
        quantity: Number(data.quantity) || 1,
        unitPrice: Number(data.unitPrice) || 0,
        imageUrl: String(data.imageUrl || ''),
        svgVariant: String(data.svgVariant || ''),
      };
    });
    setItemsByOrder((prev) => ({ ...prev, [orderId]: loadedItems }));
    return loadedItems;
  }

  async function handleOrderStatusChange(orderId: string, nextStatus: OrderStatus) {
    setUpdatingOrderId(orderId);
    setErrorMsg('');
    const targetOrder = orders.find((o) => o.id === orderId);
    try {
      const batch = writeBatch(db);
      const now = serverTimestamp();
      let nextStockAdjusted = targetOrder?.stockAdjusted === true;
      let stockChangedCount = 0;

      const shouldDeduct =
        (nextStatus === 'Kargoda' || nextStatus === 'Teslim Edildi') && !nextStockAdjusted;
      const shouldRestore = nextStatus === 'İptal Edildi' && nextStockAdjusted;

      if (shouldDeduct || shouldRestore) {
        const orderItems = await ensureOrderItemsLoaded(orderId);
        const dir = shouldDeduct ? -1 : 1;
        orderItems.forEach((item, idx) => {
          const prod = products.find((p) => p.id === item.productId && p.fromFirestore);
          if (!prod) return;
          const delta = dir * item.quantity;
          batch.update(doc(db, 'products', prod.id), {
            stock: increment(delta),
            updatedAt: now,
          });
          queueStockMovementInBatch(
            batch,
            user,
            {
              productId: prod.id,
              sku: prod.sku,
              productTitle: prod.title,
              previousStock: prod.stock,
              nextStock: Math.max(0, prod.stock + delta),
              reason: shouldDeduct ? 'Sipariş Düşümü' : 'İptal / İade Girişi',
              referenceCode: targetOrder?.orderNumber || orderId,
            },
            idx,
          );
          stockChangedCount += 1;
        });
        nextStockAdjusted = shouldDeduct;
      }

      const historyEntry: OrderStatusHistoryEntry = {
        status: nextStatus,
        at: new Date().toISOString(),
        actor: (user?.email || 'admin').slice(0, 120),
      };
      const nextHistory = [...(targetOrder?.statusHistory ?? []), historyEntry].slice(-20);

      batch.update(doc(db, 'orders', orderId), {
        status: nextStatus,
        stockAdjusted: nextStockAdjusted,
        statusHistory: nextHistory,
        updatedAt: now,
      });
      if (targetOrder?.trackingCode && isValidTrackingCodeFormat(targetOrder.trackingCode)) {
        batch.update(doc(db, 'orderTracking', targetOrder.trackingCode), {
          status: nextStatus,
          updatedAt: now,
        });
      }
      await batch.commit();
      if (stockChangedCount > 0) {
        await onCatalogChanged();
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: nextStatus,
                stockAdjusted: nextStockAdjusted,
                statusHistory: nextHistory,
              }
            : o,
        ),
      );
      await logAdminAction(user, {
        action: 'order_status_updated',
        targetType: 'order',
        targetId: orderId,
        summary: `Sipariş ${targetOrder?.orderNumber || orderId}: ${nextStatus}${
          stockChangedCount > 0
            ? shouldDeduct
              ? ' (stok düşüldü)'
              : ' (stok iade edildi)'
            : ''
        }`,
      });
      setFeedback(
        `Sipariş durumu "${nextStatus}" olarak güncellendi${
          stockChangedCount > 0
            ? shouldDeduct
              ? ' ve ürün stokları düşüldü.'
              : ' ve ürün stokları geri eklendi.'
            : '.'
        }`,
      );
    } catch (err) {
      setErrorMsg('Sipariş durumu güncellenemedi.');
      try {
        handleFirestoreError(err, OperationType.UPDATE, `orders/${orderId}`);
      } catch {
        // Error surfaced in banner
      }
    } finally {
      setUpdatingOrderId(null);
    }
  }

  async function handleSaveOrderMeta(order: OrderRecord) {
    const draft = orderMetaDrafts[order.id];
    if (!draft) return;
    if (draft.cargoTrackingUrl && !isSafeHttpUrl(draft.cargoTrackingUrl)) {
      setErrorMsg('Kargo takip bağlantısı https:// veya http:// ile başlamalıdır.');
      return;
    }
    setUpdatingOrderId(order.id);
    setErrorMsg('');
    try {
      const now = serverTimestamp();
      const batch = writeBatch(db);
      const cleanCarrier = draft.carrier.trim().slice(0, 60);
      const cleanTrackingNo = draft.cargoTrackingNumber.trim().slice(0, 80);
      const cleanTrackingUrl = draft.cargoTrackingUrl.trim().slice(0, 300);
      const cleanEst = draft.estimatedDelivery.trim().slice(0, 60);
      const cleanAdminNote = draft.adminNote.trim().slice(0, 500);
      const cleanCancelReason = draft.cancelReason.trim().slice(0, 300);
      const cleanPaymentStatus: PaymentStatus = PAYMENT_STATUSES.includes(draft.paymentStatus)
        ? draft.paymentStatus
        : 'Ödeme Bekliyor';
      const cleanInvoiceType: InvoiceType = INVOICE_TYPES.includes(draft.invoiceType)
        ? draft.invoiceType
        : 'Bireysel';
      const cleanInvoiceTitle = draft.invoiceTitle.trim().slice(0, 160);
      const cleanInvoiceTaxNumber = draft.invoiceTaxNumber.trim().slice(0, 20);
      const cleanInvoiceTaxOffice = draft.invoiceTaxOffice.trim().slice(0, 80);
      const cleanInvoiceNumber = draft.invoiceNumber.trim().slice(0, 40);

      batch.update(doc(db, 'orders', order.id), {
        carrier: cleanCarrier,
        cargoTrackingNumber: cleanTrackingNo,
        cargoTrackingUrl: cleanTrackingUrl,
        estimatedDelivery: cleanEst,
        adminNote: cleanAdminNote,
        cancelReason: cleanCancelReason,
        paymentStatus: cleanPaymentStatus,
        invoiceType: cleanInvoiceType,
        invoiceTitle: cleanInvoiceTitle,
        invoiceTaxNumber: cleanInvoiceTaxNumber,
        invoiceTaxOffice: cleanInvoiceTaxOffice,
        invoiceNumber: cleanInvoiceNumber,
        updatedAt: now,
      });

      if (order.trackingCode && isValidTrackingCodeFormat(order.trackingCode)) {
        batch.update(doc(db, 'orderTracking', order.trackingCode), {
          carrier: cleanCarrier,
          cargoTrackingNumber: cleanTrackingNo,
          cargoTrackingUrl: cleanTrackingUrl,
          estimatedDelivery: cleanEst,
          cancelReason: cleanCancelReason,
          updatedAt: now,
        });
      }

      await batch.commit();
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? {
                ...o,
                carrier: cleanCarrier,
                cargoTrackingNumber: cleanTrackingNo,
                cargoTrackingUrl: cleanTrackingUrl,
                estimatedDelivery: cleanEst,
                adminNote: cleanAdminNote,
                cancelReason: cleanCancelReason,
                paymentStatus: cleanPaymentStatus,
                invoiceType: cleanInvoiceType,
                invoiceTitle: cleanInvoiceTitle,
                invoiceTaxNumber: cleanInvoiceTaxNumber,
                invoiceTaxOffice: cleanInvoiceTaxOffice,
                invoiceNumber: cleanInvoiceNumber,
              }
            : o,
        ),
      );
      await logAdminAction(user, {
        action: 'order_shipping_updated',
        targetType: 'order',
        targetId: order.id,
        summary: `Kargo, ödeme ve fatura bilgileri güncellendi: ${order.orderNumber} (${cleanPaymentStatus})`,
      });
      setFeedback('Kargo takip, ödeme ve fatura bilgileri kaydedildi.');
    } catch {
      setErrorMsg('Sipariş bilgileri kaydedilemedi.');
    } finally {
      setUpdatingOrderId(null);
    }
  }

  async function handleManualOrderStockSync(order: OrderRecord, deduct: boolean) {
    setUpdatingOrderId(order.id);
    setErrorMsg('');
    try {
      const items = await ensureOrderItemsLoaded(order.id);
      const batch = writeBatch(db);
      const now = serverTimestamp();
      let changed = 0;
      items.forEach((item, idx) => {
        const prod = products.find((p) => p.id === item.productId && p.fromFirestore);
        if (!prod) return;
        const delta = deduct ? -item.quantity : item.quantity;
        batch.update(doc(db, 'products', prod.id), {
          stock: increment(delta),
          updatedAt: now,
        });
        queueStockMovementInBatch(
          batch,
          user,
          {
            productId: prod.id,
            sku: prod.sku,
            productTitle: prod.title,
            previousStock: prod.stock,
            nextStock: Math.max(0, prod.stock + delta),
            reason: deduct ? 'Sipariş Düşümü' : 'İptal / İade Girişi',
            referenceCode: order.orderNumber,
          },
          idx,
        );
        changed += 1;
      });
      batch.update(doc(db, 'orders', order.id), {
        stockAdjusted: deduct,
        updatedAt: now,
      });
      await batch.commit();
      if (changed > 0) await onCatalogChanged();
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, stockAdjusted: deduct } : o)),
      );
      setFeedback(
        deduct
          ? 'Sipariş kalemleri stoktan düşüldü.'
          : 'Sipariş kalemleri stoka geri eklendi.',
      );
    } catch {
      setErrorMsg('Stok senkronizasyonu tamamlanamadı.');
    } finally {
      setUpdatingOrderId(null);
    }
  }

  async function handleBulkOrderStatusUpdate(nextStatus: OrderStatus) {
    const targets = orders.filter((o) => selectedOrderIds.includes(o.id));
    if (targets.length === 0) return;
    setBulkOrderBusy(true);
    setErrorMsg('');
    try {
      const now = serverTimestamp();
      const historyAt = new Date().toISOString();
      const actor = (user?.email || 'admin').slice(0, 120);
      for (let i = 0; i < targets.length; i += 150) {
        const chunk = targets.slice(i, i + 150);
        const batch = writeBatch(db);
        for (const o of chunk) {
          const nextHistory: OrderStatusHistoryEntry[] = [
            ...(o.statusHistory ?? []),
            { status: nextStatus, at: historyAt, actor, note: 'Toplu durum güncelleme' },
          ].slice(-20);
          batch.update(doc(db, 'orders', o.id), {
            status: nextStatus,
            statusHistory: nextHistory,
            updatedAt: now,
          });
          if (o.trackingCode && isValidTrackingCodeFormat(o.trackingCode)) {
            batch.update(doc(db, 'orderTracking', o.trackingCode), {
              status: nextStatus,
              updatedAt: now,
            });
          }
        }
        await batch.commit();
      }
      const targetIdSet = new Set(targets.map((t) => t.id));
      setOrders((prev) =>
        prev.map((o) =>
          targetIdSet.has(o.id)
            ? {
                ...o,
                status: nextStatus,
                statusHistory: [
                  ...(o.statusHistory ?? []),
                  { status: nextStatus, at: historyAt, actor, note: 'Toplu durum güncelleme' },
                ].slice(-20),
              }
            : o,
        ),
      );
      await logAdminAction(user, {
        action: 'orders_bulk_status_updated',
        targetType: 'order',
        targetId: 'bulk',
        summary: `${targets.length} sipariş toplu olarak "${nextStatus}" durumuna alındı.`,
      });
      setSelectedOrderIds([]);
      setFeedback(`${targets.length} sipariş "${nextStatus}" olarak güncellendi.`);
    } catch {
      setErrorMsg('Toplu sipariş güncellemesi sırasında bir hata oluştu.');
    } finally {
      setBulkOrderBusy(false);
    }
  }

  async function handleOpenBulkPicking() {
    const targets = orders.filter((o) => selectedOrderIds.includes(o.id));
    if (targets.length === 0) return;
    setBulkOrderBusy(true);
    setErrorMsg('');
    try {
      await Promise.all(targets.map((o) => ensureOrderItemsLoaded(o.id)));
      setBulkPickingOpen(true);
    } catch {
      setErrorMsg('Hazırlık listesi için sipariş kalemleri yüklenemedi.');
    } finally {
      setBulkOrderBusy(false);
    }
  }

  function handleExportOrdersCsv() {
    const header = [
      'Sipariş No',
      'Takip Kodu',
      'Tarih',
      'Müşteri',
      'Şehir',
      'Durum',
      'Ödeme',
      'Kargo Firması',
      'Kargo Takip No',
      'Ara Toplam',
      'İndirim',
      'Kargo Ücreti',
      'Toplam',
    ];
    const rows = filteredOrders.map((o) => [
      o.orderNumber,
      o.trackingCode || '',
      o.createdAt ? o.createdAt.toLocaleDateString('tr-TR') : '',
      `"${o.customerName.replace(/"/g, '""')}"`,
      `"${o.shippingCity.replace(/"/g, '""')}"`,
      o.status,
      o.paymentMethod,
      `"${(o.carrier || '').replace(/"/g, '""')}"`,
      o.cargoTrackingNumber || '',
      String(o.subtotal),
      String(o.discountAmount || 0),
      String(o.shippingFee),
      String(o.total),
    ]);
    const csv = '\uFEFF' + [header.join(';'), ...rows.map((r) => r.join(';'))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rizeden-siparisler-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleRunInsights() {
    if (!user) return;
    setInsightsLoading(true);
    setErrorMsg('');
    try {
      const idToken = await user.getIdToken();
      const nonCancelled = orders.filter((o) => o.status !== 'İptal Edildi');
      const rev = nonCancelled.reduce((s, o) => s + o.total, 0);
      const count = Math.max(totalOrdersCount, orders.length);

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'fetch',
      };
      if (idToken) headers.Authorization = `Bearer ${idToken}`;
      const response = await fetch('/api/ai/insights', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          ordersCount: count,
          totalRevenue: rev,
          catalog: products.slice(0, 80).map((p) => ({
            id: p.id,
            title: p.title,
            category: p.category,
            price: p.price,
            stock: p.stock,
          })),
        }),
      });
      const rawText = await response.text();
      let data: { error?: string; headline?: string; insights?: StoreInsight[] } = {};
      try {
        data = rawText ? (JSON.parse(rawText) as typeof data) : {};
      } catch {
        data = {};
      }
      if (!response.ok) {
        throw new Error(data.error || 'Mağaza analizi oluşturulurken bir hata oluştu.');
      }
      const nextInsights = Array.isArray(data.insights) ? data.insights : [];
      if (nextInsights.length === 0) {
        throw new Error('Yapay zeka analizi boş döndü. Lütfen tekrar deneyin.');
      }
      setInsightsHeadline(String(data.headline || ''));
      setInsights(nextInsights);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Analiz sırasında hata oluştu.');
    } finally {
      setInsightsLoading(false);
    }
  }

  function updateOrderMetaDraft(
    order: OrderRecord,
    patch: Partial<{
      carrier: string;
      cargoTrackingNumber: string;
      cargoTrackingUrl: string;
      estimatedDelivery: string;
      adminNote: string;
      cancelReason: string;
      paymentStatus: PaymentStatus;
      invoiceType: InvoiceType;
      invoiceTitle: string;
      invoiceTaxNumber: string;
      invoiceTaxOffice: string;
      invoiceNumber: string;
    }>,
  ) {
    setOrderMetaDrafts((prev) => {
      const existing = prev[order.id] ?? {
        carrier: order.carrier || '',
        cargoTrackingNumber: order.cargoTrackingNumber || '',
        cargoTrackingUrl: order.cargoTrackingUrl || '',
        estimatedDelivery: order.estimatedDelivery || '',
        adminNote: order.adminNote || '',
        cancelReason: order.cancelReason || '',
        paymentStatus: order.paymentStatus || 'Ödeme Bekliyor',
        invoiceType: order.invoiceType || 'Bireysel',
        invoiceTitle: order.invoiceTitle || '',
        invoiceTaxNumber: order.invoiceTaxNumber || '',
        invoiceTaxOffice: order.invoiceTaxOffice || '',
        invoiceNumber: order.invoiceNumber || '',
      };
      return { ...prev, [order.id]: { ...existing, ...patch } };
    });
  }

  const sectionMeta: Record<AdminSection, { label: string; subtitle: string }> = {
    overview: {
      label: 'Genel Bakış',
      subtitle: 'Mağaza performansı, satış trendi, bekleyen siparişler ve kritik stok özeti',
    },
    products: {
      label: 'Ürünler',
      subtitle: 'Katalogdaki tüm ürünleri filtreleyin, sıralayın, toplu yönetin veya düzenleyin',
    },
    'product-analytics': {
      label: 'Ürün İstatistikleri',
      subtitle: 'En çok tıklanan, incelenen ve sepete eklenen ürünlerin canlı performans raporu',
    },
    categories: {
      label: 'Kategoriler',
      subtitle: 'Mağaza vitrininde ve ürün formunda görünen kategorileri yönetin',
    },
    editor: {
      label: editingProduct ? 'Ürünü Düzenle' : 'Yeni Ürün Ekle',
      subtitle: editingProduct
        ? `${editingProduct.title} (${editingProduct.sku})`
        : 'Yeni bir yöresel ürün oluşturun ve görsellerini ekleyin',
    },
    orders: {
      label: 'Siparişler',
      subtitle: 'Sipariş durumlarını, ödeme/fatura, kargo takip, toplu hazırlık ve stok düşümlerini yönetin',
    },
    returns: {
      label: 'İade & İptal (RMA)',
      subtitle: 'Müşteri iade taleplerini takip edin, geri ödeme ve stok iadesi işlemlerini yönetin',
    },
    'women-applications': {
      label: 'Kadın Emeği Başvuruları',
      subtitle: 'Girişimci kadın üreticilerden gelen doğrudan alım başvurularını değerlendirin',
    },
    coupons: {
      label: 'Kuponlar & Kampanyalar',
      subtitle: 'İndirim kuponları, son tarih kuralları ve otomatik sepet kampanyalarını yönetin',
    },
    reviews: {
      label: 'Yorumlar',
      subtitle: 'Müşteri ürün değerlendirmelerini onaylayın, yanıtlayın veya kaldırın',
    },
    support: {
      label: 'Destek Talepleri',
      subtitle: 'Müşteri mesajlarını ve şikayetlerini yanıtlayıp sonuçlandırın',
    },
    customers: {
      label: 'Müşteriler & Roller',
      subtitle: '360° müşteri CRM kayıtlarını, etiket/notları ve yönetici rollerini düzenleyin',
    },
    inventory: {
      label: 'Stok Takibi',
      subtitle: 'Kritik stokları hızlıca güncelleyin ve değiştirilemez stok hareket geçmişini izleyin',
    },
    'cms-pages': {
      label: 'Sayfalar (CMS)',
      subtitle: 'Hikâyemiz, Mesafeli Satış, İade Koşulları, KVKK ve SSS içeriklerini düzenleyin',
    },
    'storefront-settings': {
      label: 'Vitrin & Kargo Ayarları',
      subtitle: 'Kargo limitleri, duyuru şeridi, iletişim bilgileri ve ana sayfa banner yönetimi',
    },
    seo: {
      label: 'SEO & Bot Analizi',
      subtitle:
        'Site SEO puanı, canlı Google & yapay zeka bot takibi, spam korumalı bot davet otomasyonu ve uyarılar',
    },
    insights: {
      label: 'AI Mağaza Analizi',
      subtitle: 'Sipariş ve stok verilerine göre akıllı mağaza önerileri',
    },
    'audit-logs': {
      label: 'İşlem Geçmişi',
      subtitle: 'Tüm yönetici işlemlerinin değiştirilemez denetim günlüğü',
    },
    'error-logs': {
      label: 'Hata Kayıtları',
      subtitle: 'Veritabanı, görsel yükleme, API ve uygulama içi hata kayıtları',
    },
    settings: {
      label: 'Katalog & Sistem',
      subtitle: 'Veritabanı senkronizasyonu, kategori dağılımı ve yönetici bilgileri',
    },
  };

  const allPinnedNavItems: Array<{
    id: AdminSection;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
    alert?: boolean;
  }> = [
    { id: 'overview', label: 'Genel Bakış', icon: LayoutDashboard },
    {
      id: 'orders',
      label: 'Siparişler',
      icon: ShoppingBag,
      count:
        pendingOrdersCount > 0
          ? pendingOrdersCount
          : Math.max(totalOrdersCount, orders.length) || undefined,
      alert: pendingOrdersCount > 0,
    },
    {
      id: 'returns',
      label: 'İadeler (RMA)',
      icon: RotateCcw,
      count: openReturnsCount > 0 ? openReturnsCount : undefined,
      alert: openReturnsCount > 0,
    },
  ];
  const pinnedNavItems = allPinnedNavItems.filter((item) =>
    canAccessAdminSection(adminRole, item.id),
  );

  const allCollapsibleNavGroups: Array<{
    key: string;
    heading: string;
    alertCount?: number;
    items: Array<{
      id: AdminSection;
      label: string;
      icon: typeof LayoutDashboard;
      count?: number;
      alert?: boolean;
      onClick?: () => void;
    }>;
  }> = [
    {
      key: 'catalog',
      heading: 'Katalog',
      alertCount: lowStockProducts.length,
      items: [
        { id: 'products', label: 'Ürünler', icon: Package, count: products.length },
        { id: 'product-analytics', label: 'Ürün İstatistikleri', icon: BarChart3 },
        { id: 'categories', label: 'Kategoriler', icon: Tags, count: categories.length },
        {
          id: 'inventory',
          label: 'Stok Takibi',
          icon: Boxes,
          count: lowStockProducts.length > 0 ? lowStockProducts.length : undefined,
          alert: lowStockProducts.length > 0,
        },
        {
          id: 'editor',
          label: editingProduct ? 'Ürünü Düzenle' : 'Yeni Ürün',
          icon: PlusCircle,
          onClick: openNewProductEditor,
        },
      ],
    },
    {
      key: 'customers',
      heading: 'Müşteri & Kampanya',
      alertCount: pendingReviewsCount + openSupportCount + womenPendingCount,
      items: [
        { id: 'coupons', label: 'Kuponlar', icon: Ticket },
        {
          id: 'reviews',
          label: 'Yorumlar',
          icon: MessageSquareText,
          count: pendingReviewsCount > 0 ? pendingReviewsCount : undefined,
          alert: pendingReviewsCount > 0,
        },
        {
          id: 'support',
          label: 'Destek Talepleri',
          icon: Headphones,
          count: openSupportCount > 0 ? openSupportCount : undefined,
          alert: openSupportCount > 0,
        },
        {
          id: 'women-applications',
          label: 'Kadın Emeği',
          icon: HandHeart,
          count: womenPendingCount > 0 ? womenPendingCount : undefined,
          alert: womenPendingCount > 0,
        },
        { id: 'customers', label: 'Müşteriler & Roller', icon: Users },
      ],
    },
    {
      key: 'system',
      heading: 'Vitrin & Sistem',
      items: [
        { id: 'cms-pages', label: 'Sayfalar (CMS)', icon: FileText },
        { id: 'storefront-settings', label: 'Vitrin & Kargo', icon: Store },
        { id: 'seo', label: 'SEO Analizi', icon: Globe },
        { id: 'insights', label: 'AI Analiz', icon: Sparkles },
        { id: 'audit-logs', label: 'İşlem Geçmişi', icon: History },
        { id: 'settings', label: 'Sistem & Katalog', icon: Settings },
      ],
    },
  ];
  const collapsibleNavGroups = allCollapsibleNavGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => canAccessAdminSection(adminRole, item.id)),
    }))
    .filter((group) => group.items.length > 0);

  const notificationItems: Array<{
    key: string;
    label: string;
    count: number;
    section: AdminSection;
    onClick: () => void;
  }> = [
    {
      key: 'orders',
      label: 'Hazırlanacak sipariş',
      count: pendingOrdersCount,
      section: 'orders' as AdminSection,
      onClick: () => {
        setOrderStatusFilter('Hazırlanıyor');
        navigateTo('orders');
      },
    },
    {
      key: 'returns',
      label: 'Açık iade talebi (RMA)',
      count: openReturnsCount,
      section: 'returns' as AdminSection,
      onClick: () => navigateTo('returns'),
    },
    {
      key: 'stock',
      label: 'Kritik / tükenen stok',
      count: lowStockProducts.length,
      section: 'inventory' as AdminSection,
      onClick: () => navigateTo('inventory'),
    },
    {
      key: 'reviews',
      label: 'Onay bekleyen yorum',
      count: pendingReviewsCount,
      section: 'reviews' as AdminSection,
      onClick: () => navigateTo('reviews'),
    },
    {
      key: 'support',
      label: 'Açık destek talebi',
      count: openSupportCount,
      section: 'support' as AdminSection,
      onClick: () => navigateTo('support'),
    },
    {
      key: 'women',
      label: 'Kadın emeği başvurusu',
      count: womenPendingCount,
      section: 'women-applications' as AdminSection,
      onClick: () => navigateTo('women-applications'),
    },
  ].filter((item) => canAccessAdminSection(adminRole, item.section));

  const totalNotificationsCount = notificationItems.reduce((sum, item) => sum + item.count, 0);

  return (
    <section className="max-w-[1440px] mx-auto px-4 md:px-6 py-4 md:py-6">
      <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] overflow-hidden flex flex-col lg:flex-row min-h-[720px]">
        {/* Left Sidebar Navigation */}
        <aside className="lg:w-[244px] shrink-0 bg-[#F8FAFC] border-b lg:border-b-0 lg:border-r border-[#E2E8F0] flex flex-col">
          {/* Sidebar Brand Header */}
          <div className="px-4 py-4 border-b border-[#E2E8F0] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-display text-sm font-semibold text-[#0F172A] truncate">
                Yönetim Paneli
              </p>
              <p className="text-[11px] text-[#64748B] truncate mt-0.5">
                Rizeden.net · {ADMIN_ROLE_LABELS[adminRole]}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label="Yönetim menüsünü aç veya kapat"
              className="lg:hidden inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#0F172A] cursor-pointer whitespace-nowrap"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              <span>Menü</span>
            </button>
          </div>

          {/* Navigation Menu */}
          <nav
            aria-label="Yönetim paneli menüsü"
            className={`${
              mobileMenuOpen ? 'flex' : 'hidden'
            } lg:flex flex-col flex-1 p-3 space-y-3`}
          >
            {/* Pinned Essentials */}
            <div className="space-y-1">
              {pinnedNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigateTo(item.id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl text-sm transition-colors cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                        : 'text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A] font-medium'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          isActive ? 'text-[#EA580C]' : 'text-[#64748B]'
                        }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && (
                      <span
                        className={`font-mono text-xs tabular-nums shrink-0 ${
                          item.alert || isActive
                            ? 'text-[#EA580C] font-semibold'
                            : 'text-[#64748B]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="border-t border-[#E2E8F0]" />

            {/* Collapsible Accordion Groups */}
            <div className="space-y-1.5 flex-1">
              {collapsibleNavGroups.map((group) => {
                const hasActiveChild = group.items.some((i) => i.id === activeSection);
                const isExpanded = Boolean(openNavGroups[group.key]) || hasActiveChild;
                return (
                  <div key={group.key} className="space-y-0.5">
                    <button
                      type="button"
                      onClick={() => toggleNavGroup(group.key)}
                      aria-expanded={isExpanded}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-xs font-semibold text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors cursor-pointer"
                    >
                      <span className="truncate">{group.heading}</span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {!isExpanded && Boolean(group.alertCount && group.alertCount > 0) && (
                          <span className="font-mono text-[11px] font-semibold text-[#EA580C] tabular-nums">
                            {group.alertCount}
                          </span>
                        )}
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-[#64748B] transition-transform duration-150 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </span>
                    </button>

                    {isExpanded && (
                      <div className="pl-1.5 space-y-0.5 pb-1">
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          const isActive = activeSection === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => (item.onClick ? item.onClick() : navigateTo(item.id))}
                              aria-current={isActive ? 'page' : undefined}
                              className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                                isActive
                                  ? 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                                  : 'text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A] font-medium'
                              }`}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <Icon
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isActive ? 'text-[#EA580C]' : 'text-[#64748B]'
                                  }`}
                                />
                                <span className="truncate">{item.label}</span>
                              </span>
                              {typeof item.count === 'number' && (
                                <span
                                  className={`font-mono text-[11px] tabular-nums shrink-0 ${
                                    item.alert || isActive
                                      ? 'text-[#EA580C] font-semibold'
                                      : 'text-[#64748B]'
                                  }`}
                                >
                                  {item.count}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {canAccessAdminSection(adminRole, 'error-logs') && (
              <div className="pt-2 border-t border-[#E2E8F0]">
                <button
                  type="button"
                  onClick={() => navigateTo('error-logs')}
                  aria-current={activeSection === 'error-logs' ? 'page' : undefined}
                  className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-lg text-[13px] transition-colors cursor-pointer whitespace-nowrap ${
                    activeSection === 'error-logs'
                      ? 'bg-[#FEF2F2] text-[#8C2F2F] font-semibold'
                      : 'text-[#334155] hover:bg-[#FEF2F2]/70 hover:text-[#8C2F2F] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        activeSection === 'error-logs' || errorLogsCount > 0
                          ? 'text-[#8C2F2F]'
                          : 'text-[#64748B]'
                      }`}
                    />
                    <span className="truncate">Hata Kayıtları</span>
                  </span>
                  {errorLogsCount > 0 && (
                    <span className="font-mono text-[11px] tabular-nums shrink-0 px-1.5 py-0.5 rounded bg-[#FEE2E2] text-[#8C2F2F] font-semibold">
                      {errorLogsCount}
                    </span>
                  )}
                </button>
              </div>
            )}

            {/* Compact Sidebar Footer */}
            <div className="pt-3 mt-auto border-t border-[#E2E8F0] px-1 space-y-2">
              <p
                className="px-2 text-[11px] font-medium text-[#64748B] truncate"
                title={user.email || ''}
              >
                {user.email}
              </p>
              <div className="grid grid-cols-2 gap-1.5">
                {onOpenStore && (
                  <button
                    type="button"
                    onClick={onOpenStore}
                    className="h-8 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Store className="w-3.5 h-3.5 text-[#64748B]" />
                    <span>Mağaza</span>
                  </button>
                )}
                {onSignOut && (
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="h-8 px-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#8C2F2F] hover:bg-red-50 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Çıkış</span>
                  </button>
                )}
              </div>
            </div>
          </nav>
        </aside>

        {/* Main Workspace Viewport */}
        <div className="flex-1 min-w-0 flex flex-col bg-[#FFFFFF]">
          {/* Contextual Top Header */}
          <header className="px-6 md:px-8 py-5 border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs text-[#64748B]">
                Yönetim Paneli <span aria-hidden="true">/</span>{' '}
                <span className="text-[#0F172A] font-medium">
                  {sectionMeta[activeSection].label}
                </span>
              </p>
              <h1 className="font-display text-2xl font-semibold text-[#0F172A] mt-1 truncate">
                {sectionMeta[activeSection].label}
              </h1>
              <p className="text-xs text-[#475569] mt-0.5">
                {sectionMeta[activeSection].subtitle}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Quick Search Trigger (Ctrl+K) */}
              <button
                type="button"
                onClick={() => setCommandPaletteOpen(true)}
                aria-label="Hızlı arama aç"
                className="h-9 px-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] hover:bg-[#FFFFFF] hover:border-[#CBD5E1] text-xs text-[#475569] inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Search className="w-3.5 h-3.5 text-[#64748B]" />
                <span className="hidden md:inline">Hızlı Ara</span>
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono bg-[#FFFFFF] border border-[#E2E8F0] rounded text-[#64748B]">
                  Ctrl K
                </kbd>
              </button>

              {/* Notification Center Popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setNotificationsOpen((prev) => !prev)}
                  aria-label="Bekleyen işlem bildirimleri"
                  aria-expanded={notificationsOpen}
                  className="h-9 w-9 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] hover:border-[#CBD5E1] text-[#334155] inline-flex items-center justify-center relative cursor-pointer"
                >
                  <Bell className="w-4 h-4" />
                  {totalNotificationsCount > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#EA580C] text-[#FFFFFF] font-mono text-[10px] font-semibold tabular-nums flex items-center justify-center">
                      {totalNotificationsCount > 99 ? '99+' : totalNotificationsCount}
                    </span>
                  )}
                </button>
                {notificationsOpen && (
                  <div className="absolute right-0 mt-2 w-72 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-lg z-40 overflow-hidden">
                    <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center justify-between">
                      <span className="text-xs font-semibold text-[#0F172A]">
                        Bekleyen İşlemler
                      </span>
                      <button
                        type="button"
                        onClick={() => setNotificationsOpen(false)}
                        aria-label="Bildirim penceresini kapat"
                        className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="divide-y divide-[#E2E8F0]">
                      {notificationItems.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={item.onClick}
                          className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-[#F8FAFC] transition-colors cursor-pointer text-left"
                        >
                          <span className="text-[#334155] font-medium">{item.label}</span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              item.count > 0 ? 'text-[#EA580C]' : 'text-[#94A3B8]'
                            }`}
                          >
                            {item.count}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {activeSection === 'products' && canAccessAdminSection(adminRole, 'products') && (
                <button
                  type="button"
                  onClick={() => setCsvImportModalOpen(true)}
                  className="btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                  CSV İçe Aktar
                </button>
              )}

              {(activeSection === 'overview' ||
                activeSection === 'products' ||
                activeSection === 'inventory') &&
                canAccessAdminSection(adminRole, 'editor') && (
                  <button
                    type="button"
                    onClick={openNewProductEditor}
                    className="btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    Yeni Ürün Ekle
                  </button>
                )}

              {activeSection === 'editor' && (
                <button
                  type="button"
                  onClick={() => navigateTo('products')}
                  className="btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Ürünlere Dön
                </button>
              )}

              {activeSection === 'orders' && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setManualOrderModalOpen(true)}
                    className="btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Manuel Sipariş
                  </button>
                  <button
                    type="button"
                    onClick={handleExportOrdersCsv}
                    disabled={filteredOrders.length === 0}
                    className="btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    <Download className="w-3.5 h-3.5" />
                    CSV İndir
                  </button>
                  <button
                    type="button"
                    disabled={ordersLoading}
                    onClick={() => void loadOrders()}
                    className="btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                    Yenile
                  </button>
                </div>
              )}

              {activeSection === 'insights' && (
                <button
                  type="button"
                  disabled={insightsLoading}
                  onClick={handleRunInsights}
                  className="btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  {insightsLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {insights.length > 0 ? 'Analizi Yenile' : 'Analiz Oluştur'}
                </button>
              )}
            </div>
          </header>

          {/* Status Feedback Bar */}
          {(feedback || errorMsg) && (
            <div className="px-6 md:px-8 pt-5">
              {feedback && (
                <div className="flex items-center justify-between gap-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-4 py-3 text-xs font-medium text-[#0F172A]">
                  <span className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-[#16A34A] shrink-0" />
                    {feedback}
                  </span>
                  <button
                    type="button"
                    onClick={() => setFeedback('')}
                    aria-label="Bildirimi kapat"
                    className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {errorMsg && (
                <div className="flex items-center justify-between gap-3 rounded-lg bg-[#FFFFFF] border border-[#8C2F2F]/40 px-4 py-3 text-xs font-medium text-[#8C2F2F]">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {errorMsg}
                  </span>
                  <button
                    type="button"
                    onClick={() => setErrorMsg('')}
                    aria-label="Hatayı kapat"
                    className="text-[#8C2F2F] hover:opacity-75 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
              {pendingNavSection && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-[#FFF7ED] border border-[#FED7AA] px-4 py-3 text-xs text-[#9A3412] mt-2">
                  <span className="font-medium">
                    Kaydedilmemiş ürün değişiklikleriniz var. Çıkmak istediğinize emin misiniz?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const target = pendingNavSection;
                        setEditorDirty(false);
                        navigateTo(target, true);
                      }}
                      className="px-3 py-1 rounded bg-[#EA580C] text-white font-medium cursor-pointer"
                    >
                      Değişiklikleri At & Çık
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingNavSection(null)}
                      className="px-3 py-1 rounded border border-[#FED7AA] bg-white text-[#9A3412] cursor-pointer"
                    >
                      Düzenlemeye Devam Et
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Active Workspace Content */}
          <div ref={workspaceContentRef} className="flex-1 p-6 md:p-8 space-y-8 scroll-mt-24">
            {/* ==================== 1. OVERVIEW ==================== */}
            {activeSection === 'overview' && (
              <AdminOverviewSection
                products={products}
                categories={categories}
                orders={orders}
                totalOrdersCount={totalOrdersCount}
                ordersLoading={ordersLoading}
                ordersLoaded={ordersLoaded}
                catalogSynced={catalogSynced}
                seeding={seeding}
                reviewSeedMissingUsers={reviewSeedStatus?.missingUsers ?? 0}
                reviewSeedMissingReviews={reviewSeedStatus?.missingReviews ?? 0}
                syncingReviews={syncingReviewsSeed}
                reviewSyncProgress={reviewSyncProgress}
                pendingReviewsCount={pendingReviewsCount}
                openSupportCount={openSupportCount}
                womenPendingCount={womenPendingCount}
                storeSettings={storeSettings}
                onRefreshData={() => {
                  void loadOrders();
                  void loadSidebarBadgeCounts();
                }}
                onSeedCatalog={() => void handleSeedCatalog()}
                onSyncReviewsAndCustomers={
                  adminRole === 'super_admin' ? () => void handleSyncReviewsAndCustomers() : undefined
                }
                onOpenNewProduct={openNewProductEditor}
                onEditProduct={startEdit}
                onOpenOrderDetail={(orderId) => {
                  navigateTo('orders');
                  if (expandedOrderId !== orderId) {
                    void toggleOrderExpand(orderId);
                  }
                }}
                onOpenOrdersWithStatus={(status) => {
                  setOrderStatusFilter(status);
                  navigateTo('orders');
                }}
                onOpenProductsWithCategory={(category) => {
                  setCategoryFilter(category);
                  setStockFilter('all');
                  navigateTo('products');
                }}
                onNavigate={(section) => navigateTo(section)}
              />
            )}

            {/* ==================== 2. PRODUCTS LIST ==================== */}
            {activeSection === 'products' && (
              <div className="space-y-5">
                {/* Filter Toolbar */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 flex-1">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={productSearch}
                        onChange={(e) => setProductSearch(e.target.value)}
                        placeholder="Ürün adı veya SKU ara..."
                        className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>

                    <select
                      aria-label="Kategoriye göre filtrele"
                      value={categoryFilter}
                      onChange={(e) =>
                        setCategoryFilter(e.target.value as 'Tümü' | ProductCategory)
                      }
                      className="px-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] focus:outline-none focus:border-[#EA580C] cursor-pointer"
                    >
                      <option value="Tümü">Tüm Kategoriler ({products.length})</option>
                      {categoryNames.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Interactive Stock Filter Tabs */}
                  <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#F1F5F9] self-start md:self-auto">
                    {(
                      [
                        { id: 'all', label: 'Tümü' },
                        { id: 'low', label: 'Düşük Stok' },
                        { id: 'out', label: 'Tükendi' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setStockFilter(tab.id)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                          stockFilter === tab.id
                            ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                            : 'text-[#475569] hover:text-[#0F172A]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Sync Hydrated Variant Prices to Database Banner */}
                {hydratedVariantProducts.length > 0 && (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-3 text-xs">
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#9A3412]">
                        {hydratedVariantProducts.length} kayıtlı ürünün gramaj / varyant fiyatları henüz veritabanına yazılmadı
                      </p>
                      <p className="text-[#7C2D12]/80">
                        Mağazada otomatik hesaplanan tüm seçenek fiyatlarını tek tıkla veritabanına kaydedip istediğiniz gibi düzenleyebilirsiniz.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={syncingVariantPrices}
                      onClick={() => void handleSyncVariantPricesToFirestore()}
                      className="btn-primary px-3.5 py-2 text-xs inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      {syncingVariantPrices ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Database className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {syncingVariantPrices
                          ? 'Kaydediliyor...'
                          : 'Varyant Fiyatlarını Veritabanına Kaydet'}
                      </span>
                    </button>
                  </div>
                )}

                {/* Bulk Actions Toolbar */}
                {selectedProductIds.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FED7AA] bg-[#FFF7ED] px-4 py-2.5 text-xs">
                    <span className="font-semibold text-[#9A3412]">
                      {selectedProductIds.length} ürün seçildi
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={bulkActionBusy}
                        onClick={() => void handleBulkProductAction('publish')}
                        className="px-2.5 py-1 rounded border border-[#E2E8F0] bg-white text-[#0F172A] hover:border-[#16A34A] cursor-pointer"
                      >
                        Yayına Al
                      </button>
                      <button
                        type="button"
                        disabled={bulkActionBusy}
                        onClick={() => void handleBulkProductAction('draft')}
                        className="px-2.5 py-1 rounded border border-[#E2E8F0] bg-white text-[#0F172A] cursor-pointer"
                      >
                        Taslağa Al
                      </button>
                      <div className="inline-flex items-center gap-1">
                        <input
                          type="number"
                          value={bulkPriceDeltaPct}
                          onChange={(e) => setBulkPriceDeltaPct(e.target.value)}
                          placeholder="±%"
                          className="w-16 px-2 py-1 rounded border border-[#E2E8F0] bg-white text-xs tabular-nums"
                        />
                        <button
                          type="button"
                          disabled={bulkActionBusy || !bulkPriceDeltaPct}
                          onClick={() => void handleBulkProductAction('price-adjust')}
                          className="px-2.5 py-1 rounded border border-[#E2E8F0] bg-white text-[#0F172A] cursor-pointer disabled:opacity-40"
                        >
                          Fiyat Uygula
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleBulkProductAction('export-csv')}
                        className="px-2.5 py-1 rounded border border-[#E2E8F0] bg-white text-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3" /> CSV
                      </button>
                      <button
                        type="button"
                        disabled={bulkActionBusy}
                        onClick={() => void handleBulkProductAction('delete')}
                        className="px-2.5 py-1 rounded bg-[#991B1B] text-white font-medium cursor-pointer"
                      >
                        Seçilenleri Sil
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedProductIds([])}
                        className="text-[#64748B] hover:text-[#0F172A] underline cursor-pointer"
                      >
                        Temizle
                      </button>
                    </div>
                  </div>
                )}

                {/* Product Table */}
                <div className="border border-[#E2E8F0] rounded-xl overflow-x-auto">
                  {filteredProducts.length === 0 ? (
                    <div className="p-12 text-center space-y-3">
                      <p className="text-sm font-medium text-[#0F172A]">
                        Aramanızla eşleşen ürün bulunamadı
                      </p>
                      <p className="text-xs text-[#64748B]">
                        Farklı bir anahtar kelime deneyebilir veya filtreleri sıfırlayabilirsiniz.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setProductSearch('');
                          setCategoryFilter('Tümü');
                          setStockFilter('all');
                        }}
                        className="btn-secondary px-4 py-2 text-xs"
                      >
                        Filtreleri Temizle
                      </button>
                    </div>
                  ) : (
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                          <th className="py-3 pl-4 pr-2 w-8">
                            <input
                              type="checkbox"
                              aria-label="Sayfadaki tüm ürünleri seç"
                              checked={
                                paginatedProducts.length > 0 &&
                                paginatedProducts.every((p) => selectedProductIds.includes(p.id))
                              }
                              onChange={(e) => {
                                if (e.target.checked) {
                                  const ids = new Set([
                                    ...selectedProductIds,
                                    ...paginatedProducts.map((p) => p.id),
                                  ]);
                                  setSelectedProductIds(Array.from(ids));
                                } else {
                                  const pageSet = new Set(paginatedProducts.map((p) => p.id));
                                  setSelectedProductIds((prev) =>
                                    prev.filter((id) => !pageSet.has(id)),
                                  );
                                }
                              }}
                              className="w-3.5 h-3.5 accent-[#EA580C] cursor-pointer"
                            />
                          </th>
                          <th className="py-3 px-4 font-medium">
                            <button
                              type="button"
                              onClick={() => handleSortProducts('title')}
                              className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                            >
                              Ürün <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="py-3 px-4 font-medium">
                            <button
                              type="button"
                              onClick={() => handleSortProducts('category')}
                              className={`inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer ${
                                productSortBy === 'category' ? 'text-[#0F172A] font-semibold' : ''
                              }`}
                            >
                              Kategori <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="py-3 px-4 font-medium whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleSortProducts('createdAt')}
                              className={`inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer ${
                                productSortBy === 'createdAt' ? 'text-[#0F172A] font-semibold' : ''
                              }`}
                            >
                              Eklenme Tarihi <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="py-3 px-4 font-medium text-right">
                            <button
                              type="button"
                              onClick={() => handleSortProducts('price')}
                              className={`inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer ml-auto ${
                                productSortBy === 'price' ? 'text-[#0F172A] font-semibold' : ''
                              }`}
                            >
                              Fiyat <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="py-3 px-4 font-medium text-right">
                            <button
                              type="button"
                              onClick={() => handleSortProducts('stock')}
                              className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer ml-auto"
                            >
                              Stok <ArrowUpDown className="w-3 h-3" />
                            </button>
                          </th>
                          <th className="py-3 px-4 font-medium">Durum</th>
                          <th className="py-3 px-4 font-medium text-right">İşlemler</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {paginatedProducts.map((product) => {
                          const stockMeta = getStockLabel(product.stock);
                          const isConfirmingDelete = confirmDeleteId === product.id;
                          const isSelected = selectedProductIds.includes(product.id);
                          return (
                            <tr
                              key={product.id}
                              className={`transition-colors ${
                                isSelected
                                  ? 'bg-[#FFF7ED]/40'
                                  : 'hover:bg-[#F8FAFC]/80'
                              }`}
                            >
                              <td className="py-3 pl-4 pr-2">
                                <input
                                  type="checkbox"
                                  aria-label={`${product.title} seç`}
                                  checked={isSelected}
                                  onChange={(e) => {
                                    setSelectedProductIds((prev) =>
                                      e.target.checked
                                        ? [...prev, product.id]
                                        : prev.filter((id) => id !== product.id),
                                    );
                                  }}
                                  className="w-3.5 h-3.5 accent-[#EA580C] cursor-pointer"
                                />
                              </td>
                              <td className="py-3 px-4">
                                <div className="flex items-center gap-3 min-w-[220px]">
                                  <ProductVisual
                                    imageUrl={product.imageUrl}
                                    svgVariant={product.svgVariant}
                                    title={product.title}
                                    category={product.category}
                                    className="w-10 h-10 rounded-lg border border-[#E2E8F0] shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-medium text-[#0F172A] truncate max-w-[260px]">
                                      {product.title}
                                    </p>
                                    <p className="font-mono text-[11px] text-[#64748B] truncate">
                                      {product.sku}
                                      {Array.isArray(product.imageUrls) &&
                                        product.imageUrls.length > 0 && (
                                          <span> · {product.imageUrls.length} görsel</span>
                                        )}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-[#475569] whitespace-nowrap">
                                {product.category}
                              </td>
                              <td className="py-3 px-4 text-[#475569] whitespace-nowrap">
                                {product.createdAt ? (
                                  <div className="leading-tight">
                                    <div className="font-mono tabular-nums text-[12px] text-[#0F172A]">
                                      {new Date(product.createdAt).toLocaleDateString('tr-TR')}
                                    </div>
                                    <div className="font-mono tabular-nums text-[10px] text-[#64748B]">
                                      {new Date(product.createdAt).toLocaleTimeString('tr-TR', {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </div>
                                  </div>
                                ) : (
                                  <span className="text-[11px] text-[#94A3B8]">—</span>
                                )}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-right font-medium text-[#0F172A] whitespace-nowrap">
                                {(() => {
                                  const range = getProductPriceRange(product);
                                  const variantCount = getProductVariantOptions(product).length;
                                  return (
                                    <>
                                      <div>
                                        {product.compareAtPrice &&
                                          product.compareAtPrice > range.min && (
                                            <span className="line-through text-[10px] text-[#94A3B8] mr-1.5">
                                              {formatTRY(product.compareAtPrice)}
                                            </span>
                                          )}
                                        {range.hasRange
                                          ? `${formatTRY(range.min)} – ${formatTRY(range.max)}`
                                          : formatTRY(range.min)}
                                      </div>
                                      {variantCount > 1 && (
                                        <p className="text-[10px] font-sans font-normal text-[#64748B]">
                                          {variantCount} seçenek
                                        </p>
                                      )}
                                      {typeof product.costPrice === 'number' &&
                                        product.costPrice > 0 &&
                                        range.min > 0 && (
                                          <p className="text-[10px] font-normal text-[#16A34A]">
                                            Marj %
                                            {Math.round(
                                              ((range.min - product.costPrice) / range.min) * 100,
                                            )}
                                          </p>
                                        )}
                                    </>
                                  );
                                })()}
                              </td>
                              <td className="py-3 px-4 font-mono tabular-nums text-right whitespace-nowrap">
                                <span className="text-[#0F172A] font-medium">{product.stock}</span>
                                <span className={`ml-1.5 text-[11px] ${stockMeta.colorClass}`}>
                                  ({stockMeta.label})
                                </span>
                              </td>
                              <td className="py-3 px-4 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => void handleQuickToggleProduct(product, 'active')}
                                    className={`px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer border ${
                                      product.active
                                        ? 'text-[#16A34A] border-[#BBF7D0] bg-[#F0FDF4]'
                                        : 'text-[#64748B] border-[#E2E8F0] bg-[#F8FAFC]'
                                    }`}
                                  >
                                    {product.active ? 'Yayında' : 'Taslak'}
                                  </button>
                                  <button
                                    type="button"
                                    title={product.featured ? 'Öne çıkandan kaldır' : 'Öne çıkar'}
                                    aria-label={`${product.title} öne çıkar`}
                                    onClick={() => void handleQuickToggleProduct(product, 'featured')}
                                    className={`p-1 rounded cursor-pointer ${
                                      product.featured
                                        ? 'text-[#EA580C]'
                                        : 'text-[#CBD5E1] hover:text-[#64748B]'
                                    }`}
                                  >
                                    <Star
                                      className={`w-3.5 h-3.5 ${product.featured ? 'fill-current' : ''}`}
                                    />
                                  </button>
                                </div>
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                {isConfirmingDelete ? (
                                  <span className="inline-flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={deletingId === product.id}
                                      onClick={() => void handleDeleteProduct(product.id)}
                                      className="text-[#8C2F2F] font-semibold hover:underline cursor-pointer"
                                    >
                                      {deletingId === product.id ? 'Siliniyor...' : 'Onayla'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteId(null)}
                                      className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                                    >
                                      İptal
                                    </button>
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-2.5">
                                    {onPreviewProduct && (
                                      <button
                                        type="button"
                                        title="Vitrinde gör"
                                        aria-label={`${product.title} vitrinde gör`}
                                        onClick={() => onPreviewProduct(product)}
                                        className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                                      >
                                        <ExternalLink className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      title="Kopyala"
                                      aria-label={`${product.title} kopyala`}
                                      onClick={() => duplicateProduct(product)}
                                      className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                                    >
                                      <Copy className="w-3.5 h-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => startEdit(product)}
                                      className="inline-flex items-center gap-1 font-medium text-[#EA580C] hover:underline cursor-pointer"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                      Düzenle
                                    </button>
                                    {product.fromFirestore && (
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(product.id)}
                                        aria-label={`${product.title} ürününü sil`}
                                        className="text-[#64748B] hover:text-[#8C2F2F] cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>

                <AdminPaginationBar
                  currentPage={safeProductsPage}
                  totalItems={filteredProducts.length}
                  unfilteredTotal={products.length}
                  pageSize={productsPageSize}
                  itemLabel="ürün gösteriliyor"
                  onPageChange={(page) => {
                    setProductsPage(page);
                    scrollWorkspaceTop();
                  }}
                  onPageSizeChange={setProductsPageSize}
                />
              </div>
            )}

            {/* ==================== 2B. CATEGORIES ==================== */}
            {activeSection === 'categories' && (
              <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
                {/* Left Column: Category List */}
                <div className="xl:col-span-7 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="relative flex-1 max-w-sm">
                      <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={categorySearch}
                        onChange={(e) => setCategorySearch(e.target.value)}
                        placeholder="Kategori adı veya açıklama ara..."
                        className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <p className="text-xs text-[#64748B] tabular-nums">
                      Toplam <span className="font-semibold text-[#0F172A]">{categories.length}</span> kategori
                    </p>
                  </div>

                  <div className="border border-[#E2E8F0] rounded-xl overflow-x-auto">
                    {filteredCategories.length === 0 ? (
                      <div className="p-10 text-center space-y-2">
                        <p className="text-sm font-medium text-[#0F172A]">
                          Aramanızla eşleşen kategori bulunamadı
                        </p>
                        <button
                          type="button"
                          onClick={() => setCategorySearch('')}
                          className="btn-secondary px-4 py-2 text-xs"
                        >
                          Aramayı Temizle
                        </button>
                      </div>
                    ) : (
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                            <th className="py-3 px-4 font-medium">Kategori</th>
                            <th className="py-3 px-4 font-medium text-right">Ürün</th>
                            <th className="py-3 px-4 font-medium text-right">Sıra</th>
                            <th className="py-3 px-4 font-medium text-right">İşlemler</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0]">
                          {paginatedCategories.map((cat) => {
                            const CatIcon = getCategoryIcon(cat.icon);
                            const productCount = products.filter(
                              (p) => p.category === cat.name,
                            ).length;
                            const isConfirming = confirmDeleteCategoryId === cat.id;
                            const isEditingRow = editingCategory?.id === cat.id;

                            return (
                              <tr
                                key={cat.id}
                                className={`transition-colors ${
                                  isEditingRow ? 'bg-[#FFF7ED]/70' : 'hover:bg-[#F8FAFC]/80'
                                }`}
                              >
                                <td className="py-3 px-4">
                                  <div className="flex items-start gap-3 min-w-[200px]">
                                    <span className="w-9 h-9 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] text-[#EA580C] flex items-center justify-center shrink-0">
                                      <CatIcon className="w-4 h-4" />
                                    </span>
                                    <div className="min-w-0">
                                      <p className="font-medium text-[#0F172A] truncate max-w-[240px]">
                                        {cat.name}
                                      </p>
                                      <p className="text-[11px] text-[#64748B] line-clamp-1 mt-0.5">
                                        {cat.subtitle || 'Alt açıklama girilmedi'}
                                      </p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-4 font-mono tabular-nums text-right text-[#475569] whitespace-nowrap">
                                  {productCount}
                                </td>
                                <td className="py-3 px-4 font-mono tabular-nums text-right text-[#64748B] whitespace-nowrap">
                                  {cat.sortOrder}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  {isConfirming ? (
                                    <div className="inline-flex flex-col items-end gap-1.5">
                                      {productCount > 0 && categories.length > 1 && (
                                        <div className="flex flex-col items-end gap-1">
                                          <span className="text-[10px] text-[#D97706] font-medium">
                                            {productCount} ürünü şuraya taşı:
                                          </span>
                                          <select
                                            aria-label="Hedef kategori seç"
                                            value={
                                              reassignTargetByCat[cat.id] ||
                                              categories.find((c) => c.id !== cat.id)?.name ||
                                              ''
                                            }
                                            onChange={(e) =>
                                              setReassignTargetByCat((prev) => ({
                                                ...prev,
                                                [cat.id]: e.target.value,
                                              }))
                                            }
                                            className="px-2 py-1 text-[11px] rounded border border-[#E2E8F0] bg-white text-[#0F172A]"
                                          >
                                            {categories
                                              .filter((c) => c.id !== cat.id)
                                              .map((other) => (
                                                <option key={other.id} value={other.name}>
                                                  {other.name}
                                                </option>
                                              ))}
                                          </select>
                                        </div>
                                      )}
                                      <span className="inline-flex items-center gap-2">
                                        <button
                                          type="button"
                                          disabled={deletingCategoryId === cat.id}
                                          onClick={() => void handleDeleteCategory(cat)}
                                          className="text-[#8C2F2F] font-semibold hover:underline cursor-pointer"
                                        >
                                          {deletingCategoryId === cat.id
                                            ? 'Kaldırılıyor...'
                                            : 'Taşı & Kaldır'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteCategoryId(null)}
                                          className="text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                                        >
                                          İptal
                                        </button>
                                      </span>
                                    </div>
                                  ) : (
                                    <span className="inline-flex items-center gap-3">
                                      <button
                                        type="button"
                                        onClick={() => startEditCategory(cat)}
                                        className="inline-flex items-center gap-1 font-medium text-[#EA580C] hover:underline cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" />
                                        Düzenle
                                      </button>
                                      <button
                                        type="button"
                                        disabled={categories.length <= 1}
                                        onClick={() => setConfirmDeleteCategoryId(cat.id)}
                                        aria-label={`${cat.name} kategorisini kaldır`}
                                        title={
                                          categories.length <= 1
                                            ? 'En az 1 kategori kalmalıdır'
                                            : 'Kategoriyi kaldır'
                                        }
                                        className="text-[#64748B] hover:text-[#8C2F2F] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>

                  <AdminPaginationBar
                    currentPage={safeCategoriesPage}
                    totalItems={filteredCategories.length}
                    unfilteredTotal={categories.length}
                    pageSize={categoriesPageSize}
                    pageSizeOptions={[5, 10, 20]}
                    itemLabel="kategori gösteriliyor"
                    onPageChange={(page) => {
                      setCategoriesPage(page);
                      scrollWorkspaceTop();
                    }}
                    onPageSizeChange={setCategoriesPageSize}
                  />
                </div>

                {/* Right Column: Add / Edit Category Form */}
                <div className="xl:col-span-5">
                  <form
                    onSubmit={handleSaveCategory}
                    className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#E2E8F0]">
                      <div>
                        <h2 className="text-sm font-semibold text-[#0F172A]">
                          {editingCategory ? 'Kategoriyi Düzenle' : 'Yeni Kategori Ekle'}
                        </h2>
                        <p className="text-[11px] text-[#64748B] mt-0.5">
                          {editingCategory
                            ? `"${editingCategory.name}" bilgilerini güncelleyin`
                            : 'Eklenen kategori menüde, katalogda ve ürün formunda anında görünür'}
                        </p>
                      </div>
                      {editingCategory && (
                        <button
                          type="button"
                          onClick={() => resetCategoryForm()}
                          className="text-xs font-medium text-[#64748B] hover:text-[#0F172A] cursor-pointer whitespace-nowrap"
                        >
                          Yeni Ekle
                        </button>
                      )}
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                        Kategori Adı
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        maxLength={60}
                        value={categoryForm.name}
                        onChange={(e) =>
                          setCategoryForm((f) => ({ ...f, name: e.target.value }))
                        }
                        placeholder="Örn: Organik Pekmez & Reçel"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                        Kısa Açıklama (isteğe bağlı)
                      </label>
                      <input
                        type="text"
                        maxLength={140}
                        value={categoryForm.subtitle}
                        onChange={(e) =>
                          setCategoryForm((f) => ({ ...f, subtitle: e.target.value }))
                        }
                        placeholder="Örn: Yayla dut pekmezi, likapa ve karayemiş reçelleri"
                        className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                        Simge Seçimi
                      </label>
                      <div className="grid grid-cols-4 gap-1.5">
                        {CATEGORY_ICON_LIST.map((item) => {
                          const IconComp = item.icon;
                          const selected = categoryForm.icon === item.key;
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() =>
                                setCategoryForm((f) => ({ ...f, icon: item.key }))
                              }
                              aria-pressed={selected}
                              className={`flex flex-col items-center justify-center gap-1 p-2 rounded-lg border text-[10px] font-medium transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#FFF7ED] border-[#EA580C] text-[#EA580C]'
                                  : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A]'
                              }`}
                            >
                              <IconComp className="w-4 h-4 shrink-0" />
                              <span className="truncate w-full text-center">{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                        Sıra Numarası
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1000}
                        value={categoryForm.sortOrder}
                        onChange={(e) =>
                          setCategoryForm((f) => ({
                            ...f,
                            sortOrder: Math.max(0, Math.min(1000, Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-28 px-3 py-2 text-sm font-mono tabular-nums rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>

                    <div className="pt-2 flex items-center justify-end gap-2">
                      {editingCategory && (
                        <button
                          type="button"
                          onClick={() => resetCategoryForm()}
                          className="btn-secondary px-4 py-2 text-xs"
                        >
                          Vazgeç
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={savingCategory}
                        className="btn-primary px-5 py-2.5 text-xs inline-flex items-center gap-1.5"
                      >
                        {savingCategory ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : editingCategory ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        {editingCategory ? 'Değişiklikleri Kaydet' : 'Kategori Ekle'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* ==================== 3. PRODUCT EDITOR ==================== */}
            {activeSection === 'editor' && (
              <form
                onSubmit={handleSaveProduct}
                onChangeCapture={() => {
                  if (!editorDirty) setEditorDirty(true);
                }}
                className="space-y-8"
              >
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
                  {/* Left Column: Core Info, Pricing & Specs */}
                  <div className="xl:col-span-7 space-y-7">
                    {/* Temel Bilgiler */}
                    <div className="space-y-4">
                      <h2 className="text-sm font-semibold text-[#0F172A] pb-2 border-b border-[#E2E8F0]">
                        Temel Bilgiler
                      </h2>
                      <div>
                        <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                          Ürün Adı
                        </label>
                        <input
                          type="text"
                          required
                          value={form.title}
                          onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                          placeholder="Örn: Hemşin Yaylası Kestane Balı"
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Kategori
                          </label>
                          <select
                            value={form.category}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                category: e.target.value as ProductCategory,
                              }))
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] focus:outline-none focus:border-[#EA580C]"
                          >
                            {!categoryNames.includes(form.category) && form.category && (
                              <option value={form.category}>{form.category}</option>
                            )}
                            {categoryNames.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            SKU Kodu
                          </label>
                          <input
                            type="text"
                            required
                            value={form.sku}
                            onChange={(e) => setForm((f) => ({ ...f, sku: e.target.value }))}
                            placeholder="KCKR-BAL-07"
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] font-mono focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                          Ürün Açıklaması
                        </label>
                        <textarea
                          rows={4}
                          required
                          value={form.description}
                          onChange={(e) =>
                            setForm((f) => ({ ...f, description: e.target.value }))
                          }
                          placeholder="Ürünün yöresi, hasat yöntemi ve saklama koşullarını açıklayın..."
                          className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] resize-y focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                    </div>

                    {/* Fiyatlandırma & Stok */}
                    <div className="space-y-4">
                      <h2 className="text-sm font-semibold text-[#0F172A] pb-2 border-b border-[#E2E8F0]">
                        Fiyatlandırma ve Stok
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Satış Fiyatı (TRY)
                          </label>
                          <input
                            type="number"
                            required
                            min={1}
                            value={form.price}
                            onChange={(e) => {
                              const nextPrice = Number(e.target.value);
                              setForm((f) => ({
                                ...f,
                                price: nextPrice,
                                variantOptions:
                                  f.variantOptions.length > 0
                                    ? f.variantOptions.map((opt, idx) =>
                                        idx === 0 && nextPrice > 0
                                          ? { ...opt, price: nextPrice }
                                          : opt,
                                      )
                                    : f.variantOptions,
                              }));
                              setEditorDirty(true);
                            }}
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] font-mono tabular-nums focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Üstü Çizili Fiyat (ops.)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={form.compareAtPrice || ''}
                            placeholder="Örn: 550"
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                compareAtPrice: Number(e.target.value || 0),
                              }))
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] font-mono tabular-nums focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Stok Adedi
                          </label>
                          <input
                            type="number"
                            required
                            min={0}
                            value={form.stock}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, stock: Number(e.target.value) }))
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] font-mono tabular-nums focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      </div>

                      {/* Maliyet, KDV, Barkod ve Ağırlık */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Alış Maliyeti (TL)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={form.costPrice || ''}
                            placeholder="Örn: 280"
                            onChange={(e) =>
                              setForm((f) => ({ ...f, costPrice: Number(e.target.value || 0) }))
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] font-mono tabular-nums focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            KDV Oranı
                          </label>
                          <select
                            value={form.taxRate}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, taxRate: Number(e.target.value) }))
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] font-mono tabular-nums focus:outline-none focus:border-[#EA580C] cursor-pointer"
                          >
                            {TAX_RATES.map((rate) => (
                              <option key={rate} value={rate}>
                                %{rate} KDV
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Barkod / EAN
                          </label>
                          <input
                            type="text"
                            maxLength={40}
                            value={form.barcode}
                            placeholder="869..."
                            onChange={(e) =>
                              setForm((f) => ({ ...f, barcode: e.target.value }))
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] font-mono focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Ağırlık (g)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={form.weightGrams || ''}
                            placeholder="Örn: 500"
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                weightGrams: Number(e.target.value || 0),
                              }))
                            }
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] font-mono tabular-nums focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      </div>

                      {form.costPrice > 0 && form.price > 0 && (
                        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="text-[#475569]">
                            Tahmini Brüt Kâr:{' '}
                            <strong
                              className={`font-mono tabular-nums ${
                                form.price - form.costPrice >= 0
                                  ? 'text-[#16A34A]'
                                  : 'text-[#8C2F2F]'
                              }`}
                            >
                              {formatTRY(form.price - form.costPrice)}
                            </strong>
                          </span>
                          <span className="font-mono tabular-nums text-[#0F172A] font-semibold">
                            Brüt Marj: %
                            {(((form.price - form.costPrice) / form.price) * 100).toFixed(1)}
                          </span>
                        </div>
                      )}

                      {/* Ürün SEO Alanları */}
                      <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-3.5 space-y-3">
                        <p className="text-xs font-semibold text-[#0F172A]">
                          Ürün SEO Özelleştirme (İsteğe Bağlı)
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-[11px] font-medium text-[#475569]">
                                SEO Başlığı
                              </label>
                              <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                                {form.seoTitle.length}/120
                              </span>
                            </div>
                            <input
                              type="text"
                              maxLength={120}
                              value={form.seoTitle}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, seoTitle: e.target.value }))
                              }
                              placeholder="Boş bırakılırsa ürün adı kullanılır"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between mb-1">
                              <label className="text-[11px] font-medium text-[#475569]">
                                SEO Meta Açıklaması
                              </label>
                              <span className="font-mono text-[10px] text-[#64748B] tabular-nums">
                                {form.seoDescription.length}/240
                              </span>
                            </div>
                            <input
                              type="text"
                              maxLength={240}
                              value={form.seoDescription}
                              onChange={(e) =>
                                setForm((f) => ({ ...f, seoDescription: e.target.value }))
                              }
                              placeholder="Arama sonuçlarında görünecek kısa özet"
                              className="w-full px-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-6 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.active}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, active: e.target.checked }))
                            }
                            className="w-4 h-4 accent-[#EA580C] cursor-pointer"
                          />
                          Mağazada yayında göster
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.featured}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, featured: e.target.checked }))
                            }
                            className="w-4 h-4 accent-[#EA580C] cursor-pointer"
                          />
                          Öne çıkan vitrinde listele
                        </label>
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.isWomenCraft}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, isWomenCraft: e.target.checked }))
                            }
                            className="w-4 h-4 accent-[#BE123C] cursor-pointer"
                          />
                          Kadın Emeği Koleksiyonu
                        </label>
                      </div>
                    </div>

                    {/* Ürün Özellikleri */}
                    <div className="space-y-4">
                      <h2 className="text-sm font-semibold text-[#0F172A] pb-2 border-b border-[#E2E8F0]">
                        Özellikler ve Seçenekler
                      </h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            İçerik / Malzeme
                          </label>
                          <input
                            type="text"
                            required
                            value={form.material}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, material: e.target.value }))
                            }
                            placeholder="Örn: %100 Katkısız Kestane Balı"
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Gramaj / Ölçü
                          </label>
                          <input
                            type="text"
                            required
                            value={form.dimensions}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, dimensions: e.target.value }))
                            }
                            placeholder="Örn: 450 g cam kavanoz"
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Varyant Seçenekleri (virgülle ayırın)
                          </label>
                          <input
                            type="text"
                            value={form.variantsText}
                            onChange={(e) =>
                              setForm((f) => ({ ...f, variantsText: e.target.value }))
                            }
                            placeholder="250 g, 500 g, 1 kg"
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-[#0F172A] mb-1.5">
                            Kısa Not (isteğe bağlı)
                          </label>
                          <input
                            type="text"
                            value={form.badge}
                            onChange={(e) => setForm((f) => ({ ...f, badge: e.target.value }))}
                            placeholder="Örn: Yeni Hasat"
                            className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                          />
                        </div>
                      </div>

                      {/* Variant-level Price & Stock Matrix */}
                      <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-xs font-semibold text-[#0F172A]">
                              Gramaj / Varyant Bazlı Fiyat &amp; Stok
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              Her gramaj veya boyut seçeneğinin kendi fiyatı ve stoğu sitenin her yerinde (banner, kartlar, ürün detayı ve sepet) anında gösterilir.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const labelsFromText = form.variantsText
                                  .split(',')
                                  .map((v) => v.trim().slice(0, 60))
                                  .filter(Boolean)
                                  .slice(0, 8);
                                const labels =
                                  labelsFromText.length > 0
                                    ? labelsFromText
                                    : form.variantOptions
                                        .map((o) => o.label.trim())
                                        .filter(Boolean);
                                const generated = estimateVariantOptionsFromLabels(
                                  labels.length > 0 ? labels : ['500 g', '1 kg'],
                                  Math.max(1, Math.round(Number(form.price) || 100)),
                                  Math.max(0, Math.round(Number(form.stock) || 10)),
                                );
                                setForm((f) => ({
                                  ...f,
                                  price: generated[0]?.price ?? f.price,
                                  variantsText: generated.map((o) => o.label).join(', '),
                                  variantOptions: generated,
                                }));
                                setEditorDirty(true);
                              }}
                              className="px-2.5 py-1.5 rounded border border-[#FED7AA] bg-[#FFF7ED] text-[11px] font-medium text-[#C2410C] hover:bg-[#FFEDD5] cursor-pointer inline-flex items-center gap-1"
                            >
                              <Wand2 className="w-3 h-3" />
                              Otomatik Fiyat Hesapla
                            </button>
                            <button
                              type="button"
                              disabled={form.variantOptions.length >= 8}
                              onClick={() => {
                                setForm((f) => ({
                                  ...f,
                                  variantOptions: [
                                    ...f.variantOptions,
                                    { label: '', price: f.price || 100, stock: f.stock || 0 },
                                  ],
                                }));
                                setEditorDirty(true);
                              }}
                              className="px-2.5 py-1.5 rounded border border-[#CBD5E1] bg-white text-[11px] font-medium text-[#0F172A] hover:border-[#EA580C] cursor-pointer disabled:opacity-40"
                            >
                              + Seçenek Ekle
                            </button>
                          </div>
                        </div>
                        {form.variantOptions.length > 0 ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-12 gap-2 px-0.5 text-[10px] font-semibold uppercase tracking-wide text-[#64748B]">
                              <span className="col-span-5">Seçenek / Gramaj</span>
                              <span className="col-span-3">Fiyat (₺)</span>
                              <span className="col-span-3">Stok (Adet)</span>
                              <span className="col-span-1 text-center">Sil</span>
                            </div>
                            {form.variantOptions.map((opt, idx) => (
                              <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                                <input
                                  type="text"
                                  value={opt.label}
                                  placeholder="Örn: 500 g Paket"
                                  onChange={(e) => {
                                    const next = [...form.variantOptions];
                                    next[idx] = { ...next[idx], label: e.target.value };
                                    setForm((f) => ({
                                      ...f,
                                      variantOptions: next,
                                      variantsText: next
                                        .map((item) => item.label.trim())
                                        .filter(Boolean)
                                        .join(', '),
                                    }));
                                    setEditorDirty(true);
                                  }}
                                  className="col-span-5 px-2.5 py-1.5 text-xs rounded border border-[#E2E8F0] bg-white"
                                />
                                <input
                                  type="number"
                                  min={1}
                                  value={opt.price}
                                  placeholder="Fiyat"
                                  onChange={(e) => {
                                    const nextVal = Number(e.target.value);
                                    const next = [...form.variantOptions];
                                    next[idx] = { ...next[idx], price: nextVal };
                                    setForm((f) => ({
                                      ...f,
                                      price: idx === 0 && nextVal > 0 ? nextVal : f.price,
                                      variantOptions: next,
                                    }));
                                    setEditorDirty(true);
                                  }}
                                  className="col-span-3 px-2.5 py-1.5 text-xs rounded border border-[#E2E8F0] bg-white font-mono tabular-nums"
                                />
                                <input
                                  type="number"
                                  min={0}
                                  value={opt.stock}
                                  placeholder="Stok"
                                  onChange={(e) => {
                                    const next = [...form.variantOptions];
                                    next[idx] = { ...next[idx], stock: Number(e.target.value) };
                                    setForm((f) => ({ ...f, variantOptions: next }));
                                    setEditorDirty(true);
                                  }}
                                  className="col-span-3 px-2.5 py-1.5 text-xs rounded border border-[#E2E8F0] bg-white font-mono tabular-nums"
                                />
                                <button
                                  type="button"
                                  aria-label="Seçeneği kaldır"
                                  onClick={() => {
                                    setForm((f) => {
                                      const next = f.variantOptions.filter((_, i) => i !== idx);
                                      return {
                                        ...f,
                                        variantOptions: next,
                                        variantsText:
                                          next.length > 0
                                            ? next
                                                .map((item) => item.label.trim())
                                                .filter(Boolean)
                                                .join(', ')
                                            : f.variantsText,
                                      };
                                    });
                                    setEditorDirty(true);
                                  }}
                                  className="col-span-1 h-7 inline-flex items-center justify-center text-[#64748B] hover:text-[#8C2F2F] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] text-[#64748B]">
                            Henüz satır eklenmedi. Yukarıdaki seçenekleri girdikten sonra &ldquo;Otomatik Fiyat Hesapla&rdquo; ile tüm gramaj fiyatlarını oluşturabilirsiniz.
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right Column: AI Content Assistant + Multi-Image Gallery */}
                  <div className="xl:col-span-5 space-y-6">
                    {/* AI Generator Box */}
                    <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-5 space-y-3">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-[#0F172A]">
                          Yapay Zeka ile Hızlı Doldur
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Kısa bir ürün fikri yazın; başlık, açıklama, SKU ve önerilen fiyat otomatik
                          doldurulsun.
                        </p>
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={aiIdea}
                          onChange={(e) => {
                            setAiIdea(e.target.value);
                            if (aiError) setAiError('');
                          }}
                          placeholder="Örn: Kestane balı 450g, Hemşin yöresi"
                          className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                        />
                        <button
                          type="button"
                          disabled={aiGenerating || !aiIdea.trim()}
                          onClick={handleGenerateWithAi}
                          className="btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        >
                          {aiGenerating ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Wand2 className="w-3.5 h-3.5" />
                          )}
                          Oluştur
                        </button>
                      </div>
                      {aiError && (
                        <p className="text-[11px] font-medium text-[#8C2F2F] bg-[#FFFFFF] border border-[#8C2F2F]/30 rounded-lg px-3 py-2">
                          {aiError}
                        </p>
                      )}
                    </div>

                    {/* Multi-Image Gallery Editor */}
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (!dragOverGallery) setDragOverGallery(true);
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                          setDragOverGallery(false);
                        }
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverGallery(false);
                        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                          void handleUploadImageFiles(e.dataTransfer.files);
                        }
                      }}
                      className={`rounded-xl border p-5 space-y-4 transition-colors ${
                        dragOverGallery
                          ? 'border-[#EA580C] bg-[#FFF7ED]/50'
                          : 'border-[#E2E8F0] bg-[#FFFFFF]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-[#0F172A]">
                            Ürün Görselleri ({form.imageUrls.filter((u) => u.trim()).length} /{' '}
                            {form.imageUrls.length})
                          </p>
                          <p className="text-[11px] text-[#64748B] mt-0.5">
                            İlk görsel mağaza vitrininde kapak olarak kullanılır.
                          </p>
                        </div>
                        {form.imageUrls.length < MAX_IMAGE_SLOTS && (
                          <button
                            type="button"
                            onClick={() =>
                              setForm((f) => ({ ...f, imageUrls: [...f.imageUrls, ''] }))
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD5E1] bg-[#FFFFFF] text-[11px] font-medium text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C] cursor-pointer whitespace-nowrap shrink-0"
                          >
                            <ImagePlus className="w-3.5 h-3.5" />
                            Alan Ekle
                          </button>
                        )}
                      </div>

                      {/* Drag & Drop + Multi-File Upload Box with Auto Resize & Compression */}
                      <label
                        className={`flex flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed px-4 py-4 text-center transition-colors ${
                          uploadingImages
                            ? 'border-[#EA580C]/50 bg-[#FFF7ED]/60 cursor-wait'
                            : dragOverGallery
                              ? 'border-[#EA580C] bg-[#FFF7ED] cursor-pointer'
                              : 'border-[#CBD5E1] bg-[#F8FAFC] hover:border-[#EA580C] hover:bg-[#FFF7ED]/40 cursor-pointer'
                        }`}
                      >
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/avif,image/*"
                          multiple
                          disabled={uploadingImages}
                          onChange={(e) => {
                            if (e.target.files && e.target.files.length > 0) {
                              void handleUploadImageFiles(e.target.files);
                              e.target.value = '';
                            }
                          }}
                          className="sr-only"
                        />
                        {uploadingImages && uploadingSlotIndex === null ? (
                          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#EA580C]">
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Görseller boyutlandırılıyor ve sıkıştırılıyor...</span>
                          </div>
                        ) : (
                          <>
                            <span className="w-8 h-8 rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#EA580C] flex items-center justify-center">
                              <Upload className="w-4 h-4" />
                            </span>
                            <span className="text-xs font-semibold text-[#0F172A]">
                              Bilgisayardan Fotoğraf Yükle{' '}
                              <span className="font-normal text-[#64748B]">veya sürükleyip bırakın</span>
                            </span>
                            <span className="text-[11px] text-[#64748B]">
                              Maks. {SITE_IMAGE_MAX_EDGE}×{SITE_IMAGE_MAX_EDGE} px boyutuna küçültülür, WebP
                              sıkıştırılır ve ürün adına göre SEO uyumlu adlandırılır
                            </span>
                          </>
                        )}
                      </label>

                      {lastUploadStats && (
                        <div className="flex items-center justify-between gap-2 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 text-[11px] text-[#334155]">
                          <span className="inline-flex items-center gap-1.5 min-w-0">
                            <Check className="w-3.5 h-3.5 text-[#16A34A] shrink-0" />
                            <span className="truncate">{lastUploadStats}</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => setLastUploadStats('')}
                            aria-label="Optimizasyon bilgisini kapat"
                            className="text-[#64748B] hover:text-[#0F172A] cursor-pointer shrink-0"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      )}

                      <div className="space-y-2.5">
                        {form.imageUrls.map((url, idx) => (
                          <div key={idx} className="flex items-center gap-2">
                            <div className="w-10 h-10 rounded-lg overflow-hidden border border-[#E2E8F0] bg-[#F1F5F9] shrink-0 flex items-center justify-center">
                              {url.trim() && isSafeImageUrl(url.trim()) ? (
                                <img
                                  src={url.trim()}
                                  alt={`Görsel ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="text-[10px] font-mono text-[#64748B]">
                                  {idx + 1}
                                </span>
                              )}
                            </div>

                            <input
                              type="text"
                              value={url}
                              onChange={(e) => {
                                const next = [...form.imageUrls];
                                next[idx] = e.target.value;
                                setForm((f) => ({
                                  ...f,
                                  imageUrls: next,
                                  imageUrl: next.find((u) => u.trim()) || '',
                                }));
                              }}
                              placeholder={
                                idx === 0
                                  ? 'Kapak görseli URL (1. görsel)'
                                  : `${idx + 1}. görsel URL`
                              }
                              className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] focus:outline-none focus:border-[#EA580C]"
                            />

                            <label
                              title={`${idx + 1}. alana fotoğraf yükle`}
                              className={`w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#EA580C] hover:border-[#EA580C] flex items-center justify-center shrink-0 transition-colors ${
                                uploadingImages ? 'opacity-50 pointer-events-none' : 'cursor-pointer'
                              }`}
                            >
                              <input
                                type="file"
                                accept="image/jpeg,image/png,image/webp,image/avif,image/*"
                                disabled={uploadingImages}
                                aria-label={`${idx + 1}. alana fotoğraf yükle`}
                                onChange={(e) => {
                                  if (e.target.files && e.target.files.length > 0) {
                                    void handleUploadImageFiles(e.target.files, idx);
                                    e.target.value = '';
                                  }
                                }}
                                className="sr-only"
                              />
                              {uploadingSlotIndex === idx ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#EA580C]" />
                              ) : (
                                <Upload className="w-3.5 h-3.5" />
                              )}
                            </label>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={idx === 0}
                                title="Yukarı taşı"
                                aria-label={`${idx + 1}. görseli yukarı taşı`}
                                onClick={() => moveGalleryImage(idx, -1)}
                                className="w-7 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#0F172A] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                              >
                                <ChevronUp className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === form.imageUrls.length - 1}
                                title="Aşağı taşı"
                                aria-label={`${idx + 1}. görseli aşağı taşı`}
                                onClick={() => moveGalleryImage(idx, 1)}
                                className="w-7 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#0F172A] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                              >
                                <ChevronDown className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {idx > 0 && url.trim() && (
                              <button
                                type="button"
                                title="Kapak görseli yap"
                                aria-label={`${idx + 1}. görseli kapak yap`}
                                onClick={() => {
                                  const next = [...form.imageUrls];
                                  const [chosen] = next.splice(idx, 1);
                                  next.unshift(chosen);
                                  setForm((f) => ({ ...f, imageUrls: next, imageUrl: chosen }));
                                }}
                                className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#EA580C] hover:border-[#EA580C] flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <Star className="w-3.5 h-3.5" />
                              </button>
                            )}

                            {(url.trim() || form.imageUrls.length > MIN_IMAGE_SLOTS) && (
                              <button
                                type="button"
                                title={
                                  form.imageUrls.length > MIN_IMAGE_SLOTS
                                    ? 'Alanı kaldır'
                                    : 'Temizle'
                                }
                                aria-label={`${idx + 1}. görseli temizle`}
                                onClick={() => {
                                  if (form.imageUrls.length > MIN_IMAGE_SLOTS) {
                                    const next = form.imageUrls.filter((_, i) => i !== idx);
                                    setForm((f) => ({
                                      ...f,
                                      imageUrls: next,
                                      imageUrl: next.find((u) => u.trim()) || '',
                                    }));
                                  } else {
                                    const next = [...form.imageUrls];
                                    next[idx] = '';
                                    setForm((f) => ({
                                      ...f,
                                      imageUrls: next,
                                      imageUrl: next.find((u) => u.trim()) || '',
                                    }));
                                  }
                                }}
                                className="w-8 h-8 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#64748B] hover:text-[#8C2F2F] hover:border-[#8C2F2F]/40 flex items-center justify-center shrink-0 cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Form Action Footer */}
                <div className="pt-5 border-t border-[#E2E8F0] space-y-3">
                  {errorMsg && (
                    <div className="flex items-center gap-2 rounded-lg bg-[#FFFFFF] border border-[#8C2F2F]/40 px-4 py-2.5 text-xs font-medium text-[#8C2F2F]">
                      <AlertTriangle className="w-4 h-4 shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingProduct(null);
                        setForm(EMPTY_FORM);
                        navigateTo('products');
                      }}
                      className="btn-secondary px-5 py-2.5 text-xs"
                    >
                      Vazgeç
                    </button>
                    <button
                      type="submit"
                      disabled={saving || uploadingImages}
                      className="btn-primary px-6 py-2.5 text-xs inline-flex items-center gap-2 disabled:opacity-60"
                    >
                      {saving || uploadingImages ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      {uploadingImages
                        ? 'Görsel Yükleniyor...'
                        : editingProduct
                          ? 'Değişiklikleri Kaydet'
                          : 'Ürünü Kataloğa Ekle'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {/* ==================== 4. ORDERS ==================== */}
            {activeSection === 'orders' && (
              <div className="space-y-5">
                {/* Order Filters */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={orderSearch}
                      onChange={(e) => setOrderSearch(e.target.value)}
                      placeholder="Sipariş no, müşteri veya şehir ara..."
                      className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>

                  <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#F1F5F9]">
                    {(['Tümü', ...ORDER_STATUSES] as const).map((status) => {
                      const count =
                        status === 'Tümü'
                          ? orders.length
                          : orders.filter((o) => o.status === status).length;
                      return (
                        <button
                          key={status}
                          type="button"
                          onClick={() => setOrderStatusFilter(status)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                            orderStatusFilter === status
                              ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                              : 'text-[#475569] hover:text-[#0F172A]'
                          }`}
                        >
                          {status}{' '}
                          <span className="font-mono text-[11px] text-[#64748B] ml-1">
                            {count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Bulk Orders Selection Bar */}
                {selectedOrderIds.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#FED7AA] bg-[#FFF7ED] px-4 py-2.5 text-xs">
                    <span className="font-semibold text-[#9A3412] tabular-nums">
                      {selectedOrderIds.length} sipariş seçildi
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={bulkOrderBusy}
                        onClick={() => void handleOpenBulkPicking()}
                        className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#EA580C] inline-flex items-center gap-1.5 font-medium cursor-pointer disabled:opacity-50"
                      >
                        <ClipboardList className="w-3.5 h-3.5 text-[#EA580C]" />
                        Toplu Hazırlık Listesi Yazdır
                      </button>
                      {(['Hazırlanıyor', 'Kargoda', 'Teslim Edildi'] as OrderStatus[]).map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={bulkOrderBusy}
                          onClick={() => void handleBulkOrderStatusUpdate(st)}
                          className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:border-[#0F172A] cursor-pointer disabled:opacity-50"
                        >
                          {st} Yap
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSelectedOrderIds([])}
                        className="text-[#64748B] hover:text-[#0F172A] underline cursor-pointer"
                      >
                        Temizle
                      </button>
                    </div>
                  </div>
                )}

                {/* Orders Table / Expandable List */}
                {ordersLoading && !ordersLoaded ? (
                  <div className="py-12 flex items-center gap-2 text-xs text-[#64748B]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Siparişler yükleniyor...
                  </div>
                ) : filteredOrders.length === 0 ? (
                  <div className="border border-[#E2E8F0] rounded-xl p-12 text-center space-y-2">
                    <p className="text-sm font-medium text-[#0F172A]">
                      Bu kriterde sipariş bulunmuyor
                    </p>
                    <p className="text-xs text-[#64748B]">
                      Müşteriler sipariş verdikçe veya manuel sipariş ekledikçe burada listelenir.
                    </p>
                  </div>
                ) : (
                  <div className="border border-[#E2E8F0] rounded-xl divide-y divide-[#E2E8F0]">
                    {/* Page Select All Row */}
                    <div className="px-4 md:px-5 py-2.5 bg-[#F8FAFC] flex items-center justify-between gap-2 text-xs text-[#64748B]">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={
                            paginatedOrders.length > 0 &&
                            paginatedOrders.every((o) => selectedOrderIds.includes(o.id))
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedOrderIds(
                                Array.from(
                                  new Set([...selectedOrderIds, ...paginatedOrders.map((o) => o.id)]),
                                ),
                              );
                            } else {
                              const pageSet = new Set(paginatedOrders.map((o) => o.id));
                              setSelectedOrderIds((prev) => prev.filter((id) => !pageSet.has(id)));
                            }
                          }}
                          className="w-3.5 h-3.5 accent-[#EA580C] cursor-pointer"
                        />
                        <span>Bu sayfadaki siparişleri seç ({paginatedOrders.length})</span>
                      </label>
                      <span className="font-mono tabular-nums text-[11px]">
                        Toplam {filteredOrders.length} sipariş
                      </span>
                    </div>

                    {paginatedOrders.map((order) => {
                      const expanded = expandedOrderId === order.id;
                      const isOrderSelected = selectedOrderIds.includes(order.id);
                      const orderItems = itemsByOrder[order.id] || [];
                      const draft = orderMetaDrafts[order.id];
                      const currentPaymentStatus =
                        draft?.paymentStatus ?? order.paymentStatus ?? 'Ödeme Bekliyor';
                      const currentInvoiceType =
                        draft?.invoiceType ?? order.invoiceType ?? 'Bireysel';
                      const whatsAppMsg = buildWhatsAppOrderMessage(order);
                      const whatsAppHref = buildWhatsAppUrl(order.customerPhone, whatsAppMsg);
                      const dateLabel = order.createdAt
                        ? new Intl.DateTimeFormat('tr-TR', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                          }).format(order.createdAt)
                        : '—';

                      return (
                        <div key={order.id} className={isOrderSelected ? 'bg-[#FFF7ED]/30' : ''}>
                          <div className="p-4 md:px-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-[#F8FAFC]/70 transition-colors">
                            <div className="flex items-start gap-3 min-w-0">
                              <input
                                type="checkbox"
                                aria-label={`${order.orderNumber} siparişini seç`}
                                checked={isOrderSelected}
                                onChange={(e) => {
                                  setSelectedOrderIds((prev) =>
                                    e.target.checked
                                      ? [...prev, order.id]
                                      : prev.filter((id) => id !== order.id),
                                  );
                                }}
                                className="mt-1 w-3.5 h-3.5 accent-[#EA580C] cursor-pointer shrink-0"
                              />
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                                  <span className="font-mono tabular-nums font-semibold text-[#0F172A]">
                                    {order.orderNumber}
                                  </span>
                                  {order.trackingCode && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono text-[11px] font-semibold text-[#EA580C]">
                                        {order.trackingCode}
                                      </span>
                                    </>
                                  )}
                                  {order.isGuest && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[10px] font-medium text-[#475569]">
                                      Üyeliksiz
                                    </span>
                                  )}
                                  {order.source && order.source !== 'web' && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] border border-[#BFDBFE] text-[10px] font-medium text-[#1D4ED8]">
                                      {order.source === 'whatsapp'
                                        ? 'WhatsApp'
                                        : order.source === 'phone'
                                          ? 'Telefon'
                                          : 'Manuel'}
                                    </span>
                                  )}
                                  {order.paymentStatus && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                        order.paymentStatus === 'Ödendi'
                                          ? 'bg-[#F0FDF4] text-[#16A34A] border-[#BBF7D0]'
                                          : order.paymentStatus === 'İade Edildi' ||
                                              order.paymentStatus === 'Kısmi İade'
                                            ? 'bg-red-50 text-[#8C2F2F] border-red-200'
                                            : 'bg-[#FFFBEB] text-[#D97706] border-[#FDE68A]'
                                      }`}
                                    >
                                      {order.paymentStatus}
                                    </span>
                                  )}
                                  {order.returnStatus && order.returnStatus !== 'Yok' && (
                                    <span className="px-1.5 py-0.5 rounded bg-[#FFF7ED] border border-[#FED7AA] text-[10px] font-medium text-[#EA580C]">
                                      RMA: {order.returnStatus}
                                    </span>
                                  )}
                                  <span aria-hidden="true">·</span>
                                  <span>{dateLabel}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{order.paymentMethod}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="tabular-nums">{order.itemCount} parça</span>
                                </div>
                                <p className="text-sm font-medium text-[#0F172A] truncate">
                                  {order.customerName}{' '}
                                  <span className="text-xs font-normal text-[#64748B]">
                                    — {order.shippingCity}
                                  </span>
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 shrink-0">
                              <span className="font-mono text-sm font-semibold tabular-nums text-[#0F172A]">
                                {formatTRY(order.total)}
                              </span>

                              <select
                                aria-label={`${order.orderNumber} sipariş durumu`}
                                value={order.status}
                                disabled={updatingOrderId === order.id}
                                onChange={(e) =>
                                  handleOrderStatusChange(
                                    order.id,
                                    e.target.value as OrderStatus,
                                  )
                                }
                                className={`px-3 py-1.5 text-xs font-medium rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] cursor-pointer focus:outline-none focus:border-[#EA580C] ${getOrderStatusColor(order.status)}`}
                              >
                                {ORDER_STATUSES.map((st) => (
                                  <option key={st} value={st} className="text-[#0F172A]">
                                    {st}
                                  </option>
                                ))}
                              </select>

                              <button
                                type="button"
                                onClick={() => toggleOrderExpand(order.id)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#334155] hover:text-[#0F172A] hover:border-[#CBD5E1] cursor-pointer"
                              >
                                Detay
                                {expanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          {expanded && (
                            <div className="px-5 pb-5 pt-4 border-t border-[#E2E8F0] bg-[#F8FAFC] space-y-4">
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-[#475569]">
                                <div className="space-y-1">
                                  <p className="font-semibold text-[#0F172A]">Teslimat Bilgileri</p>
                                  <p>{order.shippingAddress}</p>
                                  <p className="tabular-nums">
                                    {order.postalCode} {order.shippingCity} · {order.customerPhone}
                                  </p>
                                  {order.customerNote && (
                                    <p className="pt-1 text-[#9A3412] bg-[#FFF7ED] border border-[#FED7AA] rounded px-2.5 py-1.5">
                                      <strong>Müşteri Notu:</strong> {order.customerNote}
                                    </p>
                                  )}
                                </div>
                                <div className="md:text-right tabular-nums space-y-1">
                                  <p>Ara Toplam: {formatTRY(order.subtotal)}</p>
                                  {Boolean(order.discountAmount && order.discountAmount > 0) && (
                                    <p className="text-[#16A34A]">
                                      İndirim {order.couponCode ? `(${order.couponCode})` : ''}: -
                                      {formatTRY(order.discountAmount || 0)}
                                    </p>
                                  )}
                                  <p>
                                    Kargo:{' '}
                                    {order.shippingFee === 0
                                      ? 'Ücretsiz'
                                      : formatTRY(order.shippingFee)}
                                  </p>
                                  <p className="text-[#0F172A] font-semibold">
                                    Genel Toplam: {formatTRY(order.total)}
                                  </p>
                                  <div className="flex flex-wrap md:justify-end gap-2 pt-2">
                                    {whatsAppHref && (
                                      <a
                                        href={whatsAppHref}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="px-2.5 py-1 rounded border border-[#BBF7D0] bg-[#F0FDF4] text-[11px] font-medium text-[#16A34A] hover:bg-[#DCFCE7] inline-flex items-center gap-1"
                                      >
                                        <MessageCircle className="w-3 h-3" /> WhatsApp Bildir
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await navigator.clipboard.writeText(whatsAppMsg);
                                          setCopiedWhatsAppOrderId(order.id);
                                          window.setTimeout(
                                            () =>
                                              setCopiedWhatsAppOrderId((curr) =>
                                                curr === order.id ? null : curr,
                                              ),
                                            2000,
                                          );
                                        } catch {
                                          // Clipboard unavailable
                                        }
                                      }}
                                      className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[11px] font-medium text-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      {copiedWhatsAppOrderId === order.id ? (
                                        <>
                                          <Check className="w-3 h-3 text-[#16A34A]" /> Kopyalandı
                                        </>
                                      ) : (
                                        <>
                                          <Copy className="w-3 h-3" /> Mesajı Kopyala
                                        </>
                                      )}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={updatingOrderId === order.id}
                                      onClick={() =>
                                        void handleManualOrderStockSync(
                                          order,
                                          !order.stockAdjusted,
                                        )
                                      }
                                      className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[11px] font-medium text-[#0F172A] cursor-pointer"
                                    >
                                      {order.stockAdjusted ? 'Stoğu İade Et' : 'Stoktan Düş'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await ensureOrderItemsLoaded(order.id);
                                        setPrintingOrderId(order.id);
                                      }}
                                      className="px-2.5 py-1 rounded border border-[#CBD5E1] bg-white text-[11px] font-medium text-[#0F172A] inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <Printer className="w-3 h-3" /> Fiş / Etiket Yazdır
                                    </button>
                                  </div>
                                </div>
                              </div>

                              {/* Cargo Tracking, Payment, Invoice & Admin Notes */}
                              <div className="space-y-3 pt-3 border-t border-[#E2E8F0]">
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                                  <select
                                    value={draft?.carrier ?? order.carrier ?? ''}
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, { carrier: e.target.value })
                                    }
                                    className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                  >
                                    <option value="">Kargo Firması Seçin</option>
                                    {SHIPPING_CARRIERS.map((c) => (
                                      <option key={c} value={c}>
                                        {c}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="text"
                                    placeholder="Kargo takip numarası"
                                    value={
                                      draft?.cargoTrackingNumber ?? order.cargoTrackingNumber ?? ''
                                    }
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, {
                                        cargoTrackingNumber: e.target.value,
                                      })
                                    }
                                    className="h-8 px-2.5 text-xs font-mono rounded border border-[#CBD5E1] bg-white"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Takip URL (https://...)"
                                    value={draft?.cargoTrackingUrl ?? order.cargoTrackingUrl ?? ''}
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, {
                                        cargoTrackingUrl: e.target.value,
                                      })
                                    }
                                    className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Tahmini teslim (ör. 2-3 iş günü)"
                                    value={draft?.estimatedDelivery ?? order.estimatedDelivery ?? ''}
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, {
                                        estimatedDelivery: e.target.value,
                                      })
                                    }
                                    className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                  />
                                  <input
                                    type="text"
                                    placeholder="Yönetici iç notu"
                                    value={draft?.adminNote ?? order.adminNote ?? ''}
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, { adminNote: e.target.value })
                                    }
                                    className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                  />
                                  <input
                                    type="text"
                                    placeholder="İptal nedeni (varsa)"
                                    value={draft?.cancelReason ?? order.cancelReason ?? ''}
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, { cancelReason: e.target.value })
                                    }
                                    className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                  />
                                </div>

                                {/* Payment & Invoice Row */}
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
                                  <select
                                    aria-label="Ödeme durumu"
                                    value={currentPaymentStatus}
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, {
                                        paymentStatus: e.target.value as PaymentStatus,
                                      })
                                    }
                                    className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                  >
                                    {PAYMENT_STATUSES.map((ps) => (
                                      <option key={ps} value={ps}>
                                        Ödeme: {ps}
                                      </option>
                                    ))}
                                  </select>
                                  <select
                                    aria-label="Fatura tipi"
                                    value={currentInvoiceType}
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, {
                                        invoiceType: e.target.value as InvoiceType,
                                      })
                                    }
                                    className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                  >
                                    {INVOICE_TYPES.map((it) => (
                                      <option key={it} value={it}>
                                        Fatura: {it}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="text"
                                    placeholder="E-Fatura / Fiş No"
                                    value={draft?.invoiceNumber ?? order.invoiceNumber ?? ''}
                                    onChange={(e) =>
                                      updateOrderMetaDraft(order, { invoiceNumber: e.target.value })
                                    }
                                    className="h-8 px-2.5 text-xs font-mono rounded border border-[#CBD5E1] bg-white"
                                  />
                                  <button
                                    type="button"
                                    disabled={updatingOrderId === order.id}
                                    onClick={() => void handleSaveOrderMeta(order)}
                                    className="h-8 px-3 rounded bg-[#0F172A] text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                                  >
                                    Kargo &amp; Fatura Kaydet
                                  </button>
                                </div>

                                {currentInvoiceType === 'Kurumsal' && (
                                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                                    <input
                                      type="text"
                                      placeholder="Firma Ünvanı"
                                      value={draft?.invoiceTitle ?? order.invoiceTitle ?? ''}
                                      onChange={(e) =>
                                        updateOrderMetaDraft(order, {
                                          invoiceTitle: e.target.value,
                                        })
                                      }
                                      className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                    />
                                    <input
                                      type="text"
                                      placeholder="Vergi / TCKN"
                                      value={draft?.invoiceTaxNumber ?? order.invoiceTaxNumber ?? ''}
                                      onChange={(e) =>
                                        updateOrderMetaDraft(order, {
                                          invoiceTaxNumber: e.target.value,
                                        })
                                      }
                                      className="h-8 px-2.5 text-xs font-mono rounded border border-[#CBD5E1] bg-white"
                                    />
                                    <input
                                      type="text"
                                      placeholder="Vergi Dairesi"
                                      value={draft?.invoiceTaxOffice ?? order.invoiceTaxOffice ?? ''}
                                      onChange={(e) =>
                                        updateOrderMetaDraft(order, {
                                          invoiceTaxOffice: e.target.value,
                                        })
                                      }
                                      className="h-8 px-2.5 text-xs rounded border border-[#CBD5E1] bg-white"
                                    />
                                  </div>
                                )}
                              </div>

                              {/* Order Status Timeline */}
                              {order.statusHistory && order.statusHistory.length > 0 && (
                                <div className="pt-3 border-t border-[#E2E8F0] space-y-2">
                                  <p className="text-[11px] font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
                                    <Clock className="w-3.5 h-3.5 text-[#64748B]" />
                                    Durum Zaman Çizelgesi
                                  </p>
                                  <div className="flex flex-wrap gap-2">
                                    {order.statusHistory.map((h, idx) => (
                                      <div
                                        key={`${h.at}-${idx}`}
                                        className="px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-[11px]"
                                      >
                                        <span className="font-semibold text-[#0F172A]">
                                          {h.status}
                                        </span>
                                        <span className="text-[#64748B] font-mono ml-1.5">
                                          {new Date(h.at).toLocaleString('tr-TR', {
                                            day: '2-digit',
                                            month: '2-digit',
                                            hour: '2-digit',
                                            minute: '2-digit',
                                          })}
                                        </span>
                                        {h.note && (
                                          <span className="text-[#475569] ml-1.5">· {h.note}</span>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              )}

                              {loadingItemsId === order.id ? (
                                <div className="flex items-center gap-2 text-xs text-[#64748B]">
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  Sipariş kalemleri yükleniyor...
                                </div>
                              ) : (
                                <div className="divide-y divide-[#E2E8F0] border-t border-[#E2E8F0]">
                                  {orderItems.map((item) => {
                                    const resolvedCategory =
                                      item.category ||
                                      products.find((p) => p.id === item.productId)?.category ||
                                      'Hediyelik Eşya';
                                    return (
                                      <div
                                        key={item.id}
                                        className="py-2.5 flex items-center justify-between gap-4"
                                      >
                                        <div className="flex items-center gap-3 min-w-0">
                                          <ProductVisual
                                            imageUrl={item.imageUrl}
                                            svgVariant={item.svgVariant}
                                            title={item.title}
                                            category={resolvedCategory}
                                            className="w-10 h-10 rounded-lg border border-[#E2E8F0] shrink-0"
                                          />
                                          <div className="min-w-0">
                                            <p className="text-xs font-medium text-[#0F172A] truncate">
                                              {item.title}
                                            </p>
                                            <p className="text-[11px] text-[#64748B]">
                                              {item.variant} · {item.quantity} adet · {resolvedCategory}
                                            </p>
                                          </div>
                                        </div>
                                        <span className="font-mono text-xs tabular-nums text-[#0F172A]">
                                          {formatTRY(item.unitPrice * item.quantity)}
                                        </span>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {hasMoreOrders && (
                  <div className="flex justify-center">
                    <button
                      type="button"
                      disabled={loadingMoreOrders}
                      onClick={() => void loadMoreOrders()}
                      className="btn-secondary px-4 py-2 text-xs inline-flex items-center gap-2"
                    >
                      {loadingMoreOrders && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Daha Fazla Sipariş Yükle ({orders.length} / {totalOrdersCount})
                    </button>
                  </div>
                )}

                <AdminPaginationBar
                  currentPage={safeOrdersPage}
                  totalItems={filteredOrders.length}
                  unfilteredTotal={orders.length}
                  pageSize={ordersPageSize}
                  itemLabel="sipariş gösteriliyor"
                  onPageChange={(page) => {
                    setOrdersPage(page);
                    scrollWorkspaceTop();
                  }}
                  onPageSizeChange={setOrdersPageSize}
                />
              </div>
            )}

            {/* ==================== 5. INVENTORY ==================== */}
            {activeSection === 'inventory' && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]">
                    <button
                      type="button"
                      onClick={() => setInventoryTab('quick')}
                      className={`h-8 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        inventoryTab === 'quick'
                          ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      Hızlı Stok Güncelle
                    </button>
                    <button
                      type="button"
                      onClick={() => setInventoryTab('ledger')}
                      className={`h-8 px-3.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        inventoryTab === 'ledger'
                          ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                          : 'text-[#64748B] hover:text-[#0F172A]'
                      }`}
                    >
                      Stok Hareket Geçmişi
                    </button>
                  </div>
                  <p className="text-xs text-[#64748B] tabular-nums">
                    Toplam envanter değeri:{' '}
                    <span className="font-mono font-medium text-[#0F172A]">
                      {formatTRY(totalInventoryValue)}
                    </span>
                  </p>
                </div>

                {inventoryTab === 'ledger' ? (
                  <AdminStockLedgerTab />
                ) : (
                  <>
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="relative flex-1 max-w-sm">
                        <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={inventorySearch}
                          onChange={(e) => setInventorySearch(e.target.value)}
                          placeholder="Stok aramak için ürün adı veya SKU yazın..."
                          className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:border-[#EA580C]"
                        />
                      </div>
                      <p className="text-xs text-[#64748B]">
                        En düşük stoktan başlayarak sıralanmıştır
                      </p>
                    </div>

                    <div className="border border-[#E2E8F0] rounded-xl overflow-x-auto">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                            <th className="py-3 px-4 font-medium">Ürün</th>
                            <th className="py-3 px-4 font-medium">Durum</th>
                            <th className="py-3 px-4 font-medium text-right">Birim Fiyat</th>
                            <th className="py-3 px-4 font-medium text-right">Stok Güncelle</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E8F0]">
                          {paginatedInventoryProducts.map((product) => {
                            const draft =
                              stockDrafts[product.id] !== undefined
                                ? stockDrafts[product.id]
                                : product.stock;
                            const changed = draft !== product.stock;
                            const stockMeta = getStockLabel(draft);

                            return (
                              <tr
                                key={product.id}
                                className="hover:bg-[#F8FAFC]/80 transition-colors"
                              >
                                <td className="py-3 px-4">
                                  <div className="flex items-center gap-3 min-w-[220px]">
                                    <ProductVisual
                                      imageUrl={product.imageUrl}
                                      svgVariant={product.svgVariant}
                                      title={product.title}
                                      category={product.category}
                                      className="w-9 h-9 rounded-lg border border-[#E2E8F0] shrink-0"
                                    />
                                    <div className="min-w-0">
                                      <p className="font-medium text-[#0F172A] truncate max-w-[280px]">
                                        {product.title}
                                      </p>
                                      <p className="font-mono text-[11px] text-[#64748B]">
                                        {product.sku} · {product.category}
                                      </p>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-4 whitespace-nowrap">
                                  <span className={`font-medium ${stockMeta.colorClass}`}>
                                    {stockMeta.label}
                                  </span>
                                </td>
                                <td className="py-3 px-4 font-mono tabular-nums text-right text-[#0F172A] whitespace-nowrap">
                                  {formatTRY(product.price)}
                                </td>
                                <td className="py-3 px-4 text-right whitespace-nowrap">
                                  <div className="inline-flex items-center justify-end gap-1.5">
                                    <button
                                      type="button"
                                      aria-label={`${product.title} stoğunu azalt`}
                                      onClick={() =>
                                        setStockDrafts((prev) => ({
                                          ...prev,
                                          [product.id]: Math.max(0, draft - 1),
                                        }))
                                      }
                                      className="w-7 h-7 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                                    >
                                      -
                                    </button>
                                    <input
                                      type="number"
                                      min={0}
                                      max={100000}
                                      aria-label={`${product.title} stok adedi`}
                                      value={draft}
                                      onChange={(e) =>
                                        setStockDrafts((prev) => ({
                                          ...prev,
                                          [product.id]: Math.max(0, Number(e.target.value) || 0),
                                        }))
                                      }
                                      className="w-16 px-2 py-1 text-center font-mono tabular-nums text-xs rounded-md border border-[#E2E8F0] bg-[#FFFFFF] focus:outline-none focus:border-[#EA580C]"
                                    />
                                    <button
                                      type="button"
                                      aria-label={`${product.title} stoğunu artır`}
                                      onClick={() =>
                                        setStockDrafts((prev) => ({
                                          ...prev,
                                          [product.id]: draft + 1,
                                        }))
                                      }
                                      className="w-7 h-7 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] text-[#0F172A] hover:bg-[#F1F5F9] cursor-pointer"
                                    >
                                      +
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!changed || updatingStockId === product.id}
                                      onClick={() => handleQuickStockSave(product, draft)}
                                      className={`ml-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                                        changed
                                          ? 'btn-primary'
                                          : 'border border-[#E2E8F0] bg-[#F8FAFC] text-[#94A3B8] cursor-not-allowed'
                                      }`}
                                    >
                                      {updatingStockId === product.id ? '...' : 'Kaydet'}
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <AdminPaginationBar
                      currentPage={safeInventoryPage}
                      totalItems={sortedInventoryProducts.length}
                      unfilteredTotal={products.length}
                      pageSize={inventoryPageSize}
                      itemLabel="ürün gösteriliyor"
                      onPageChange={(page) => {
                        setInventoryPage(page);
                        scrollWorkspaceTop();
                      }}
                      onPageSizeChange={setInventoryPageSize}
                    />
                  </>
                )}
              </div>
            )}

            {/* ==================== 6. AI INSIGHTS ==================== */}
            {activeSection === 'insights' && (
              <div className="space-y-6">
                {insights.length === 0 ? (
                  <div className="border border-[#E2E8F0] rounded-xl p-10 md:p-12 text-center max-w-2xl mx-auto space-y-4">
                    <div className="w-11 h-11 rounded-xl bg-[#FFF7ED] border border-[#FED7AA] text-[#EA580C] flex items-center justify-center mx-auto">
                      <Sparkles className="w-5 h-5" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                        Mağazanız için akıllı durum analizi
                      </h2>
                      <p className="text-xs text-[#475569] leading-relaxed max-w-md mx-auto">
                        Mevcut ürün kataloğunuz, stok dağılımınız ve sipariş verileriniz incelenerek
                        satış artırıcı öncelikli aksiyonlar oluşturulur.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={insightsLoading}
                      onClick={handleRunInsights}
                      className="btn-primary px-5 py-2.5 text-xs inline-flex items-center gap-2"
                    >
                      {insightsLoading ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Sparkles className="w-4 h-4" />
                      )}
                      {insightsLoading ? 'Analiz Hazırlanıyor...' : 'AI Mağaza Analizi Oluştur'}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] p-6 space-y-1.5">
                      <p className="text-xs font-medium text-[#64748B]">Yönetici Özeti</p>
                      <p className="text-base font-medium text-[#0F172A] leading-relaxed">
                        {insightsHeadline}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      {insights.map((item, idx) => (
                        <div
                          key={idx}
                          className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 space-y-2.5"
                        >
                          <p className="text-xs font-medium text-[#EA580C]">
                            Öncelik: {item.priority}
                          </p>
                          <h3 className="text-sm font-semibold text-[#0F172A]">{item.title}</h3>
                          <p className="text-xs text-[#475569] leading-relaxed">{item.detail}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ==================== 7. SETTINGS & CATALOG ==================== */}
            {activeSection === 'settings' && (
              <div className="space-y-8">
                {/* Database Catalog Sync */}
                <div className="border border-[#E2E8F0] rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] flex items-center justify-center text-[#0F172A] shrink-0">
                      <Database className="w-4 h-4" />
                    </div>
                    <div className="space-y-1">
                      <h2 className="text-sm font-semibold text-[#0F172A]">
                        Veritabanı Katalog Senkronizasyonu
                      </h2>
                      <p className="text-xs text-[#475569]">
                        Durum:{' '}
                        <span
                          className={`font-medium ${
                            catalogSynced ? 'text-[#16A34A]' : 'text-[#EA580C]'
                          }`}
                        >
                          {catalogSynced
                            ? 'Tüm başlangıç ürünleri veritabanı ile senkronize'
                            : 'Örnek vitrin ürünleri henüz tam aktarılmadı'}
                        </span>
                      </p>
                      <p className="text-xs text-[#64748B] tabular-nums">
                        Veritabanında kayıtlı: {products.filter((p) => p.fromFirestore).length} · Toplam
                        görüntülenen: {products.length}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={seeding || catalogSynced}
                    onClick={handleSeedCatalog}
                    className="btn-primary px-4 py-2.5 text-xs inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                  >
                    {seeding && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {catalogSynced ? 'Katalog Güncel' : 'Rize Kataloğunu Aktar'}
                  </button>
                </div>

                {/* Category Breakdown Table */}
                <div className="space-y-3">
                  <h2 className="text-sm font-semibold text-[#0F172A]">Kategori Dağılımı</h2>
                  <div className="border border-[#E2E8F0] rounded-xl overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]">
                          <th className="py-3 px-4 font-medium">Kategori</th>
                          <th className="py-3 px-4 font-medium text-right">Ürün Sayısı</th>
                          <th className="py-3 px-4 font-medium text-right">Toplam Stok</th>
                          <th className="py-3 px-4 font-medium text-right">Envanter Değeri</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E2E8F0]">
                        {categoryBreakdown.map((row) => (
                          <tr key={row.category} className="hover:bg-[#F8FAFC]/80">
                            <td className="py-3 px-4 font-medium text-[#0F172A]">
                              {row.category}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-right text-[#475569]">
                              {row.count}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-right text-[#475569]">
                              {row.totalStock}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums text-right font-medium text-[#0F172A]">
                              {formatTRY(row.totalValue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Live Database Connection Status */}
                <div className="border border-[#E2E8F0] rounded-xl p-6 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-[#0F172A]">Veritabanı Durumu</h2>
                    {dbHealthLoading && !dbHealth ? (
                      <p className="text-xs text-[#64748B] inline-flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Bağlantı kontrol ediliyor...
                      </p>
                    ) : dbHealth ? (
                      <div className="space-y-1.5 text-xs text-[#475569]">
                        <p className="inline-flex items-center gap-1.5 font-medium">
                          {dbHealth.mode === 'postgres' && dbHealth.connected ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                              <span className="text-[#16A34A]">PostgreSQL Bağlı</span>
                            </>
                          ) : (
                            <>
                              <AlertTriangle className="w-3.5 h-3.5 text-[#EA580C]" />
                              <span className="text-[#EA580C]">Yerel Önizleme Belleği</span>
                            </>
                          )}
                        </p>
                        <p>
                          Bağlantı adresi:{' '}
                          <strong className="text-[#0F172A]">
                            {dbHealth.configured ? 'Tanımlı' : 'Tanımlı değil'}
                          </strong>{' '}
                          · Durum:{' '}
                          <strong className="text-[#0F172A]">
                            {dbHealth.connected ? 'Aktif' : 'Geçici mod'}
                          </strong>{' '}
                          · Katı mod:{' '}
                          <strong className="text-[#0F172A]">
                            {dbHealth.strict ? 'Açık' : 'Kapalı'}
                          </strong>
                        </p>
                        {dbHealth.reason && (
                          <p className="text-[#64748B]">Açıklama: {dbHealth.reason}</p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs text-[#8C2F2F]">
                        Veritabanı durumu şu anda okunamadı.
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={dbHealthLoading}
                    onClick={() => void loadDbHealth()}
                    className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${dbHealthLoading ? 'animate-spin' : ''}`} />
                    Yenile
                  </button>
                </div>

                {/* Admin Account Details */}
                <div className="border border-[#E2E8F0] rounded-xl p-6 space-y-2">
                  <h2 className="text-sm font-semibold text-[#0F172A]">Yönetici Hesabı</h2>
                  <p className="text-xs text-[#475569]">
                    Oturum açılan hesap:{' '}
                    <span className="font-mono text-[#0F172A]">{user.email}</span>
                  </p>
                  <p className="text-xs text-[#64748B]">
                    Yetki düzeyi: <strong className="text-[#0F172A]">{ADMIN_ROLE_LABELS[adminRole]}</strong>
                  </p>
                </div>
              </div>
            )}

            {/* ============================================================== */}
            {/* SECTION: SEO & BOT ANALYSIS                                    */}
            {/* ============================================================== */}
            {activeSection === 'seo' && (
              <AdminSeoPanel
                user={user}
                products={products}
                categories={categories}
                onEditProduct={startEdit}
              />
            )}

            {activeSection === 'returns' && (
              <AdminReturnsPanel
                user={user}
                orders={orders}
                products={products}
                ensureOrderItemsLoaded={ensureOrderItemsLoaded}
                onOrdersUpdated={setOrders}
                onCatalogChanged={onCatalogChanged}
              />
            )}

            {activeSection === 'cms-pages' && <AdminCmsPagesPanel user={user} />}

            {activeSection === 'women-applications' && (
              <AdminWomenApplicationsPanel onPendingCountChange={setWomenPendingCount} />
            )}

            {activeSection === 'coupons' && (
              <AdminCouponsPanel user={user} categories={categories} orders={orders} />
            )}

            {activeSection === 'reviews' && (
              <AdminReviewsPanel
                user={user}
                products={products}
                adminRole={adminRole}
                onPendingCountChange={setPendingReviewsCount}
                onCatalogChanged={onCatalogChanged}
                onSeedCompleted={() => void loadSidebarBadgeCounts()}
              />
            )}

            {activeSection === 'support' && (
              <AdminSupportPanel user={user} onOpenCountChange={setOpenSupportCount} />
            )}

            {activeSection === 'customers' && (
              <AdminCustomersAndRolesPanel
                user={user}
                orders={orders}
                products={products}
                adminRole={adminRole}
                onCatalogChanged={onCatalogChanged}
                onSeedCompleted={() => void loadSidebarBadgeCounts()}
              />
            )}

            {activeSection === 'storefront-settings' && (
              <AdminStorefrontSettingsPanel
                user={user}
                settings={storeSettings || DEFAULT_STORE_SETTINGS}
                categories={categories}
                onSaved={(next) => onStoreSettingsChanged?.(next)}
              />
            )}

            {activeSection === 'product-analytics' &&
              canAccessAdminSection(adminRole, 'product-analytics') && (
                <AdminProductAnalyticsPanel
                  user={user}
                  adminRole={adminRole}
                  products={products}
                  categories={categories}
                  onEditProduct={startEdit}
                  onPreviewProduct={onPreviewProduct}
                  onStatsChanged={onProductStatsChanged}
                />
              )}

            {activeSection === 'audit-logs' && <AdminAuditLogPanel />}

            {activeSection === 'error-logs' && canAccessAdminSection(adminRole, 'error-logs') && (
              <AdminErrorLogsPanel />
            )}
          </div>
        </div>
      </div>

      {printingOrderId && (() => {
        const target = orders.find((o) => o.id === printingOrderId);
        if (!target) return null;
        return (
          <AdminOrderPrintModal
            order={target}
            items={itemsByOrder[target.id] || []}
            onClose={() => setPrintingOrderId(null)}
          />
        );
      })()}

      {bulkPickingOpen && (
        <AdminBulkPickingModal
          orders={orders.filter((o) => selectedOrderIds.includes(o.id))}
          itemsByOrder={itemsByOrder}
          onClose={() => setBulkPickingOpen(false)}
        />
      )}

      {manualOrderModalOpen && (
        <AdminManualOrderModal
          user={user}
          products={products}
          storeSettings={storeSettings}
          onClose={() => setManualOrderModalOpen(false)}
          onCreated={async (orderNumber) => {
            setManualOrderModalOpen(false);
            await Promise.all([loadOrders(), onCatalogChanged()]);
            setFeedback(`Manuel sipariş (${orderNumber}) oluşturuldu.`);
          }}
        />
      )}

      {csvImportModalOpen && (
        <AdminCsvImportModal
          user={user}
          products={products}
          onClose={() => setCsvImportModalOpen(false)}
          onApplied={async (updatedCount) => {
            setCsvImportModalOpen(false);
            await onCatalogChanged();
            setFeedback(`CSV dosyasından ${updatedCount} ürün güncellendi.`);
          }}
        />
      )}

      <AdminCommandPalette
        open={commandPaletteOpen}
        adminRole={adminRole}
        products={products}
        orders={orders}
        categories={categories}
        sectionLabels={(Object.keys(sectionMeta) as AdminSection[]).map((id) => ({
          id,
          label: sectionMeta[id].label,
          subtitle: sectionMeta[id].subtitle,
        }))}
        onClose={() => setCommandPaletteOpen(false)}
        onNavigateSection={(sec) => navigateTo(sec)}
        onSelectProduct={(prod) => {
          if (canAccessAdminSection(adminRole, 'editor')) {
            startEdit(prod);
          } else {
            navigateTo('products');
          }
        }}
        onSelectOrder={(orderId) => {
          navigateTo('orders');
          void toggleOrderExpand(orderId);
        }}
      />
    </section>
  );
}
