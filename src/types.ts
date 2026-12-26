export type ProductCategory = string;

export type CategoryIconKey =
  | 'droplet'
  | 'milk'
  | 'leaf'
  | 'apple'
  | 'flag'
  | 'croissant'
  | 'wheat'
  | 'gift'
  | 'tag'
  | 'coffee'
  | 'package'
  | 'sparkles';

export type AdminRole = 'super_admin' | 'orders' | 'catalog' | 'editor';

export interface AdminAccountRecord {
  id: string;
  uid: string;
  email: string;
  displayName?: string;
  role: AdminRole;
  createdAt?: Date | null;
}

export interface CategoryRecord {
  id: string;
  name: string;
  subtitle: string;
  icon: CategoryIconKey;
  sortOrder: number;
  fromFirestore?: boolean;
}

export type OrderStatus = 'Hazırlanıyor' | 'Kargoda' | 'Teslim Edildi' | 'İptal Edildi';

export type PaymentMethod = 'Kapıda Ödeme' | 'Kredi Kartı';

export type PaymentStatus = 'Ödeme Bekliyor' | 'Ödendi' | 'İade Edildi' | 'Kısmi İade';

export type ReturnStatus =
  | 'Yok'
  | 'İade Talep Edildi'
  | 'İnceleniyor'
  | 'İade Onaylandı'
  | 'İade Tamamlandı'
  | 'Reddedildi';

export type OrderSource = 'web' | 'phone' | 'whatsapp' | 'manual';

export type InvoiceType = 'Bireysel' | 'Kurumsal';

export interface OrderStatusHistoryEntry {
  status: string;
  note?: string;
  at: string;
  actor?: string;
}

export type AdminSection =
  | 'overview'
  | 'products'
  | 'product-analytics'
  | 'categories'
  | 'editor'
  | 'orders'
  | 'returns'
  | 'women-applications'
  | 'coupons'
  | 'reviews'
  | 'support'
  | 'customers'
  | 'inventory'
  | 'cms-pages'
  | 'storefront-settings'
  | 'seo'
  | 'insights'
  | 'audit-logs'
  | 'error-logs'
  | 'settings';

export type ActiveView =
  | 'store'
  | 'catalog'
  | 'product'
  | 'advisor'
  | 'orders'
  | 'admin'
  | 'account'
  | 'about'
  | 'cart'
  | 'women-project';

export interface ProductVariantOption {
  label: string;
  price: number;
  stock: number;
}

export interface Product {
  id: string;
  title: string;
  category: ProductCategory;
  sku: string;
  price: number;
  compareAtPrice?: number;
  costPrice?: number;
  taxRate?: number;
  barcode?: string;
  weightGrams?: number;
  seoTitle?: string;
  seoDescription?: string;
  stock: number;
  description: string;
  material: string;
  dimensions: string;
  imageUrl: string;
  imageUrls?: string[];
  svgVariant: string;
  badge: string;
  variants: string[];
  variantOptions?: ProductVariantOption[];
  variantOptionsHydrated?: boolean;
  isWomenCraft?: boolean;
  active: boolean;
  featured: boolean;
  fromFirestore?: boolean;
  createdAt?: number;
  updatedAt?: number;
}

