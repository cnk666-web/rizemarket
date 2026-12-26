import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  assignAdminRole,
  fetchAuthStatus,
  fetchRegisteredUsers,
  removeAdminRole,
  type RegisteredUserAccount,
  type User,
} from '../../lib/authClient';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from '../../lib/firestoreCompat';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Database,
  Download,
  Eye,
  Loader2,
  MapPin,
  MessageSquareText,
  Phone,
  Plus,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  ShoppingBag,
  Star,
  Tag,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { db, formatTRY as formatPrice, handleFirestoreError, OperationType } from '../../lib/firebase';
import { logAdminAction } from '../../lib/adminAudit';
import {
  checkReviewCustomerSeedStatus,
  syncAllReviewsAndCustomersToFirestore,
  type ReviewSeedStatus,
} from '../../lib/reviewSeedSync';
import {
  ADMIN_ROLE_DESCRIPTIONS,
  ADMIN_ROLE_LABELS,
  CUSTOMER_TAGS,
  VALID_ADMIN_ROLES,
  VALID_ID_REGEX,
  sanitizeSlugId,
} from '../../lib/validation';
import type {
  AdminAccountRecord,
  AdminRole,
  CustomerNoteRecord,
  OrderRecord,
  Product,
  ReviewRecord,
  UserProfile,
} from '../../types';
import { AdminPaginationBar } from './AdminPaginationBar';

interface AdminCustomersAndRolesPanelProps {
  user: User;
  orders: OrderRecord[];
  products?: Product[];
  adminRole?: AdminRole;
  onCatalogChanged?: () => Promise<void>;
  onSeedCompleted?: () => void;
}

interface UnifiedCustomer {
  key: string;
  isGuest: boolean;
  uid?: string;
  email?: string;
  fullName: string;
  phone: string;
  city: string;
  address: string;
  postalCode: string;
  registeredAt?: Date | null;
  orderCount: number;
  totalSpent: number;
  lastOrderDate: Date | null;
  orders: OrderRecord[];
  reviews: ReviewRecord[];
  reviewCount: number;
  avgRating: number;
}

