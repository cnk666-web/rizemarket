export type ProductCategory = 'Bal & Kahvaltılık' | 'Peynir & Tereyağı' | 'Rize Çayı' | 'Hediyelik Eşya';

export type OrderStatus = 'Hazırlanıyor' | 'Kargoda' | 'Teslim Edildi' | 'İptal Edildi';

export type PaymentMethod = 'Kapıda Ödeme' | 'Kredi Kartı';

export type ActiveView =
  | 'store'
  | 'catalog'
  | 'product'
  | 'advisor'
  | 'orders'
  | 'admin'
  | 'account'
  | 'about'
  | 'cart';

export interface Product {
  id: string;
  title: string;
  category: ProductCategory;
  sku: string;
  price: number;
  stock: number;
  description: string;
  material: string;
  dimensions: string;
  imageUrl: string;
  imageUrls?: string[];
  svgVariant: string;
  badge: string;
  variants: string[];
  active: boolean;
  featured: boolean;
  fromFirestore?: boolean;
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
  customerName: string;
  customerPhone: string;
  shippingAddress: string;
  shippingCity: string;
  postalCode: string;
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  subtotal: number;
  shippingFee: number;
  total: number;
  itemCount: number;
  createdAt?: Date | null;
  updatedAt?: Date | null;
}

export interface OrderItemRecord {
  id: string;
  orderId: string;
  productId: string;
  title: string;
  variant: string;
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
  fullName: string;
  phone: string;
  city: string;
  address: string;
  postalCode: string;
}