export interface CartItem {
  productId: string;
  title: string;
  category: ProductCategory;
  variant: string;
  quantity: number;
  unitPrice: number;
  imageUrl: string;
  svgVariant: string;
  maxStock: number;
  fromFirestore?: boolean;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  userId: string;
  isGuest?: boolean;
  trackingCode?: string;
  customerName: string;
  customerPhone: string;
  shippingAddress: string;
  shippingCity: string;
  postalCode: string;
  paymentMethod: PaymentMethod;
  paymentStatus?: PaymentStatus;
  status: OrderStatus;
  returnStatus?: ReturnStatus;
  returnReason?: string;
  refundAmount?: number;
  invoiceType?: InvoiceType;
  invoiceTitle?: string;
  invoiceTaxNumber?: string;
  invoiceTaxOffice?: string;
  invoiceNumber?: string;
  source?: OrderSource;
  statusHistory?: OrderStatusHistoryEntry[];
  subtotal: number;
  shippingFee: number;
  discountAmount?: number;
  couponCode?: string;
  total: number;
  itemCount: number;
  customerNote?: string;
  adminNote?: string;
  carrier?: string;
  cargoTrackingNumber?: string;
  cargoTrackingUrl?: string;
  estimatedDelivery?: string;
  cancelReason?: string;
  stockAdjusted?: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface OrderTrackingRecord {
  trackingCode: string;
  orderNumber: string;
  orderId: string;
  isGuest: boolean;
  recipientLabel: string;
  shippingCity: string;
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  subtotal: number;
  shippingFee: number;
  discountAmount?: number;
  total: number;
  itemCount: number;
  itemsSummary: string[];
  carrier?: string;
  cargoTrackingNumber?: string;
  cargoTrackingUrl?: string;
  estimatedDelivery?: string;
  cancelReason?: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface RecentTrackingEntry {
  trackingCode: string;
  orderNumber: string;
  total: number;
  createdAtIso: string;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  productId: string;
  title: string;
  variant: string;
  category?: ProductCategory;
  quantity: number;
  unitPrice: number;
  imageUrl: string;
  svgVariant: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  recommendedProductIds?: string[];
  followUpSuggestions?: string[];
}

export interface SavedRecommendation {
  id: string;
  userId: string;
  title: string;
  summary: string;
  recommendedIds: string[];
  createdAt?: Date | null;
}

export interface StoreInsight {
  title: string;
  detail: string;
  priority: 'Yüksek' | 'Orta' | 'Düşük';
}

export interface UserProfile {
  uid: string;
  email?: string;
  fullName: string;
  phone: string;
  city: string;
  address: string;
  postalCode: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type WomenProducerCategory =
  | 'Reçel & Marmelat'
  | 'El Dokuma / Feretiko'
  | 'Yöresel Tatlı & Fırın'
  | 'Turşu & Kiler'
  | 'Çay & Yayla Bitkileri'
  | 'Süt Ürünleri & Bal'
  | 'El Sanatları & Hediyelik'
  | 'Diğer';

export type WomenProducerScale =
  | 'Küçük Ölçekli Ev Üretimi'
  | 'Düzenli Atölye Üretimi'
  | 'Kooperatif / Toplu Üretim';

export type WomenProducerApplicationStatus =
  | 'Yeni Başvuru'
  | 'İnceleniyor'
  | 'Onaylandı'
  | 'Arşivlendi';

export interface WomenProducerApplicationRecord {
  id: string;
  applicantName: string;
  workshopName: string;
  phone: string;
  email: string;
  district: string;
  productCategory: WomenProducerCategory;
  productionScale: WomenProducerScale;
  productSummary: string;
  status: WomenProducerApplicationStatus;
  adminNote?: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type CouponDiscountType = 'fixed' | 'percent';

export interface CouponRecord {
  id: string;
  code: string;
  title: string;
  description: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minCartAmount: number;
  category: 'Tümü' | ProductCategory;
  expiresLabel: string;
  expiresAt?: string;
  perUserLimit?: number;
  autoApply?: boolean;
  usageLimit: number;
  usedCount: number;
  active: boolean;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface ReviewRecord {
  id: string;
  productId: string;
  productTitle: string;
  userId: string;
  authorName: string;
  city?: string;
  rating: number;
  comment: string;
  variant?: string;
  dateLabel?: string;
  helpfulCount?: number;
  approved: boolean;
  adminReply: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export type SupportTicketStatus = 'Yanıt Bekliyor' | 'İnceleniyor' | 'Yanıtlandı' | 'Kapatıldı';

export interface SupportTicketRecord {
  id: string;
  userId: string;
  customerName?: string;
  customerEmail?: string;
  topic: string;
  subject: string;
  message: string;
  status: SupportTicketStatus;
  adminReply: string;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface HeroSlideSetting {
  id: number;
  kicker: string;
  title: string;
  subtitle: string;
  imageUrl: string;
  ctaLabel: string;
  iconKey: 'badge' | 'snowflake' | 'truck' | 'apple' | 'flag' | 'sparkles';
  actionType: 'scroll' | 'product' | 'category' | 'advisor';
  targetCategory?: string;
}

export interface StoreSettings {
  freeShippingThreshold: number;
  standardShippingFee: number;
  announcementEnabled: boolean;
  announcementText: string;
  contactPhone: string;
  contactEmail: string;
  contactAddress: string;
  instagramUrl: string;
  heroSlides: HeroSlideSetting[];
  updatedAt?: Date | null;
}

export interface AdminAuditLogRecord {
  id: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  createdAt?: Date | null;
}

export interface CustomerNoteRecord {
  id: string;
  customerKey: string;
  tags: string[];
  note: string;
  updatedBy: string;
  updatedAt?: Date | null;
}

export type StockMovementReason =
  | 'Manuel Güncelleme'
  | 'Sipariş Düşümü'
  | 'İptal / İade Girişi'
  | 'CSV Toplu Güncelleme'
  | 'İlk Sayım';

export interface StockMovementRecord {
  id: string;
  productId: string;
  sku: string;
  productTitle: string;
  delta: number;
  previousStock: number;
  nextStock: number;
  reason: StockMovementReason;
  referenceCode?: string;
  actorUid: string;
  actorEmail: string;
  createdAt?: Date | null;
}

export type CmsPageKey = 'about' | 'distance-sales' | 'returns-policy' | 'kvkk' | 'faq';

export interface CmsPageRecord {
  id: CmsPageKey;
  slug: CmsPageKey;
  title: string;
  subtitle: string;
  content: string;
  published: boolean;
  updatedBy?: string;
  updatedAt?: Date | null;
}

export interface ProductStatRecord {
  productId: string;
  viewCount: number;
  cartAddCount: number;
  lastViewedAt?: Date | null;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}