function buildGuestCustomerKey(order: OrderRecord): string {
  const digits = order.customerPhone.replace(/\D/g, '').slice(-10);
  if (digits.length >= 7) {
    return `guest_${digits}`;
  }
  const slug = sanitizeSlugId(order.customerName, 'misafir').slice(0, 40);
  return `guest_${slug}`;
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value ?? '');
  if (/[",;\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

export function AdminCustomersAndRolesPanel({
  user,
  orders,
  products = [],
  adminRole = 'super_admin',
  onCatalogChanged,
  onSeedCompleted,
}: AdminCustomersAndRolesPanelProps) {
  const canManageRoles = adminRole === 'super_admin';
  const [tab, setTab] = useState<'customers' | 'roles'>('customers');
  const [customerFilter, setCustomerFilter] = useState<'all' | 'registered' | 'guest' | 'reviewed'>('all');
  const [tagFilter, setTagFilter] = useState<string>('Tümü');
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [registeredAccounts, setRegisteredAccounts] = useState<RegisteredUserAccount[]>([]);
  const [primaryAdminEmail, setPrimaryAdminEmail] = useState<string>('');
  const [customerReviews, setCustomerReviews] = useState<ReviewRecord[]>([]);
  const [admins, setAdmins] = useState<AdminAccountRecord[]>([]);
  const [notesByKey, setNotesByKey] = useState<Record<string, CustomerNoteRecord>>({});
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [feedback, setFeedback] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedUid, setCopiedUid] = useState<string | null>(null);
  const [addFormOpen, setAddFormOpen] = useState(false);
  const [seedStatus, setSeedStatus] = useState<ReviewSeedStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncProgress, setSyncProgress] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;
  const productsRef = useRef(products);
  productsRef.current = products;

  // 360° CRM detail modal state
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string | null>(null);
  const [draftTags, setDraftTags] = useState<string[]>([]);
  const [draftNote, setDraftNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const [newAdmin, setNewAdmin] = useState({
    uid: '',
    email: '',
    displayName: '',
    role: 'orders' as AdminRole,
  });
  const [savingAdmin, setSavingAdmin] = useState(false);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  useEffect(() => {
    if (!canManageRoles && tab === 'roles') {
      setTab('customers');
    }
  }, [canManageRoles, tab]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [usersSnap, fetchedAccounts, authStatusRes, notesSnap, reviewsSnap, adminsSnap] =
        await Promise.all([
          getDocs(query(collection(db, 'users'), limit(500))),
          fetchRegisteredUsers().catch(() => [] as RegisteredUserAccount[]),
          fetchAuthStatus().catch(() => null),
          getDocs(query(collection(db, 'customerNotes'), limit(500))).catch(() => null),
          getDocs(query(collection(db, 'reviews'), limit(600))).catch(() => null),
          canManageRoles
            ? getDocs(query(collection(db, 'admins'), orderBy('createdAt', 'desc'))).catch(() => null)
            : Promise.resolve(null),
        ]);
      setRegisteredAccounts(fetchedAccounts);
      if (authStatusRes?.primaryAdminEmailHint) {
        setPrimaryAdminEmail(authStatusRes.primaryAdminEmailHint);
      }

      const usersByUid = new Map<string, UserProfile>();
      for (const d of usersSnap.docs) {
        const data = d.data();
        const uid = String(data.uid ?? d.id);
        usersByUid.set(uid, {
          uid,
          fullName: String(data.fullName ?? 'Üye'),
          phone: String(data.phone ?? ''),
          city: String(data.city ?? ''),
          address: String(data.address ?? ''),
          postalCode: String(data.postalCode ?? ''),
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
        });
      }

      for (const acc of fetchedAccounts) {
        if (!acc.uid) continue;
        const accCreated = acc.createdAt ? new Date(acc.createdAt) : null;
        const validCreated =
          accCreated && Number.isFinite(accCreated.getTime()) ? accCreated : null;
        const existing = usersByUid.get(acc.uid);
        if (existing) {
          existing.email = acc.email || existing.email;
          if ((!existing.fullName || existing.fullName === 'Üye') && acc.displayName) {
            existing.fullName = acc.displayName;
          }
          if (!existing.createdAt && validCreated) {
            existing.createdAt = validCreated;
          }
        } else if (acc.role === 'customer') {
          usersByUid.set(acc.uid, {
            uid: acc.uid,
            email: acc.email,
            fullName: acc.displayName || acc.email.split('@')[0] || 'Üye',
            phone: '',
            city: '',
            address: '',
            postalCode: '',
            createdAt: validCreated,
            updatedAt: validCreated,
          });
        }
      }

      const loadedUsers: UserProfile[] = Array.from(usersByUid.values());

      const loadedNotes: Record<string, CustomerNoteRecord> = {};
      if (notesSnap) {
        for (const d of notesSnap.docs) {
          const data = d.data();
          const key = String(data.customerKey ?? d.id);
          loadedNotes[key] = {
            id: d.id,
            customerKey: key,
            tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
            note: String(data.note ?? ''),
            updatedBy: String(data.updatedBy ?? ''),
            updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
          };
        }
      }

      const loadedReviews: ReviewRecord[] = reviewsSnap
        ? reviewsSnap.docs.map((d) => {
            const data = d.data();
            return {
              id: d.id,
              productId: String(data.productId ?? ''),
              productTitle: String(data.productTitle ?? ''),
              userId: String(data.userId ?? ''),
              authorName: String(data.authorName ?? 'Müşteri'),
              city: data.city ? String(data.city) : undefined,
              rating: Number(data.rating ?? 5),
              comment: String(data.comment ?? ''),
              variant: data.variant ? String(data.variant) : undefined,
              dateLabel: data.dateLabel ? String(data.dateLabel) : undefined,
              helpfulCount:
                typeof data.helpfulCount === 'number' && Number.isFinite(data.helpfulCount)
                  ? Math.max(0, Math.round(data.helpfulCount))
                  : 0,
              approved: data.approved === true,
              adminReply: String(data.adminReply ?? ''),
              createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
              updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate() : null,
            };
          })
        : [];

      const adminsByUid = new Map<string, AdminAccountRecord>();
      if (adminsSnap) {
        for (const d of adminsSnap.docs) {
          const data = d.data();
          const role: AdminRole = VALID_ADMIN_ROLES.includes(data.role)
            ? data.role
            : 'super_admin';
          const uid = String(data.uid ?? d.id);
          adminsByUid.set(uid, {
            id: uid,
            uid,
            email: String(data.email ?? ''),
            displayName: data.displayName ? String(data.displayName) : undefined,
            role,
            createdAt: data.createdAt?.toDate ? data.createdAt.toDate() : null,
          });
        }
      }
      for (const acc of fetchedAccounts) {
        if (VALID_ADMIN_ROLES.includes(acc.role as AdminRole)) {
          const created = acc.createdAt ? new Date(acc.createdAt) : null;
          adminsByUid.set(acc.uid, {
            id: acc.uid,
            uid: acc.uid,
            email: acc.email,
            displayName: acc.displayName || adminsByUid.get(acc.uid)?.displayName,
            role: acc.role as AdminRole,
            createdAt: created && Number.isFinite(created.getTime()) ? created : null,
          });
        }
      }
      const loadedAdmins: AdminAccountRecord[] = Array.from(adminsByUid.values());

      setProfiles(loadedUsers);
      setNotesByKey(loadedNotes);
      setCustomerReviews(loadedReviews);
      setAdmins(loadedAdmins);

      if (canManageRoles) {
        try {
          const status = await checkReviewCustomerSeedStatus(productsRef.current);
          setSeedStatus(status);
        } catch {
          setSeedStatus(null);
        }
      }
    } catch (err) {
      setErrorMsg('Müşteri ve yönetici listesi yüklenirken bir hata oluştu.');
      try {
        handleFirestoreError(err, OperationType.LIST, 'users');
      } catch {
        // Inline error shown
      }
    } finally {
      setLoading(false);
    }
  }, [canManageRoles]);

  const handleSyncCustomersAndReviews = async () => {
    if (!canManageRoles || syncing) return;
    setSyncing(true);
    setErrorMsg('');
    setFeedback('');
    setSyncProgress('Başlatılıyor…');
    try {
      const result = await syncAllReviewsAndCustomersToFirestore(user, products, {
        canSeedProducts: true,
        onCatalogSeeded: onCatalogChanged,
        onProgress: setSyncProgress,
      });
      await loadData();
      onSeedCompleted?.();
      setFeedback(
        result.usersCreated === 0 && result.reviewsCreated === 0
          ? 'Tüm müşteriler ve yorumlar zaten veritabanında güncel.'
          : `${result.usersCreated} müşteri hesabı ve ${result.reviewsCreated} yorum sisteme işlendi.`,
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
      setErrorMsg(`Aktarım sırasında bir hata oluştu${detail}`);
    } finally {
      setSyncing(false);
      setSyncProgress('');
    }
  };

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!feedback) return;
    const t = window.setTimeout(() => setFeedback(''), 3500);
    return () => window.clearTimeout(t);
  }, [feedback]);

  const unifiedCustomers = useMemo<UnifiedCustomer[]>(() => {
    const map = new Map<string, UnifiedCustomer>();

    for (const p of profiles) {
      map.set(p.uid, {
        key: p.uid,
        isGuest: false,
        uid: p.uid,
        email: p.email,
        fullName: p.fullName || 'Üye',
        phone: p.phone,
        city: p.city,
        address: p.address,
        postalCode: p.postalCode,
        registeredAt: p.createdAt ?? null,
        orderCount: 0,
        totalSpent: 0,
        lastOrderDate: null,
        orders: [],
        reviews: [],
        reviewCount: 0,
        avgRating: 0,
      });
    }

    for (const o of orders) {
      const isGuestOrder = Boolean(o.isGuest || !o.userId || o.userId === 'guest');
      const key = isGuestOrder ? buildGuestCustomerKey(o) : o.userId;

      let entry = map.get(key);
      if (!entry) {
        entry = {
          key,
          isGuest: isGuestOrder,
          uid: isGuestOrder ? undefined : o.userId,
          fullName: o.customerName || (isGuestOrder ? 'Misafir Müşteri' : 'Üye'),
          phone: o.customerPhone || '',
          city: o.shippingCity || '',
          address: o.shippingAddress || '',
          postalCode: o.postalCode || '',
          orderCount: 0,
          totalSpent: 0,
          lastOrderDate: null,
          orders: [],
          reviews: [],
          reviewCount: 0,
          avgRating: 0,
        };
        map.set(key, entry);
      } else {
        if (!entry.phone && o.customerPhone) entry.phone = o.customerPhone;
        if (!entry.city && o.shippingCity) entry.city = o.shippingCity;
        if (!entry.address && o.shippingAddress) entry.address = o.shippingAddress;
      }

      entry.orders.push(o);
      if (o.status !== 'İptal Edildi') {
        entry.orderCount += 1;
        entry.totalSpent += o.total;
      }
      if (o.createdAt && (!entry.lastOrderDate || o.createdAt > entry.lastOrderDate)) {
        entry.lastOrderDate = o.createdAt;
      }
    }

    for (const rev of customerReviews) {
      if (!rev.userId) continue;
      let entry = map.get(rev.userId);
      if (!entry) {
        entry = {
          key: rev.userId,
          isGuest: false,
          uid: rev.userId,
          fullName: rev.authorName || 'Üye',
          phone: '',
          city: rev.city || '',
          address: '',
          postalCode: '',
          orderCount: 0,
          totalSpent: 0,
          lastOrderDate: null,
          orders: [],
          reviews: [],
          reviewCount: 0,
          avgRating: 0,
        };
        map.set(rev.userId, entry);
      } else if (!entry.city && rev.city) {
        entry.city = rev.city;
      }
      entry.reviews.push(rev);
    }

    for (const c of map.values()) {
      c.orders.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      c.reviews.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      c.reviewCount = c.reviews.length;
      c.avgRating =
        c.reviewCount > 0
          ? c.reviews.reduce((sum, r) => sum + r.rating, 0) / c.reviewCount
          : 0;
    }

    return Array.from(map.values()).sort((a, b) => {
      if (b.totalSpent !== a.totalSpent) return b.totalSpent - a.totalSpent;
      if (b.reviewCount !== a.reviewCount) return b.reviewCount - a.reviewCount;
      const bTime = b.lastOrderDate?.getTime() ?? b.registeredAt?.getTime() ?? 0;
      const aTime = a.lastOrderDate?.getTime() ?? a.registeredAt?.getTime() ?? 0;
      return bTime - aTime;
    });
  }, [profiles, orders, customerReviews]);

  const registeredCount = useMemo(
    () => unifiedCustomers.filter((c) => !c.isGuest).length,
    [unifiedCustomers],
  );
  const guestCount = unifiedCustomers.length - registeredCount;
  const reviewedCount = useMemo(
    () => unifiedCustomers.filter((c) => c.reviewCount > 0).length,
    [unifiedCustomers],
  );

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    return unifiedCustomers.filter((c) => {
      if (customerFilter === 'registered' && c.isGuest) return false;
      if (customerFilter === 'guest' && !c.isGuest) return false;
      if (customerFilter === 'reviewed' && c.reviewCount === 0) return false;
      if (tagFilter !== 'Tümü') {
        const tags = notesByKey[c.key]?.tags ?? [];
        if (!tags.includes(tagFilter)) return false;
      }
      if (!q) return true;
      const tagsText = (notesByKey[c.key]?.tags ?? []).join(' ');
      const noteText = notesByKey[c.key]?.note ?? '';
      return `${c.fullName} ${c.email ?? ''} ${c.phone} ${c.city} ${c.key} ${tagsText} ${noteText}`
        .toLocaleLowerCase('tr-TR')
        .includes(q);
    });
  }, [unifiedCustomers, customerFilter, tagFilter, searchQuery, notesByKey]);

  const paginatedCustomers = filteredCustomers.slice((page - 1) * pageSize, page * pageSize);

  const selectedCustomer = useMemo(
    () =>
      selectedCustomerKey
        ? unifiedCustomers.find((c) => c.key === selectedCustomerKey) ?? null
        : null,
    [selectedCustomerKey, unifiedCustomers],
  );

  const openCustomerModal = (customer: UnifiedCustomer) => {
    const existing = notesByKey[customer.key];
    setSelectedCustomerKey(customer.key);
    setDraftTags(existing?.tags ?? []);
    setDraftNote(existing?.note ?? '');
  };

  const toggleDraftTag = (tag: string) => {
    setDraftTags((prev) => {
      if (prev.includes(tag)) return prev.filter((t) => t !== tag);
      if (prev.length >= 8) return prev;
      return [...prev, tag];
    });
  };

  const handleSaveCustomerNote = async () => {
    if (!selectedCustomer) return;
    if (!VALID_ID_REGEX.test(selectedCustomer.key)) {
      setErrorMsg('Müşteri anahtarı geçersiz olduğu için CRM notu kaydedilemedi.');
      return;
    }
    setSavingNote(true);
    setErrorMsg('');
    try {
      const cleanNote = draftNote.trim().slice(0, 1000);
      const cleanTags = draftTags.slice(0, 8);
      const actor = (user.email || user.uid).slice(0, 160);
      await setDoc(doc(db, 'customerNotes', selectedCustomer.key), {
        customerKey: selectedCustomer.key,
        tags: cleanTags,
        note: cleanNote,
        updatedBy: actor,
        updatedAt: serverTimestamp(),
      });
      await logAdminAction(user, {
        action: 'customer_crm_updated',
        targetType: 'customer',
        targetId: selectedCustomer.key,
        summary: `Müşteri CRM notu güncellendi: ${selectedCustomer.fullName} (${cleanTags.join(', ') || 'Etiket yok'})`,
      });
      setNotesByKey((prev) => ({
        ...prev,
        [selectedCustomer.key]: {
          id: selectedCustomer.key,
          customerKey: selectedCustomer.key,
          tags: cleanTags,
          note: cleanNote,
          updatedBy: actor,
          updatedAt: new Date(),
        },
      }));
      setFeedback(`${selectedCustomer.fullName} için CRM bilgileri kaydedildi.`);
    } catch {
      setErrorMsg('CRM notu kaydedilemedi. Yetki ve bağlantıyı kontrol edin.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleExportCustomersCsv = () => {
    const headers = [
      'Müşteri',
      'E-posta',
      'Tip',
      'Telefon',
      'Şehir',
      'Sipariş Sayısı',
      'Yorum Sayısı',
      'Ort. Puan',
      'Toplam Harcama (TL)',
      'Son Sipariş',
      'Etiketler',
      'CRM Notu',
    ];
    const rows = filteredCustomers.map((c) => {
      const crm = notesByKey[c.key];
      return [
        c.fullName,
        c.email ?? '',
        c.isGuest ? 'Misafir' : 'Üye',
        c.phone,
        c.city,
        c.orderCount,
        c.reviewCount,
        c.reviewCount > 0 ? c.avgRating.toFixed(1) : '',
        c.totalSpent.toFixed(2),
        c.lastOrderDate ? c.lastOrderDate.toLocaleDateString('tr-TR') : '',
        (crm?.tags ?? []).join(' | '),
        crm?.note ?? '',
      ]
        .map(escapeCsvCell)
        .join(';');
    });
    const csv = `\uFEFF${headers.join(';')}\n${rows.join('\n')}`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rizeden-musteriler-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback(`${filteredCustomers.length} müşteri CSV olarak indirildi.`);
  };

  const handleCopyUid = async (uid: string) => {
    try {
      await navigator.clipboard.writeText(uid);
      setCopiedUid(uid);
      window.setTimeout(() => setCopiedUid((prev) => (prev === uid ? null : prev)), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleAddAdmin = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageRoles) return;
    setErrorMsg('');
    const uid = newAdmin.uid.trim();
    const email = newAdmin.email.trim().toLowerCase();
    if (!uid && !email.includes('@')) {
      setErrorMsg('Listeden bir üye seçin veya kayıtlı e-posta adresi girin.');
      return;
    }
    if (uid && !VALID_ID_REGEX.test(uid)) {
      setErrorMsg('Geçerli bir kullanıcı UID girin.');
      return;
    }
    setSavingAdmin(true);
    try {
      const updated = await assignAdminRole({
        uid: uid || undefined,
        email: email || undefined,
        displayName: newAdmin.displayName.trim().slice(0, 120) || undefined,
        role: newAdmin.role,
      });
      await logAdminAction(user, {
        action: 'admin_added',
        targetType: 'admin',
        targetId: updated.uid,
        summary: `Yönetici eklendi: ${updated.email} (${ADMIN_ROLE_LABELS[newAdmin.role]})`,
      });
      setNewAdmin({ uid: '', email: '', displayName: '', role: 'orders' });
      setAddFormOpen(false);
      setFeedback('Yeni yönetici yetkisi veritabanına kaydedildi.');
      await loadData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : 'Yönetici eklenemedi. Kullanıcının sistemde kayıtlı olduğundan emin olun.',
      );
    } finally {
      setSavingAdmin(false);
    }
  };

  const handleRoleChange = async (admin: AdminAccountRecord, nextRole: AdminRole) => {
    if (!canManageRoles) return;
    setErrorMsg('');
    try {
      await assignAdminRole({
        uid: admin.uid,
        email: admin.email,
        displayName: (admin.displayName ?? '').slice(0, 120),
        role: nextRole,
      });
      await logAdminAction(user, {
        action: 'admin_role_updated',
        targetType: 'admin',
        targetId: admin.id,
        summary: `Yönetici rolü değişti (${admin.email}): ${ADMIN_ROLE_LABELS[nextRole]}`,
      });
      setAdmins((prev) => prev.map((a) => (a.id === admin.id ? { ...a, role: nextRole } : a)));
      setFeedback('Yönetici rolü güncellendi.');
    } catch (err) {
      setErrorMsg(err instanceof Error && err.message ? err.message : 'Rol güncellenemedi.');
    }
  };

  const handleRemoveAdmin = async (admin: AdminAccountRecord) => {
    if (!canManageRoles) return;
    const isProtectedPrimary =
      primaryAdminEmail && admin.email.toLowerCase() === primaryAdminEmail.toLowerCase();
    if (admin.uid === user.uid || isProtectedPrimary) {
      setErrorMsg('Kendi yönetici hesabınızı veya ana yöneticiyi kaldıramazsınız.');
      return;
    }
    setErrorMsg('');
    try {
      await removeAdminRole(admin.uid);
      await logAdminAction(user, {
        action: 'admin_removed',
        targetType: 'admin',
        targetId: admin.id,
        summary: `Yönetici yetkisi kaldırıldı: ${admin.email}`,
      });
      setConfirmRemoveId(null);
      setAdmins((prev) => prev.filter((a) => a.id !== admin.id));
      setFeedback('Yönetici yetkisi kaldırıldı ve hesap müşteri rolüne döndürüldü.');
    } catch (err) {
      setErrorMsg(err instanceof Error && err.message ? err.message : 'Yönetici kaldırılamadı.');
    }
  };

  const inputClass =
    'w-full h-10 px-3 text-sm rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C] focus:ring-2 focus:ring-[#EA580C]/15';

  return (
    <div className="space-y-5">
      {/* Compact Segmented Tab & Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0]">
          <button
            type="button"
            onClick={() => setTab('customers')}
            className={`h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'customers'
                ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                : 'text-[#64748B] hover:text-[#0F172A]'
            }`}
          >
            <Users className="h-3.5 w-3.5" /> Müşteri CRM ({unifiedCustomers.length})
          </button>
          {canManageRoles && (
            <button
              type="button"
              onClick={() => setTab('roles')}
              className={`h-8 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                tab === 'roles'
                  ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" /> Yönetici Rolleri ({admins.length})
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {tab === 'customers' && filteredCustomers.length > 0 && (
            <button
              type="button"
              onClick={handleExportCustomersCsv}
              className="btn-secondary h-9 px-3 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              CSV Dışa Aktar
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            className="btn-secondary h-9 px-3 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </button>
          {tab === 'roles' && canManageRoles && (
            <button
              type="button"
              onClick={() => setAddFormOpen((v) => !v)}
              className="btn-primary h-9 px-4 inline-flex items-center gap-1.5 text-xs whitespace-nowrap"
            >
              {addFormOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              {addFormOpen ? 'Formu Kapat' : 'Yönetici Ekle'}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-red-200 bg-red-50 text-xs text-red-800">
          <span className="flex items-center gap-2">
            <AlertCircle className="h-4 w-4 text-red-600 shrink-0" />
            {errorMsg}
          </span>
          <button
            type="button"
            onClick={() => setErrorMsg('')}
            className="text-red-600 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      {feedback && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {feedback}
          </span>
          <button
            type="button"
            onClick={() => setFeedback('')}
            className="text-emerald-700 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {canManageRoles && seedStatus && !seedStatus.isSynced && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[#FED7AA] bg-[#FFF7ED] px-5 py-4">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-[#0F172A]">
              Yorum sahiplerinin müşteri kayıtları henüz aktarılmadı
            </p>
            <p className="text-xs text-[#475569] tabular-nums">
              {seedStatus.missingUsers > 0 ? `${seedStatus.missingUsers} müşteri hesabı` : ''}
              {seedStatus.missingUsers > 0 && seedStatus.missingReviews > 0 ? ' ve ' : ''}
              {seedStatus.missingReviews > 0 ? `${seedStatus.missingReviews} ürün yorumu` : ''}{' '}
              CRM’de gerçek kayıt olarak görünecek şekilde işlenebilir.
              {syncProgress ? ` (${syncProgress})` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncCustomersAndReviews()}
            className="btn-primary h-9 px-4 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            {syncing ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Database className="h-3.5 w-3.5" />
            )}
            {syncing ? 'İşleniyor…' : 'Müşterileri & Yorumları İşle'}
          </button>
        </div>
      )}

      {tab === 'customers' ? (
        <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-4 sm:p-5 space-y-4">
          {/* Search + Type & Tag Filters */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="h-4 w-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(1);
                }}
                placeholder="İsim, şehir, telefon, etiket veya not ara…"
                className="w-full h-9 pl-9 pr-3 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0]">
                {(
                  [
                    { id: 'all', label: `Tümü (${unifiedCustomers.length})` },
                    { id: 'registered', label: `Üye (${registeredCount})` },
                    { id: 'reviewed', label: `Yorumlu (${reviewedCount})` },
                    { id: 'guest', label: `Misafir (${guestCount})` },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setCustomerFilter(item.id);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
                      customerFilter === item.id
                        ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs'
                        : 'text-[#64748B] hover:text-[#0F172A]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <select
                value={tagFilter}
                onChange={(e) => {
                  setTagFilter(e.target.value);
                  setPage(1);
                }}
                aria-label="CRM etiketi filtresi"
                className="h-9 px-2.5 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] cursor-pointer"
              >
                <option value="Tümü">Tüm Etiketler</option>
                {CUSTOMER_TAGS.map((tag) => (
                  <option key={tag} value={tag}>
                    Etiket: {tag}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#64748B]">
              <Loader2 className="h-4 w-4 animate-spin" /> Müşteriler yükleniyor…
            </div>
          ) : filteredCustomers.length === 0 ? (
            <p className="text-xs text-[#64748B] text-center py-8">
              Filtreye uygun müşteri bulunamadı.
            </p>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse min-w-[740px]">
                  <thead>
                    <tr className="border-b border-[#E2E8F0] text-left text-[#64748B]">
                      <th className="py-2.5 pr-3 font-medium">Müşteri</th>
                      <th className="py-2.5 px-3 font-medium">Şehir &amp; Telefon</th>
                      <th className="py-2.5 px-3 font-medium">CRM Etiketleri</th>
                      <th className="py-2.5 px-3 font-medium text-right">Sipariş</th>
                      <th className="py-2.5 px-3 font-medium text-right">Yorum</th>
                      <th className="py-2.5 px-3 font-medium text-right">Harcama</th>
                      <th className="py-2.5 px-3 font-medium text-right">Son Sipariş</th>
                      <th className="py-2.5 pl-3 font-medium text-right">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E8F0]">
                    {paginatedCustomers.map((c) => {
                      const crm = notesByKey[c.key];
                      const isCopied = c.uid ? copiedUid === c.uid : false;
                      return (
                        <tr
                          key={c.key}
                          onClick={() => openCustomerModal(c)}
                          className="hover:bg-[#F8FAFC] transition-colors cursor-pointer"
                        >
                          <td className="py-3 pr-3">
                            <div className="flex items-center gap-2">
                              <span className="font-medium text-[#0F172A]">{c.fullName}</span>
                              <span
                                className={`text-[10px] font-medium px-1.5 py-0.5 rounded border ${
                                  c.isGuest
                                    ? 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                                    : 'bg-[#FFF7ED] text-[#EA580C] border-[#FED7AA]'
                                }`}
                              >
                                {c.isGuest ? 'Misafir' : 'Üye'}
                              </span>
                            </div>
                            {c.email && (
                              <p className="text-[11px] text-[#64748B] mt-0.5 truncate max-w-[220px]">
                                {c.email}
                              </p>
                            )}
                          </td>
                          <td className="py-3 px-3 text-[#475569]">
                            {c.city || '—'}
                            {c.phone ? ` · ${c.phone}` : ''}
                          </td>
                          <td className="py-3 px-3">
                            {crm?.tags && crm.tags.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {crm.tags.slice(0, 3).map((tag) => (
                                  <span
                                    key={tag}
                                    className="px-1.5 py-0.5 rounded bg-[#F1F5F9] border border-[#E2E8F0] text-[10px] font-medium text-[#334155]"
                                  >
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            ) : crm?.note ? (
                              <span className="text-[11px] text-[#64748B] italic">Not var</span>
                            ) : (
                              <span className="text-[#94A3B8]">—</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums text-[#0F172A]">
                            {c.orderCount}
                          </td>
                          <td className="py-3 px-3 text-right tabular-nums">
                            {c.reviewCount > 0 ? (
                              <span className="inline-flex items-center gap-1 font-medium text-[#0F172A]">
                                <span className="font-mono">{c.reviewCount}</span>
                                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                                <span className="text-[11px] text-[#64748B]">
                                  {c.avgRating.toFixed(1).replace('.', ',')}
                                </span>
                              </span>
                            ) : (
                              <span className="text-[#94A3B8]">—</span>
                            )}
                          </td>
                          <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#0F172A]">
                            {formatPrice(c.totalSpent)}
                          </td>
                          <td className="py-3 px-3 text-right font-mono text-[#64748B] tabular-nums">
                            {c.lastOrderDate ? c.lastOrderDate.toLocaleDateString('tr-TR') : '—'}
                          </td>
                          <td
                            className="py-3 pl-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-2.5">
                              {c.uid && (
                                <button
                                  type="button"
                                  onClick={() => void handleCopyUid(c.uid!)}
                                  title={c.uid}
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B] hover:text-[#EA580C] cursor-pointer whitespace-nowrap"
                                >
                                  {isCopied ? (
                                    <>
                                      <Check className="h-3 w-3 text-[#16A34A]" />
                                      <span className="text-[#16A34A]">Kopyalandı</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      <span>UID</span>
                                    </>
                                  )}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openCustomerModal(c)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#EA580C] hover:underline cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="h-3 w-3" />
                                360°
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
                page={page}
                pageSize={pageSize}
                totalItems={filteredCustomers.length}
                onPageChange={setPage}
                itemLabel="müşteri"
              />
            </>
          )}
        </div>
      ) : (
        canManageRoles && (
          <div className="space-y-4">
            {/* Collapsible Add Admin Drawer */}
            {addFormOpen && (
              <form
                onSubmit={handleAddAdmin}
                className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl p-5 space-y-4"
              >
                <div>
                  <h3 className="text-sm font-semibold text-[#0F172A]">Yeni Yönetici Yetkisi</h3>
                  <p className="text-xs text-[#64748B] mt-0.5">
                    Veritabanında kayıtlı bir üyeyi seçin veya e-posta / UID bilgisi girin.
                  </p>
                </div>
                {registeredAccounts.filter((acc) => acc.role === 'customer').length > 0 && (
                  <select
                    value={newAdmin.uid}
                    onChange={(e) => {
                      const picked = registeredAccounts.find((a) => a.uid === e.target.value);
                      if (picked) {
                        setNewAdmin((p) => ({
                          ...p,
                          uid: picked.uid,
                          email: picked.email,
                          displayName: picked.displayName || '',
                        }));
                      } else {
                        setNewAdmin((p) => ({ ...p, uid: '', email: '', displayName: '' }));
                      }
                    }}
                    className={`${inputClass} cursor-pointer`}
                  >
                    <option value="">Kayıtlı üyelerden seçin (isteğe bağlı)…</option>
                    {registeredAccounts
                      .filter((acc) => acc.role === 'customer')
                      .map((acc) => (
                        <option key={acc.uid} value={acc.uid}>
                          {acc.displayName ? `${acc.displayName} — ` : ''}
                          {acc.email}
                        </option>
                      ))}
                  </select>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    type="text"
                    value={newAdmin.uid}
                    onChange={(e) => setNewAdmin((p) => ({ ...p, uid: e.target.value }))}
                    placeholder="Kullanıcı UID (isteğe bağlı)"
                    className={`${inputClass} font-mono`}
                  />
                  <input
                    type="email"
                    value={newAdmin.email}
                    onChange={(e) => setNewAdmin((p) => ({ ...p, email: e.target.value }))}
                    placeholder="E-posta adresi"
                    required
                    className={inputClass}
                  />
                  <input
                    type="text"
                    value={newAdmin.displayName}
                    onChange={(e) => setNewAdmin((p) => ({ ...p, displayName: e.target.value }))}
                    placeholder="Ad Soyad (isteğe bağlı)"
                    className={inputClass}
                  />
                  <div className="flex gap-2">
                    <select
                      value={newAdmin.role}
                      onChange={(e) =>
                        setNewAdmin((p) => ({ ...p, role: e.target.value as AdminRole }))
                      }
                      className={`${inputClass} flex-1 cursor-pointer`}
                    >
                      {VALID_ADMIN_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ADMIN_ROLE_LABELS[r]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={savingAdmin}
                      className="btn-primary h-10 px-4 text-xs shrink-0 whitespace-nowrap"
                    >
                      {savingAdmin ? 'Ekleniyor…' : 'Ekle'}
                    </button>
                  </div>
                </div>
                <p className="text-xs text-[#64748B] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3 py-2">
                  <strong className="text-[#0F172A]">{ADMIN_ROLE_LABELS[newAdmin.role]}:</strong>{' '}
                  {ADMIN_ROLE_DESCRIPTIONS[newAdmin.role]}
                </p>
              </form>
            )}

            {/* Role Capabilities Reference */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {VALID_ADMIN_ROLES.map((r) => (
                <div
                  key={r}
                  className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-xl p-3.5 space-y-1"
                >
                  <p className="text-xs font-semibold text-[#0F172A]">{ADMIN_ROLE_LABELS[r]}</p>
                  <p className="text-[11px] text-[#64748B] leading-relaxed">
                    {ADMIN_ROLE_DESCRIPTIONS[r]}
                  </p>
                </div>
              ))}
            </div>

            {/* Admin Roles List */}
            <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl overflow-hidden divide-y divide-[#E2E8F0]">
              <div className="px-5 py-3.5 bg-[#F8FAFC] flex items-center justify-between gap-2 text-xs">
                <span className="text-[#475569]">
                  Ana Sistem Yöneticisi:{' '}
                  <strong className="text-[#0F172A]">
                    {primaryAdminEmail || user.email || '—'}
                  </strong>
                </span>
                <span className="font-medium text-[#16A34A]">Tam Yönetici · Korumalı</span>
              </div>

              {admins.length === 0 ? (
                <p className="text-xs text-[#64748B] py-8 text-center">
                  Henüz ek yönetici kaydı oluşturulmamış.
                </p>
              ) : (
                admins.map((a) => {
                  const isProtectedPrimary =
                    Boolean(primaryAdminEmail) &&
                    a.email.toLowerCase() === primaryAdminEmail.toLowerCase();
                  const isProtected = a.uid === user.uid || isProtectedPrimary;
                  return (
                    <div
                      key={a.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#0F172A] truncate">
                          {a.displayName || a.email}
                        </p>
                        <p className="text-xs text-[#64748B] truncate">{a.email}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <select
                          value={a.role}
                          onChange={(e) => void handleRoleChange(a, e.target.value as AdminRole)}
                          className="h-9 px-3 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] cursor-pointer"
                        >
                          {VALID_ADMIN_ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ADMIN_ROLE_LABELS[r]}
                            </option>
                          ))}
                        </select>
                        {!isProtected &&
                          (confirmRemoveId === a.id ? (
                            <span className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void handleRemoveAdmin(a)}
                                className="h-9 px-3 rounded-xl bg-red-600 text-white text-xs font-medium cursor-pointer"
                              >
                                Kaldır
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveId(null)}
                                className="h-9 px-2.5 rounded-xl border border-[#CBD5E1] text-xs text-[#64748B] cursor-pointer"
                              >
                                Vazgeç
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRemoveId(a.id)}
                              aria-label="Yöneticiyi kaldır"
                              className="h-9 w-9 inline-flex items-center justify-center rounded-xl border border-[#E2E8F0] text-[#64748B] hover:border-red-200 hover:bg-red-50 hover:text-red-600 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          ))}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )
      )}

      {/* 360° Customer CRM Detail Modal */}
      {selectedCustomer && (
        <div
          className="fixed inset-0 z-50 bg-[#0F172A]/50 flex items-center justify-center p-4"
          onClick={() => setSelectedCustomerKey(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-[#FFFFFF] border-b border-[#E2E8F0] px-5 py-4 flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-semibold text-[#0F172A]">
                    {selectedCustomer.fullName}
                  </h3>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                      selectedCustomer.isGuest
                        ? 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                        : 'bg-[#FFF7ED] text-[#EA580C] border-[#FED7AA]'
                    }`}
                  >
                    {selectedCustomer.isGuest ? 'Misafir Alıcı' : 'Kayıtlı Üye'}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B]">
                  {selectedCustomer.email && <span>{selectedCustomer.email}</span>}
                  {selectedCustomer.phone && (
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3 w-3" /> {selectedCustomer.phone}
                    </span>
                  )}
                  {selectedCustomer.city && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3 w-3" /> {selectedCustomer.city}
                      {selectedCustomer.postalCode ? ` (${selectedCustomer.postalCode})` : ''}
                    </span>
                  )}
                  {selectedCustomer.registeredAt && (
                    <span>
                      Kayıt: {selectedCustomer.registeredAt.toLocaleDateString('tr-TR')}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedCustomerKey(null)}
                aria-label="Kapat"
                className="h-8 w-8 rounded-lg border border-[#E2E8F0] inline-flex items-center justify-center text-[#64748B] hover:text-[#0F172A] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              {/* Customer KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 border border-[#E2E8F0] rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-[#E2E8F0] bg-[#F8FAFC]">
                <div className="p-3.5">
                  <p className="text-[11px] text-[#64748B]">Toplam Harcama</p>
                  <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums mt-0.5">
                    {formatPrice(selectedCustomer.totalSpent)}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] text-[#64748B]">Geçerli Sipariş</p>
                  <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums mt-0.5">
                    {selectedCustomer.orderCount}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] text-[#64748B]">Ort. Sepet</p>
                  <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums mt-0.5">
                    {selectedCustomer.orderCount > 0
                      ? formatPrice(selectedCustomer.totalSpent / selectedCustomer.orderCount)
                      : '—'}
                  </p>
                </div>
                <div className="p-3.5">
                  <p className="text-[11px] text-[#64748B]">Değerlendirme</p>
                  <p className="font-mono text-base font-semibold text-[#0F172A] tabular-nums mt-0.5 inline-flex items-center gap-1">
                    {selectedCustomer.reviewCount}
                    {selectedCustomer.reviewCount > 0 && (
                      <span className="text-xs font-normal text-[#64748B] inline-flex items-center gap-0.5">
                        <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                        {selectedCustomer.avgRating.toFixed(1).replace('.', ',')}
                      </span>
                    )}
                  </p>
                </div>
              </div>

              {selectedCustomer.address && (
                <div className="text-xs text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl px-3.5 py-2.5">
                  <span className="font-medium text-[#0F172A]">Son Adres: </span>
                  {selectedCustomer.address}
                </div>
              )}

              {/* CRM Tags & Private Notes */}
              <div className="border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
                    <Tag className="h-3.5 w-3.5 text-[#EA580C]" />
                    CRM Etiketleri &amp; Yönetici Notu
                  </h4>
                  {notesByKey[selectedCustomer.key]?.updatedAt && (
                    <span className="text-[11px] text-[#64748B]">
                      Son kayıt:{' '}
                      {notesByKey[selectedCustomer.key].updatedAt?.toLocaleDateString('tr-TR')}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {CUSTOMER_TAGS.map((tag) => {
                    const active = draftTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        onClick={() => toggleDraftTag(tag)}
                        className={`h-7 px-2.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#EA580C] text-[#FFFFFF] border-[#EA580C]'
                            : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:border-[#EA580C]'
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>

                <textarea
                  value={draftNote}
                  onChange={(e) => setDraftNote(e.target.value)}
                  rows={3}
                  maxLength={1000}
                  placeholder="Bu müşteriyle ilgili özel teslimat tercihi, hediye notu veya iletişim kaydı ekleyin (yalnızca yöneticiler görür)…"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A] placeholder:text-[#64748B] focus:outline-none focus:bg-[#FFFFFF] focus:border-[#EA580C]"
                />

                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[#64748B] font-mono tabular-nums">
                    {draftNote.length}/1000
                  </span>
                  <button
                    type="button"
                    disabled={savingNote}
                    onClick={() => void handleSaveCustomerNote()}
                    className="btn-primary h-8 px-3.5 text-xs inline-flex items-center gap-1.5"
                  >
                    {savingNote ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Save className="h-3.5 w-3.5" />
                    )}
                    CRM Kaydet
                  </button>
                </div>
              </div>

              {/* Order History */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
                  <ShoppingBag className="h-3.5 w-3.5 text-[#64748B]" />
                  Sipariş Geçmişi ({selectedCustomer.orders.length})
                </h4>
                {selectedCustomer.orders.length === 0 ? (
                  <p className="text-xs text-[#64748B] py-4 text-center border border-dashed border-[#E2E8F0] rounded-xl">
                    Bu müşterinin henüz siparişi bulunmuyor.
                  </p>
                ) : (
                  <div className="border border-[#E2E8F0] rounded-xl overflow-hidden divide-y divide-[#E2E8F0]">
                    {selectedCustomer.orders.map((ord) => (
                      <div
                        key={ord.id}
                        className="px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-mono font-medium text-[#0F172A]">{ord.orderNumber}</p>
                          <p className="text-[11px] text-[#64748B]">
                            {ord.createdAt ? ord.createdAt.toLocaleDateString('tr-TR') : '—'} ·{' '}
                            {ord.itemCount} ürün · {ord.paymentMethod}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono font-semibold text-[#0F172A] tabular-nums">
                            {formatPrice(ord.total)}
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            {ord.status}
                            {ord.paymentStatus ? ` · ${ord.paymentStatus}` : ''}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Customer Reviews */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-semibold text-[#0F172A] inline-flex items-center gap-1.5">
                  <MessageSquareText className="h-3.5 w-3.5 text-[#64748B]" />
                  Ürün Değerlendirmeleri ({selectedCustomer.reviews.length})
                </h4>
                {selectedCustomer.reviews.length === 0 ? (
                  <p className="text-xs text-[#64748B] py-4 text-center border border-dashed border-[#E2E8F0] rounded-xl">
                    Bu müşterinin henüz ürün değerlendirmesi bulunmuyor.
                  </p>
                ) : (
                  <div className="border border-[#E2E8F0] rounded-xl overflow-hidden divide-y divide-[#E2E8F0]">
                    {selectedCustomer.reviews.map((rev) => (
                      <div key={rev.id} className="px-3.5 py-3 space-y-1.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-[#0F172A]">{rev.productTitle}</span>
                            {rev.variant && (
                              <span className="text-[11px] text-[#64748B]">· {rev.variant}</span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="inline-flex items-center gap-0.5 text-amber-500">
                              {Array.from({ length: rev.rating }).map((_, idx) => (
                                <Star key={idx} className="h-3 w-3 fill-current" />
                              ))}
                            </span>
                            <span
                              className={`text-[11px] font-medium ${
                                rev.approved ? 'text-[#16A34A]' : 'text-[#EA580C]'
                              }`}
                            >
                              {rev.approved ? 'Yayında' : 'Bekliyor'}
                            </span>
                          </div>
                        </div>
                        <p className="text-[#334155] leading-relaxed">{rev.comment}</p>
                        <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
                          <span>
                            {rev.dateLabel ||
                              (rev.createdAt ? rev.createdAt.toLocaleDateString('tr-TR') : '—')}
                          </span>
                          {rev.city && <span>· {rev.city}</span>}
                        </div>
                        {rev.adminReply && (
                          <p className="text-[11px] text-[#475569] bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-2.5 py-1.5">
                            <span className="font-semibold text-[#0F172A]">Mağaza Yanıtı:</span>{' '}
                            {rev.adminReply}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
