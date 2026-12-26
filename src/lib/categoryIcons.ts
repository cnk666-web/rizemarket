import {
  Apple,
  Coffee,
  Croissant,
  Droplet,
  Flag,
  Gift,
  Leaf,
  Milk,
  Package,
  Sparkles,
  Tag,
  Wheat,
  type LucideIcon,
} from 'lucide-react';
import type { CategoryIconKey } from '../types';

export interface CategoryIconMeta {
  key: CategoryIconKey;
  label: string;
  icon: LucideIcon;
}

export const CATEGORY_ICON_LIST: CategoryIconMeta[] = [
  { key: 'droplet', label: 'Bal / Sıvı', icon: Droplet },
  { key: 'milk', label: 'Süt / Peynir', icon: Milk },
  { key: 'leaf', label: 'Çay / Yaprak', icon: Leaf },
  { key: 'apple', label: 'Meyve', icon: Apple },
  { key: 'flag', label: 'Taraftar / Bayrak', icon: Flag },
  { key: 'croissant', label: 'Tatlı / Fırın', icon: Croissant },
  { key: 'wheat', label: 'Kiler / Tahıl', icon: Wheat },
  { key: 'gift', label: 'Hediyelik', icon: Gift },
  { key: 'coffee', label: 'İçecek', icon: Coffee },
  { key: 'package', label: 'Paket / Set', icon: Package },
  { key: 'sparkles', label: 'Özel Seri', icon: Sparkles },
  { key: 'tag', label: 'Genel', icon: Tag },
];

export const CATEGORY_ICON_MAP: Record<CategoryIconKey, LucideIcon> = {
  droplet: Droplet,
  milk: Milk,
  leaf: Leaf,
  apple: Apple,
  flag: Flag,
  croissant: Croissant,
  wheat: Wheat,
  gift: Gift,
  coffee: Coffee,
  package: Package,
  sparkles: Sparkles,
  tag: Tag,
};

export function getCategoryIcon(key?: string): LucideIcon {
  if (key && key in CATEGORY_ICON_MAP) {
    return CATEGORY_ICON_MAP[key as CategoryIconKey];
  }
  return Tag;
}
