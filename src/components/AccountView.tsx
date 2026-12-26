import { useEffect, useMemo, useState } from 'react';
import { sendEmailVerification, type User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from '../lib/firestoreCompat';
import {
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Headphones,
  Heart,
  LayoutDashboard,
  LayoutGrid,
  Loader2,
  LogOut,
  MapPin,
  MessageSquare,
  Package,
  Pencil,
  Plus,
  Sparkles,
  Star,
  Tag,
  TicketPercent,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import type { ActiveView, ProductCategory, SupportTicketStatus, UserProfile } from '../types';
import { FREE_SHIPPING_THRESHOLD, STANDARD_SHIPPING_FEE } from '../data/seedCatalog';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  ACCOUNT_COUPONS,
  ensureSingleDefault,
  loadSavedAddresses,
  loadSupportRequests,
  loadUserReviews,
  saveSavedAddresses,
  saveSupportRequests,
  saveUserReviews,
  TURKEY_CITIES,
  type CouponOffer,
  type ProductReview,
  type SavedAddress,
  type SupportRequest,
} from '../lib/accountData';
import { AuthPanel } from './AuthModal';

interface DisplaySupportRequest extends Omit<SupportRequest, 'status'> {
  status: SupportTicketStatus;
  adminReply?: string;
}

interface AccountViewProps {
  user: User | null;
  isAdmin?: boolean;
  profile: UserProfile | null;
  wishlistCount: number;
  onProfileSaved: (profile: UserProfile) => void;
  onSignOut: () => Promise<void>;
  onNavigate: (view: ActiveView) => void;
  onSelectCategory: (category: 'Tümü' | ProductCategory) => void;
  onNotify: (msg: string) => void;
}

type AccountSection =
  | 'overview'
  | 'addresses'
  | 'profile'
  | 'deals'
  | 'coupons'
  | 'reviews'
  | 'support'
  | 'help';

const SIDEBAR_ITEMS: { id: AccountSection; label: string; icon: typeof LayoutGrid }[] = [
  { id: 'overview', label: 'Genel Bakış', icon: LayoutGrid },
  { id: 'addresses', label: 'Adreslerim', icon: MapPin },
  { id: 'profile', label: 'Kullanıcı Bilgilerim', icon: UserIcon },
  { id: 'deals', label: 'Bana Özel Fırsatlar', icon: Tag },
  { id: 'coupons', label: 'Kuponlarım', icon: TicketPercent },
  { id: 'reviews', label: 'Değerlendirmelerim', icon: Star },
  { id: 'support', label: 'Soru & Taleplerim', icon: MessageSquare },
  { id: 'help', label: 'Müşteri Hizmetleri', icon: Headphones },
];

const HELP_FAQS = [
  {
    q: 'Ücretsiz kargo sınırı nedir?',
    a: `₺${FREE_SHIPPING_THRESHOLD.toLocaleString('tr-TR')} ve üzeri tüm siparişlerde Türkiye geneline ücretsiz kargo uygulanır. Bu tutarın altındaki siparişlerde standart kargo ücreti ₺${STANDARD_SHIPPING_FEE}’dir.`,
  },
  {
    q: 'Peynir ve tereyağı kargoda nasıl korunuyor?',
    a: 'Soğuk zincir gerektiren tüm süt ürünleri özel ısı yalıtımlı termal kutuda buz akülü olarak paketlenir; 12:00’den önce verilen siparişler bugün kargoda, sonraki siparişler ertesi iş günü kargolanır.',
  },
  {
    q: 'İade ve değişim koşulları nelerdir?',
    a: 'Teslim tarihinden itibaren 14 gün içinde yasal iade hakkınızı kullanabilirsiniz. Hasarlı veya eksik gelen gönderiler için Soru & Taleplerim bölümünden bize ulaşabilirsiniz.',
  },
  {
    q: 'Hangi ödeme yöntemleri geçerlidir?',
    a: 'Kredi kartı veya kapıda ödeme seçeneklerinden dilediğinizi tercih edebilirsiniz.',
  },
];

const EMPTY_ADDRESS_FORM = {
  label: 'Ev',
  fullName: '',
  phone: '',
  city: 'İstanbul',
  district: '',
  address: '',
  postalCode: '',
  isDefault: false,
};

export function AccountView({
  user,
  isAdmin = false,
  profile,
  wishlistCount,
  onProfileSaved,
  onSignOut,
  onNavigate,
  onSelectCategory,
  onNotify,
}: AccountViewProps) {
  const [section, setSection] = useState<AccountSection>('overview');

  // Personal Profile State
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [resending, setResending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState('');
  const [profileError, setProfileError] = useState('');
  const [existsInDb, setExistsInDb] = useState(false);

  // Multi-Address State
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const [addrFormOpen, setAddrFormOpen] = useState(false);
  const [editingAddrId, setEditingAddrId] = useState<string | null>(null);
  const [addrForm, setAddrForm] = useState(EMPTY_ADDRESS_FORM);
  const [addrError, setAddrError] = useState('');
  const [confirmDeleteAddrId, setConfirmDeleteAddrId] = useState<string | null>(null);

  // Coupons state (live from Firestore with fallback)
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [liveCoupons, setLiveCoupons] = useState<CouponOffer[]>(ACCOUNT_COUPONS);

  // Reviews State
  const [userReviews, setUserReviews] = useState<ProductReview[]>(() => loadUserReviews());

  // Support Requests State
  const [supportRequests, setSupportRequests] = useState<DisplaySupportRequest[]>([]);
  const [supportTopic, setSupportTopic] = useState('Sipariş Durumu');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportError, setSupportError] = useState('');
  const [supportSubmitting, setSupportSubmitting] = useState(false);

  // Help FAQ Accordion
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  useEffect(() => {
    let cancelled = false;
    async function loadCoupons() {
      try {
        const snap = await getDocs(
          query(collection(db, 'coupons'), where('active', '==', true), limit(50)),
        );
        if (cancelled) return;
        if (snap.empty) {
          setLiveCoupons(ACCOUNT_COUPONS);
          return;
        }
        const mapped: CouponOffer[] = snap.docs.map((d) => {
          const data = d.data();
          const minAmt = Number(data.minCartAmount) || 0;
          const cat = String(data.category || 'Tümü');
          return {
            id: d.id,
            code: String(data.code || ''),
            title: String(data.title || ''),
            description: String(data.description || ''),
            minCart: minAmt > 0 ? `Alt limit: ₺${minAmt.toLocaleString('tr-TR')}` : 'Alt limit yok',
            expiresLabel: String(data.expiresLabel || 'Süresiz'),
            category: cat !== 'Tümü' ? (cat as ProductCategory) : undefined,
          };
        });
        setLiveCoupons(mapped);
      } catch {
        if (!cancelled) setLiveCoupons(ACCOUNT_COUPONS);
      }
    }
    loadCoupons();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    setFullName(profile?.fullName || user.displayName || '');
    setPhone(profile?.phone || '');
    setExistsInDb(Boolean(profile));
    setAddresses(loadSavedAddresses(user.uid, profile));
    setSupportRequests(loadSupportRequests(user.uid));
    setUserReviews(loadUserReviews());

    if (!user.emailVerified) return;
    let cancelled = false;
    async function loadRemoteTickets() {
      try {
        const snap = await getDocs(
          query(collection(db, 'supportRequests'), where('userId', '==', user!.uid), limit(50)),
        );
        if (cancelled) return;
        const rows = snap.docs
          .map((d) => {
            const data = d.data();
            const dt = data.createdAt?.toDate ? (data.createdAt.toDate() as Date) : null;
            return {
              sortMs: dt ? dt.getTime() : 0,
              item: {
                id: d.id,
                topic: String(data.topic || 'Genel'),
                subject: String(data.subject || ''),
                message: String(data.message || ''),
                createdAt: dt
                  ? new Intl.DateTimeFormat('tr-TR', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(dt)
                  : 'Az önce',
                status: (data.status as SupportTicketStatus) || 'Yanıt Bekliyor',
                adminReply: data.adminReply ? String(data.adminReply) : '',
              },
            };
          })
          .sort((a, b) => b.sortMs - a.sortMs)
          .map((r) => r.item);
        setSupportRequests(rows);
      } catch {
        // fall back to localStorage tickets loaded above
      }
    }
    loadRemoteTickets();
    return () => {
      cancelled = true;
    };
  }, [user, profile]);

  const defaultAddress = useMemo(
    () => addresses.find((a) => a.isDefault) || addresses[0] || null,
    [addresses],
  );

  const myReviews = useMemo(() => {
    if (!user) return [];
    return userReviews.filter((r) => !r.userId || r.userId === user.uid);
  }, [user, userReviews]);

  if (!user) {
    return (
      <section className="max-w-[1280px] mx-auto px-5 md:px-10 py-10 md:py-14">
        <div className="flex flex-col items-center gap-8">
          <div className="w-full flex justify-center">
            <AuthPanel onSuccess={(msg) => onNotify(msg)} />
          </div>

          <div className="w-full max-w-[540px] grid grid-cols-1 sm:grid-cols-3 gap-4 pt-5 border-t border-[#E2E8F0] text-center text-xs text-[#475569]">
            <div>
              <p className="font-semibold text-[#0F172A] mb-0.5">Kayıtlı Adreslerim</p>
              <p>Birden fazla adres ekleyin, varsayılanı seçin.</p>
            </div>
            <div>
              <p className="font-semibold text-[#0F172A] mb-0.5">Kuponlar & Fırsatlar</p>
              <p>Üyelere özel kampanyaları tek yerde görün.</p>
            </div>
            <div>
              <p className="font-semibold text-[#0F172A] mb-0.5">Sipariş & Destek</p>
              <p>Gönderi takibi ve talep oluşturma.</p>
            </div>
          </div>
        </div>
      </section>
    );
  }

  const providers =
    user.providerData
      .map((p) => {
        if (p.providerId === 'google.com') return 'Google';
        if (p.providerId === 'facebook.com') return 'Facebook';
        if (p.providerId === 'password') return 'E-posta';
        return p.providerId;
      })
      .join(' · ') || 'Üye';

  async function syncDefaultAddressToFirestore(nextDefault: SavedAddress) {
    if (!user) return;
    const combinedAddress = nextDefault.district
      ? `${nextDefault.address} (${nextDefault.district})`
      : nextDefault.address;
    const payload: UserProfile = {
      uid: user.uid,
      fullName: (nextDefault.fullName || fullName || user.displayName || '').slice(0, 120),
      phone: (nextDefault.phone || phone || '').slice(0, 30),
      city: (nextDefault.city || 'İstanbul').slice(0, 60),
      address: combinedAddress.slice(0, 300),
      postalCode: (nextDefault.postalCode || '').slice(0, 16),
    };
    onProfileSaved(payload);

    if (!user.emailVerified) return;
    try {
      const ref = doc(db, 'users', user.uid);
      const snap = existsInDb ? { exists: () => true } : await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          fullName: payload.fullName,
          phone: payload.phone,
          city: payload.city,
          address: payload.address,
          postalCode: payload.postalCode,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setExistsInDb(true);
      }
    } catch (err) {
      console.error('Default address Firestore sync error:', err);
    }
  }

  function handleOpenNewAddress() {
    setEditingAddrId(null);
    setAddrError('');
    setAddrForm({
      ...EMPTY_ADDRESS_FORM,
      label: addresses.length === 0 ? 'Ev' : addresses.length === 1 ? 'İş' : 'Diğer',
      fullName: fullName || user?.displayName || '',
      phone: phone || '',
      isDefault: addresses.length === 0,
    });
    setAddrFormOpen(true);
  }

  function handleEditAddress(addr: SavedAddress) {
    setEditingAddrId(addr.id);
    setAddrError('');
    setAddrForm({
      label: addr.label,
      fullName: addr.fullName,
      phone: addr.phone,
      city: addr.city,
      district: addr.district,
      address: addr.address,
      postalCode: addr.postalCode,
      isDefault: addr.isDefault,
    });
    setAddrFormOpen(true);
  }

  async function handleSaveAddress(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setAddrError('');

    if (addrForm.label.trim().length < 2) {
      setAddrError('Lütfen bir adres başlığı girin (ör. Ev, İş).');
      return;
    }
    if (addrForm.fullName.trim().length < 2) {
      setAddrError('Ad soyad en az 2 karakter olmalıdır.');
      return;
    }
    if (addrForm.address.trim().length < 10) {
      setAddrError('Lütfen açık adresinizi daha detaylı girin.');
      return;
    }

    const id = editingAddrId || `addr-${Date.now()}-${Math.floor(Math.random() * 999)}`;
    const nextItem: SavedAddress = {
      id,
      label: addrForm.label.trim().slice(0, 30),
      fullName: addrForm.fullName.trim().slice(0, 100),
      phone: addrForm.phone.trim().slice(0, 30),
      city: addrForm.city.trim().slice(0, 50) || 'İstanbul',
      district: addrForm.district.trim().slice(0, 50),
      address: addrForm.address.trim().slice(0, 260),
      postalCode: addrForm.postalCode.trim().slice(0, 16),
      isDefault: addrForm.isDefault || addresses.length === 0,
    };

    let updated: SavedAddress[];
    if (editingAddrId) {
      updated = addresses.map((a) =>
        a.id === editingAddrId
          ? nextItem
          : nextItem.isDefault
            ? { ...a, isDefault: false }
            : a,
      );
    } else {
      updated = nextItem.isDefault
        ? [...addresses.map((a) => ({ ...a, isDefault: false })), nextItem]
        : [...addresses, nextItem];
    }

    updated = ensureSingleDefault(updated);
    setAddresses(updated);
    saveSavedAddresses(user.uid, updated);
    setAddrFormOpen(false);
    setEditingAddrId(null);

    const activeDefault = updated.find((a) => a.isDefault);
    if (activeDefault) {
      await syncDefaultAddressToFirestore(activeDefault);
    }
    onNotify(editingAddrId ? 'Adres güncellendi.' : 'Yeni adres kaydedildi.');
  }

  async function handleSetDefaultAddress(addrId: string) {
    if (!user) return;
    const updated = addresses.map((a) => ({ ...a, isDefault: a.id === addrId }));
    setAddresses(updated);
    saveSavedAddresses(user.uid, updated);
    const chosen = updated.find((a) => a.isDefault);
    if (chosen) {
      await syncDefaultAddressToFirestore(chosen);
      onNotify(`“${chosen.label}” varsayılan teslimat adresi olarak seçildi.`);
    }
  }

  async function handleDeleteAddress(addrId: string) {
    if (!user) return;
    const remaining = ensureSingleDefault(addresses.filter((a) => a.id !== addrId));
    setAddresses(remaining);
    saveSavedAddresses(user.uid, remaining);
    setConfirmDeleteAddrId(null);
    if (remaining.length > 0) {
      const nextDefault = remaining.find((a) => a.isDefault);
      if (nextDefault) {
        await syncDefaultAddressToFirestore(nextDefault);
      }
    }
    onNotify('Adres silindi.');
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setProfileError('');
    setProfileFeedback('');

    if (!user.emailVerified) {
      setProfileError('Bilgilerinizi kaydetmek için lütfen önce e-posta adresinizi doğrulayın.');
      return;
    }
    if (fullName.trim().length < 2) {
      setProfileError('Ad soyad en az 2 karakter olmalıdır.');
      return;
    }

    setSavingProfile(true);
    const ref = doc(db, 'users', user.uid);
    const payload: UserProfile = {
      uid: user.uid,
      fullName: fullName.trim().slice(0, 120),
      phone: phone.trim().slice(0, 30),
      city: defaultAddress?.city || profile?.city || 'İstanbul',
      address: defaultAddress?.address || profile?.address || '',
      postalCode: defaultAddress?.postalCode || profile?.postalCode || '',
    };

    try {
      const snap = existsInDb ? { exists: () => true } : await getDoc(ref);
      if (snap.exists()) {
        await updateDoc(ref, {
          fullName: payload.fullName,
          phone: payload.phone,
          city: payload.city,
          address: payload.address,
          postalCode: payload.postalCode,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        setExistsInDb(true);
      }
      onProfileSaved(payload);
      setProfileFeedback('Kullanıcı bilgileriniz güncellendi.');
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleResendVerification() {
    if (!user) return;
    setResending(true);
    setProfileError('');
    setProfileFeedback('');
    try {
      await sendEmailVerification(user);
      setProfileFeedback('Doğrulama bağlantısı e-posta kutunuza gönderildi.');
    } catch {
      setProfileError('Doğrulama e-postası şu an gönderilemedi. Lütfen biraz bekleyin.');
    } finally {
      setResending(false);
    }
  }

  async function handleRefreshVerification() {
    if (!user) return;
    setChecking(true);
    try {
      await user.reload();
      if (user.emailVerified) {
        onNotify('E-posta adresiniz doğrulandı.');
        window.location.reload();
      } else {
        setProfileError('E-posta henüz doğrulanmamış görünüyor. Gelen kutunuzdaki bağlantıya tıklayın.');
      }
    } finally {
      setChecking(false);
    }
  }

  async function handleCopyCoupon(code: string) {
    try {
      if (navigator.clipboard) {
        await navigator.clipboard.writeText(code);
      }
      setCopiedCode(code);
      onNotify(`Kupon kodu kopyalandı: ${code}`);
      window.setTimeout(() => {
        setCopiedCode((curr) => (curr === code ? null : curr));
      }, 2200);
    } catch {
      onNotify(`Kupon kodu: ${code}`);
    }
  }

  function handleDeleteReview(reviewId: string) {
    const next = userReviews.filter((r) => r.id !== reviewId);
    setUserReviews(next);
    saveUserReviews(next);
    onNotify('Değerlendirmeniz silindi.');
  }

  async function handleSubmitSupport(e: React.FormEvent) {
    e.preventDefault();
    if (!user) return;
    setSupportError('');
    if (supportSubject.trim().length < 3) {
      setSupportError('Lütfen kısa bir konu başlığı yazın.');
      return;
    }
    if (supportMessage.trim().length < 10) {
      setSupportError('Lütfen talebinizi en az 10 karakterle açıklayın.');
      return;
    }

    const formattedNow = new Intl.DateTimeFormat('tr-TR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date());

    if (user.emailVerified) {
      setSupportSubmitting(true);
      try {
        const docRef = await addDoc(collection(db, 'supportRequests'), {
          userId: user.uid,
          customerName: (fullName || user.displayName || '').slice(0, 120),
          customerEmail: (user.email || '').slice(0, 160),
          topic: supportTopic.slice(0, 60),
          subject: supportSubject.trim().slice(0, 120),
          message: supportMessage.trim().slice(0, 1500),
          status: 'Yanıt Bekliyor',
          adminReply: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const newRemote: DisplaySupportRequest = {
          id: docRef.id,
          topic: supportTopic,
          subject: supportSubject.trim().slice(0, 120),
          message: supportMessage.trim().slice(0, 1500),
          createdAt: formattedNow,
          status: 'Yanıt Bekliyor',
          adminReply: '',
        };
        setSupportRequests((prev) => [newRemote, ...prev]);
        setSupportSubject('');
        setSupportMessage('');
        onNotify('Talebiniz destek ekibimize iletildi.');
      } catch {
        setSupportError('Talep gönderilemedi. Lütfen tekrar deneyin.');
      } finally {
        setSupportSubmitting(false);
      }
      return;
    }

    const newTicket: SupportRequest = {
      id: `req-${Date.now()}`,
      topic: supportTopic,
      subject: supportSubject.trim().slice(0, 100),
      message: supportMessage.trim().slice(0, 1000),
      createdAt: formattedNow,
      status: 'Yanıt Bekliyor',
    };
    const nextLocal = [newTicket, ...loadSupportRequests(user.uid)];
    setSupportRequests((prev) => [newTicket, ...prev]);
    saveSupportRequests(user.uid, nextLocal);
    setSupportSubject('');
    setSupportMessage('');
    onNotify('Talebiniz kaydedildi.');
  }

  const displayName = fullName || user.displayName || user.email?.split('@')[0] || 'Üye';
  const avatarInitial = displayName.trim().charAt(0).toUpperCase() || 'Ü';

  return (
    <section className="max-w-[1280px] mx-auto px-4 md:px-10 pt-3.5 pb-12 md:pt-5 md:pb-16 space-y-5">
      {/* Account Summary Header */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-[#FFF7ED] border border-[#FED7AA] text-[#EA580C] font-display text-lg font-bold flex items-center justify-center shrink-0">
            {avatarInitial}
          </div>
          <div className="min-w-0">
            <h1 className="font-display text-xl sm:text-2xl font-semibold text-[#0F172A] truncate">
              Merhaba, {displayName}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#475569] mt-0.5">
              <span className="truncate">{user.email}</span>
              <span aria-hidden="true">·</span>
              <span>{providers}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 text-[#EA580C] font-medium">
                <BadgeCheck className="w-3.5 h-3.5" />
                {user.emailVerified ? 'Doğrulanmış' : 'Doğrulama bekleniyor'}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('admin')}
              className="btn-outline-accent inline-flex items-center gap-1.5 px-4 py-2 text-xs whitespace-nowrap"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              Yönetim Paneli
            </button>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-medium border border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] hover:border-[#CBD5E1] cursor-pointer w-fit shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Çıkış Yap
          </button>
        </div>
      </div>

      {!user.emailVerified && (
        <div className="rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <p className="text-xs text-[#0F172A] leading-relaxed">
            Sipariş oluşturabilmek ve teslimat bilgilerinizi bulutta eşitleyebilmek için e-posta
            adresinize gönderilen doğrulama bağlantısını onaylamanız gerekir.
          </p>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={resending}
              onClick={handleResendVerification}
              className="btn-primary px-3.5 py-2 text-xs"
            >
              {resending ? 'Gönderiliyor...' : 'Tekrar Gönder'}
            </button>
            <button
              type="button"
              disabled={checking}
              onClick={handleRefreshVerification}
              className="btn-secondary px-3.5 py-2 text-xs"
            >
              {checking ? 'Kontrol ediliyor...' : 'Onayladım'}
            </button>
          </div>
        </div>
      )}

      {/* Mobile horizontal menu tabs */}
      <div className="lg:hidden flex overflow-x-auto gap-1.5 pb-1">
        {SIDEBAR_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 border cursor-pointer transition-colors ${
                active
                  ? 'bg-[#FFF7ED] border-[#EA580C] text-[#EA580C] font-semibold'
                  : 'bg-[#FFFFFF] border-[#E2E8F0] text-[#475569]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Hepsiburada-Style 2-Column Account Hub */}
      <div className="grid grid-cols-1 lg:grid-cols-[260px_1fr] gap-5 items-start">
        {/* Desktop Sticky Sidebar Navigation */}
        <aside className="hidden lg:block sticky top-[88px] rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-2.5 space-y-1 shadow-[0_1px_3px_rgba(15,23,42,0.03)]">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const badgeCount =
              item.id === 'addresses'
                ? addresses.length
                : item.id === 'coupons'
                  ? liveCoupons.length
                  : item.id === 'reviews'
                    ? myReviews.length
                    : item.id === 'support'
                      ? supportRequests.length
                      : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-[13px] font-medium transition-colors cursor-pointer text-left ${
                  active
                    ? 'bg-[#FFF7ED] text-[#EA580C] font-semibold'
                    : 'text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A]'
                }`}
              >
                <span className="inline-flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {badgeCount !== null && badgeCount > 0 && (
                  <span className="text-[11px] font-semibold tabular-nums text-[#64748B] shrink-0">
                    {badgeCount}
                  </span>
                )}
              </button>
            );
          })}

          <div className="my-2 border-t border-[#E2E8F0]" />

          <button
            type="button"
            onClick={() => onNavigate('orders')}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-[13px] font-medium text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-2.5">
              <Package className="w-4 h-4 shrink-0" />
              <span>Siparişlerim</span>
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-[#94A3B8]" />
          </button>
          <button
            type="button"
            onClick={() => onSelectCategory('Tümü')}
            className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-[13px] font-medium text-[#334155] hover:bg-[#F1F5F9] hover:text-[#0F172A] cursor-pointer text-left"
          >
            <span className="inline-flex items-center gap-2.5">
              <Heart className="w-4 h-4 shrink-0" />
              <span>Favorilerim</span>
            </span>
            <span className="text-[11px] font-semibold tabular-nums text-[#64748B]">
              {wishlistCount}
            </span>
          </button>
        </aside>

        {/* Right Active Section Panel */}
        <div className="min-w-0 space-y-5">
          {/* 1. OVERVIEW */}
          {section === 'overview' && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
                <button
                  type="button"
                  onClick={() => setSection('addresses')}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 text-left hover:border-[#EA580C] transition-colors cursor-pointer space-y-1"
                >
                  <MapPin className="w-4 h-4 text-[#EA580C]" />
                  <p className="font-display text-2xl font-bold tabular-nums text-[#0F172A] pt-1">
                    {addresses.length}
                  </p>
                  <p className="text-xs text-[#475569]">Kayıtlı Adres</p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('coupons')}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 text-left hover:border-[#EA580C] transition-colors cursor-pointer space-y-1"
                >
                  <TicketPercent className="w-4 h-4 text-[#EA580C]" />
                  <p className="font-display text-2xl font-bold tabular-nums text-[#0F172A] pt-1">
                    {liveCoupons.length}
                  </p>
                  <p className="text-xs text-[#475569]">Aktif Kupon</p>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectCategory('Tümü')}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 text-left hover:border-[#EA580C] transition-colors cursor-pointer space-y-1"
                >
                  <Heart className="w-4 h-4 text-[#EA580C]" />
                  <p className="font-display text-2xl font-bold tabular-nums text-[#0F172A] pt-1">
                    {wishlistCount}
                  </p>
                  <p className="text-xs text-[#475569]">Favori Ürün</p>
                </button>
                <button
                  type="button"
                  onClick={() => setSection('reviews')}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-4 text-left hover:border-[#EA580C] transition-colors cursor-pointer space-y-1"
                >
                  <Star className="w-4 h-4 text-[#EA580C]" />
                  <p className="font-display text-2xl font-bold tabular-nums text-[#0F172A] pt-1">
                    {myReviews.length}
                  </p>
                  <p className="text-xs text-[#475569]">Değerlendirmem</p>
                </button>
              </div>

              {/* Default Address Preview Card */}
              <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-[#0F172A]">
                      Varsayılan Teslimat Adresim
                    </h2>
                    <p className="text-xs text-[#475569]">
                      Sipariş oluştururken ödeme adımına otomatik aktarılır.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSection('addresses');
                      if (!defaultAddress) handleOpenNewAddress();
                    }}
                    className="btn-secondary px-3.5 py-2 text-xs"
                  >
                    {defaultAddress ? 'Adresleri Yönet' : 'Yeni Adres Ekle'}
                  </button>
                </div>

                {defaultAddress ? (
                  <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[#0F172A]">
                        {defaultAddress.label}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#EA580C] text-white text-[10px] font-semibold">
                        Varsayılan
                      </span>
                    </div>
                    <p className="text-xs font-medium text-[#0F172A]">
                      {defaultAddress.fullName}
                      {defaultAddress.phone ? ` · ${defaultAddress.phone}` : ''}
                    </p>
                    <p className="text-xs text-[#334155] leading-relaxed">
                      {defaultAddress.address}
                    </p>
                    <p className="text-xs text-[#475569]">
                      {defaultAddress.district ? `${defaultAddress.district}, ` : ''}
                      {defaultAddress.city}
                      {defaultAddress.postalCode ? ` · ${defaultAddress.postalCode}` : ''}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center space-y-2.5">
                    <p className="text-sm font-medium text-[#0F172A]">
                      Henüz kayıtlı adresiniz bulunmuyor
                    </p>
                    <p className="text-xs text-[#475569]">
                      Ev, iş veya hediye göndermek istediğiniz adresleri ekleyip varsayılanı
                      seçebilirsiniz.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSection('addresses');
                        handleOpenNewAddress();
                      }}
                      className="btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      İlk Adresimi Ekle
                    </button>
                  </div>
                )}
              </div>

              {/* Quick Hub Shortcuts */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 flex items-center justify-between gap-4 hover:border-[#CBD5E1] text-left cursor-pointer"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#0F172A]">Siparişlerim</p>
                    <p className="text-xs text-[#475569]">
                      Tüm sipariş durumlarınızı ve içeriklerini görüntüleyin.
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setSection('deals')}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 flex items-center justify-between gap-4 hover:border-[#CBD5E1] text-left cursor-pointer"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#0F172A]">Bana Özel Fırsatlar</p>
                    <p className="text-xs text-[#475569]">
                      Ücretsiz kargo ve seçili yöresel ürün avantajları.
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setSection('support')}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 flex items-center justify-between gap-4 hover:border-[#CBD5E1] text-left cursor-pointer"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#0F172A]">Soru & Taleplerim</p>
                    <p className="text-xs text-[#475569]">
                      Ürün, kargo veya sipariş sorularınızı bize iletin.
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => setSection('help')}
                  className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 flex items-center justify-between gap-4 hover:border-[#CBD5E1] text-left cursor-pointer"
                >
                  <div className="space-y-1">
                    <p className="text-sm font-semibold text-[#0F172A]">Müşteri Hizmetleri</p>
                    <p className="text-xs text-[#475569]">
                      Soğuk zincir, iade ve teslimat hakkında sık sorulanlar.
                    </p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-[#94A3B8] shrink-0" />
                </button>
              </div>
            </>
          )}

          {/* 2. MULTIPLE ADDRESSES */}
          {section === 'addresses' && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] pb-4">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                    Kayıtlı Adreslerim
                  </h2>
                  <p className="text-xs text-[#475569] mt-0.5">
                    Birden fazla adres ekleyebilir, varsayılan teslimat adresinizi seçebilirsiniz.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleOpenNewAddress}
                  className="btn-primary px-4 py-2 text-xs inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Yeni Adres Ekle
                </button>
              </div>

              {addrFormOpen && (
                <form
                  onSubmit={handleSaveAddress}
                  className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-4 sm:p-5 space-y-4"
                >
                  <h3 className="text-sm font-semibold text-[#0F172A]">
                    {editingAddrId ? 'Adresi Düzenle' : 'Yeni Adres Ekle'}
                  </h3>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1">
                        Adres Başlığı
                      </label>
                      <input
                        type="text"
                        required
                        value={addrForm.label}
                        onChange={(e) => setAddrForm({ ...addrForm, label: e.target.value })}
                        placeholder="Ev, İş, Yazlık..."
                        className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1">
                        Ad Soyad
                      </label>
                      <input
                        type="text"
                        required
                        value={addrForm.fullName}
                        onChange={(e) => setAddrForm({ ...addrForm, fullName: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1">
                        Telefon
                      </label>
                      <input
                        type="tel"
                        value={addrForm.phone}
                        onChange={(e) => setAddrForm({ ...addrForm, phone: e.target.value })}
                        placeholder="05XX XXX XX XX"
                        className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] font-mono focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1">Şehir</label>
                      <select
                        value={addrForm.city}
                        onChange={(e) => setAddrForm({ ...addrForm, city: e.target.value })}
                        className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                      >
                        {TURKEY_CITIES.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1">İlçe</label>
                      <input
                        type="text"
                        value={addrForm.district}
                        onChange={(e) => setAddrForm({ ...addrForm, district: e.target.value })}
                        placeholder="Örn: Kadıköy"
                        className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#0F172A] mb-1">
                        Posta Kodu
                      </label>
                      <input
                        type="text"
                        value={addrForm.postalCode}
                        onChange={(e) => setAddrForm({ ...addrForm, postalCode: e.target.value })}
                        placeholder="53000"
                        className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] font-mono focus:outline-none focus:border-[#EA580C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-[#0F172A] mb-1">
                      Açık Adres
                    </label>
                    <textarea
                      rows={3}
                      required
                      value={addrForm.address}
                      onChange={(e) => setAddrForm({ ...addrForm, address: e.target.value })}
                      placeholder="Mahalle, cadde, sokak, bina ve daire numarası"
                      className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] resize-none focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#0F172A] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addrForm.isDefault}
                      onChange={(e) => setAddrForm({ ...addrForm, isDefault: e.target.checked })}
                      className="rounded border-[#CBD5E1] accent-[#EA580C]"
                    />
                    <span>Bu adresi varsayılan teslimat adresi yap</span>
                  </label>

                  {addrError && <p className="text-xs text-[#8C2F2F]">{addrError}</p>}

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAddrFormOpen(false);
                        setEditingAddrId(null);
                      }}
                      className="btn-secondary px-4 py-2 text-xs"
                    >
                      İptal
                    </button>
                    <button type="submit" className="btn-primary px-5 py-2 text-xs">
                      Adresi Kaydet
                    </button>
                  </div>
                </form>
              )}

              {addresses.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-10 text-center space-y-2">
                  <MapPin className="w-7 h-7 text-[#94A3B8] mx-auto" />
                  <p className="text-sm font-semibold text-[#0F172A]">Kayıtlı adresiniz yok</p>
                  <p className="text-xs text-[#475569]">
                    “Yeni Adres Ekle” butonuna tıklayarak Ev, İş gibi birden fazla adres
                    ekleyebilirsiniz.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {addresses.map((addr) => (
                    <article
                      key={addr.id}
                      className={`rounded-xl border p-4 flex flex-col justify-between gap-4 transition-colors ${
                        addr.isDefault
                          ? 'border-[#EA580C] bg-[#FFF7ED]'
                          : 'border-[#E2E8F0] bg-[#F8FAFC]'
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-[#0F172A]">{addr.label}</h3>
                          {addr.isDefault ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EA580C] text-white text-[10px] font-semibold">
                              <Check className="w-3 h-3" />
                              Varsayılan
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSetDefaultAddress(addr.id)}
                              className="text-[11px] font-semibold text-[#EA580C] hover:underline cursor-pointer"
                            >
                              Varsayılan Yap
                            </button>
                          )}
                        </div>
                        <p className="text-xs font-medium text-[#0F172A]">
                          {addr.fullName}
                          {addr.phone ? ` · ${addr.phone}` : ''}
                        </p>
                        <p className="text-xs text-[#334155] leading-relaxed">{addr.address}</p>
                        <p className="text-xs text-[#475569]">
                          {addr.district ? `${addr.district}, ` : ''}
                          {addr.city}
                          {addr.postalCode ? ` · ${addr.postalCode}` : ''}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0]">
                        <button
                          type="button"
                          onClick={() => handleEditAddress(addr)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0F172A] hover:text-[#EA580C] cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          Düzenle
                        </button>

                        {confirmDeleteAddrId === addr.id ? (
                          <div className="flex items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => handleDeleteAddress(addr.id)}
                              className="font-semibold text-[#8C2F2F] hover:underline cursor-pointer"
                            >
                              Evet, Sil
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAddrId(null)}
                              className="text-[#475569] hover:text-[#0F172A] cursor-pointer"
                            >
                              Vazgeç
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteAddrId(addr.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#8C2F2F] hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Sil
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 3. USER PROFILE */}
          {section === 'profile' && (
            <form
              onSubmit={handleSaveProfile}
              className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-5"
            >
              <div className="border-b border-[#E2E8F0] pb-4">
                <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                  Kullanıcı Bilgilerim
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  İletişim ve hesap güvenlik bilgilerinizi buradan güncelleyebilirsiniz.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">Ad Soyad</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">Telefon</label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="05XX XXX XX XX"
                    className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] font-mono focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    E-posta Adresi
                  </label>
                  <input
                    type="email"
                    disabled
                    value={user.email || ''}
                    className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#F1F5F9] border border-[#E2E8F0] text-[#475569]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Giriş Yöntemi
                  </label>
                  <input
                    type="text"
                    disabled
                    value={providers}
                    className="w-full px-3 py-2.5 rounded-lg text-sm bg-[#F1F5F9] border border-[#E2E8F0] text-[#475569]"
                  />
                </div>
              </div>

              {profileFeedback && (
                <p className="text-xs text-[#EA580C] font-medium">{profileFeedback}</p>
              )}
              {profileError && <p className="text-xs text-[#8C2F2F]">{profileError}</p>}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="btn-primary px-6 py-2.5 text-sm inline-flex items-center gap-2"
                >
                  {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                  Bilgileri Kaydet
                </button>
                <button
                  type="button"
                  onClick={() => setSection('addresses')}
                  className="text-xs font-medium text-[#EA580C] hover:underline cursor-pointer"
                >
                  Teslimat adreslerimi düzenle →
                </button>
              </div>
            </form>
          )}

          {/* 4. PERSONAL DEALS */}
          {section === 'deals' && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-5">
              <div className="border-b border-[#E2E8F0] pb-4">
                <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                  Bana Özel Fırsatlar
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  Rize yöresel alışverişlerinizde yararlanabileceğiniz aktif kampanyalar.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="rounded-xl border border-[#FED7AA] bg-[#FFF7ED] p-5 space-y-3">
                  <span className="inline-block px-2.5 py-0.5 rounded bg-[#EA580C] text-white text-[10px] font-semibold">
                    Otomatik Avantaj
                  </span>
                  <h3 className="font-display text-base font-semibold text-[#0F172A]">
                    ₺{FREE_SHIPPING_THRESHOLD.toLocaleString('tr-TR')}+ Ücretsiz Kargo
                  </h3>
                  <p className="text-xs text-[#334155] leading-relaxed">
                    Sepet tutarınız ₺{FREE_SHIPPING_THRESHOLD.toLocaleString('tr-TR')} ve üzerine
                    ulaştığında standart kargo ücreti sıfırlanır.
                  </p>
                  <button
                    type="button"
                    onClick={() => onSelectCategory('Tümü')}
                    className="btn-primary px-4 py-2 text-xs"
                  >
                    Alışverişe Başla
                  </button>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 space-y-3">
                  <span className="inline-block px-2.5 py-0.5 rounded bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] text-[10px] font-semibold">
                    Soğuk Zincir
                  </span>
                  <h3 className="font-display text-base font-semibold text-[#0F172A]">
                    Mıhlama & Yayla Kahvaltısı
                  </h3>
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Yayık köy tereyağı ve kolot peynirleri buz akülü termal kutuda tazeliğini
                    koruyarak gönderilir.
                  </p>
                  <button
                    type="button"
                    onClick={() => onSelectCategory('Peynir & Tereyağı')}
                    className="btn-secondary px-4 py-2 text-xs"
                  >
                    Peynir & Tereyağına Git
                  </button>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 space-y-3">
                  <span className="inline-block px-2.5 py-0.5 rounded bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] text-[10px] font-semibold">
                    Yeni Hasat
                  </span>
                  <h3 className="font-display text-base font-semibold text-[#0F172A]">
                    İlk Hasat Rize Çayı Seçkisi
                  </h3>
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Mayıs sürgünü berrak demli çay çeşitleriyle kahvaltı ve akşam sohbetlerinize
                    tazelik katın.
                  </p>
                  <button
                    type="button"
                    onClick={() => onSelectCategory('Rize Çayı')}
                    className="btn-secondary px-4 py-2 text-xs"
                  >
                    Çayları İncele
                  </button>
                </div>

                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-5 space-y-3">
                  <span className="inline-block px-2.5 py-0.5 rounded bg-[#FFFFFF] border border-[#E2E8F0] text-[#0F172A] text-[10px] font-semibold">
                    Kişisel Öneri
                  </span>
                  <h3 className="font-display text-base font-semibold text-[#0F172A]">
                    Bütçenize Özel Hediye Sepeti
                  </h3>
                  <p className="text-xs text-[#475569] leading-relaxed">
                    Akıllı alışveriş danışmanımıza bütçenizi yazın, sizin için en uygun yöresel
                    sepeti oluşturalım.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('advisor')}
                    className="btn-secondary px-4 py-2 text-xs inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#EA580C]" />
                    Danışmana Sor
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 5. COUPONS */}
          {section === 'coupons' && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-5">
              <div className="border-b border-[#E2E8F0] pb-4">
                <h2 className="font-display text-xl font-semibold text-[#0F172A]">Kuponlarım</h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  Tanımlı kupon kodlarını kopyalayıp ilgili kategorilerde inceleme yapabilirsiniz.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {liveCoupons.map((coupon) => {
                  const copied = copiedCode === coupon.code;
                  return (
                    <article
                      key={coupon.id}
                      className="rounded-xl border border-dashed border-[#94A3B8] bg-[#F8FAFC] p-4 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-bold tracking-wider px-2.5 py-1 rounded-md bg-[#FFF7ED] border border-[#FED7AA] text-[#EA580C]">
                            {coupon.code}
                          </span>
                          <span className="text-[11px] text-[#64748B]">
                            Son: {coupon.expiresLabel}
                          </span>
                        </div>
                        <h3 className="text-sm font-semibold text-[#0F172A] pt-1">
                          {coupon.title}
                        </h3>
                        <p className="text-xs text-[#475569] leading-relaxed">
                          {coupon.description}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E2E8F0]">
                        <span className="text-[11px] font-medium text-[#475569]">
                          {coupon.minCart}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleCopyCoupon(coupon.code)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] hover:border-[#EA580C] hover:text-[#EA580C] cursor-pointer"
                          >
                            {copied ? (
                              <Check className="w-3.5 h-3.5 text-[#EA580C]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{copied ? 'Kopyalandı' : 'Kopyala'}</span>
                          </button>
                          {coupon.category && (
                            <button
                              type="button"
                              onClick={() => onSelectCategory(coupon.category!)}
                              className="text-xs font-medium text-[#EA580C] hover:underline cursor-pointer"
                            >
                              Ürünler
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. REVIEWS */}
          {section === 'reviews' && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] pb-4">
                <div>
                  <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                    Değerlendirmelerim
                  </h2>
                  <p className="text-xs text-[#475569] mt-0.5">
                    Ürün sayfalarında paylaştığınız tüm yorumlar burada listelenir.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectCategory('Tümü')}
                  className="btn-secondary px-4 py-2 text-xs"
                >
                  Ürünleri Gör
                </button>
              </div>

              {myReviews.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-10 text-center space-y-2.5">
                  <Star className="w-7 h-7 text-[#94A3B8] mx-auto" />
                  <p className="text-sm font-semibold text-[#0F172A]">
                    Henüz ürün değerlendirmeniz yok
                  </p>
                  <p className="text-xs text-[#475569]">
                    Bir ürünün sayfasındaki “Yorumlar” sekmesinden deneyiminizi paylaşabilirsiniz.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden">
                  {myReviews.map((review) => (
                    <article key={review.id} className="p-4 space-y-2 bg-[#FFFFFF]">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="text-sm font-semibold text-[#0F172A]">
                            {review.productTitle}
                          </p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <div className="flex items-center gap-0.5 text-[#EA580C]">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <Star
                                  key={star}
                                  className={`w-3.5 h-3.5 ${
                                    star <= review.rating ? 'fill-current' : 'text-[#CBD5E1]'
                                  }`}
                                />
                              ))}
                            </div>
                            <span className="text-[11px] text-[#64748B]">{review.dateLabel}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteReview(review.id)}
                          className="inline-flex items-center gap-1 text-xs text-[#8C2F2F] hover:underline cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Sil
                        </button>
                      </div>
                      <p className="text-xs sm:text-sm text-[#334155] leading-relaxed">
                        {review.comment}
                      </p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 7. SUPPORT & QUESTIONS */}
          {section === 'support' && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-6">
              <div className="border-b border-[#E2E8F0] pb-4">
                <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                  Soru & Taleplerim
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  Ürün içerikleri, soğuk zincir gönderim veya siparişleriniz hakkında talep
                  oluşturabilirsiniz.
                </p>
              </div>

              <form
                onSubmit={handleSubmitSupport}
                className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:p-5 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#0F172A] mb-1">
                      Kategori
                    </label>
                    <select
                      value={supportTopic}
                      onChange={(e) => setSupportTopic(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                    >
                      <option value="Sipariş Durumu">Sipariş Durumu</option>
                      <option value="Kargo & Soğuk Zincir">Kargo & Soğuk Zincir</option>
                      <option value="Ürün Bilgisi">Ürün Bilgisi</option>
                      <option value="İade & Değişim">İade & Değişim</option>
                      <option value="Diğer">Diğer</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#0F172A] mb-1">Konu</label>
                    <input
                      type="text"
                      required
                      value={supportSubject}
                      onChange={(e) => setSupportSubject(e.target.value)}
                      placeholder="Kısa başlık"
                      className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] focus:outline-none focus:border-[#EA580C]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#0F172A] mb-1">
                    Mesajınız
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={supportMessage}
                    onChange={(e) => setSupportMessage(e.target.value)}
                    placeholder="Sorunuzu veya talebinizi detaylı olarak yazın..."
                    className="w-full px-3 py-2 rounded-lg text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] resize-none focus:outline-none focus:border-[#EA580C]"
                  />
                </div>
                {supportError && <p className="text-xs text-[#8C2F2F]">{supportError}</p>}
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={supportSubmitting}
                    className="btn-primary px-5 py-2 text-xs inline-flex items-center gap-1.5"
                  >
                    {supportSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Talebi Gönder
                  </button>
                </div>
              </form>

              {supportRequests.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold text-[#0F172A]">Oluşturduğunuz Talepler</h3>
                  <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden">
                    {supportRequests.map((req) => (
                      <div key={req.id} className="p-4 bg-[#FFFFFF] space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-[#0F172A]">
                            {req.subject}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                              req.status === 'Yanıtlandı'
                                ? 'bg-[#DCFCE7] border-[#BBF7D0] text-[#166534]'
                                : req.status === 'Kapatıldı'
                                  ? 'bg-[#F1F5F9] border-[#E2E8F0] text-[#475569]'
                                  : 'bg-[#FFF7ED] border-[#FED7AA] text-[#EA580C]'
                            }`}
                          >
                            {req.status}
                          </span>
                        </div>
                        <p className="text-xs text-[#475569]">{req.message}</p>
                        {req.adminReply && (
                          <div className="rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2 text-xs space-y-0.5 mt-1">
                            <p className="font-semibold text-[#0F172A]">Destek Ekibi Yanıtı</p>
                            <p className="text-[#475569] leading-relaxed">{req.adminReply}</p>
                          </div>
                        )}
                        <p className="text-[11px] text-[#64748B]">
                          {req.topic} · {req.createdAt}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 8. CUSTOMER SERVICE / HELP */}
          {section === 'help' && (
            <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] p-5 sm:p-6 space-y-5">
              <div className="border-b border-[#E2E8F0] pb-4">
                <h2 className="font-display text-xl font-semibold text-[#0F172A]">
                  Müşteri Hizmetleri
                </h2>
                <p className="text-xs text-[#475569] mt-0.5">
                  En sık sorulan sorular ve hızlı destek seçenekleri.
                </p>
              </div>

              <div className="divide-y divide-[#E2E8F0] border border-[#E2E8F0] rounded-xl overflow-hidden">
                {HELP_FAQS.map((item, idx) => {
                  const open = openFaqIdx === idx;
                  return (
                    <div key={item.q} className="bg-[#FFFFFF]">
                      <button
                        type="button"
                        onClick={() => setOpenFaqIdx(open ? null : idx)}
                        aria-expanded={open}
                        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left text-sm font-medium text-[#0F172A] hover:bg-[#F8FAFC] cursor-pointer"
                      >
                        <span>{item.q}</span>
                        {open ? (
                          <ChevronUp className="w-4 h-4 text-[#64748B] shrink-0" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#64748B] shrink-0" />
                        )}
                      </button>
                      {open && (
                        <div className="px-4 pb-4 text-xs sm:text-sm text-[#475569] leading-relaxed">
                          {item.a}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2">
                  <p className="text-sm font-semibold text-[#0F172A]">Yazılı Talep Oluştur</p>
                  <p className="text-xs text-[#475569]">
                    Sipariş, teslimat veya ürünlerle ilgili sorularınızı doğrudan iletin.
                  </p>
                  <button
                    type="button"
                    onClick={() => setSection('support')}
                    className="btn-primary px-4 py-2 text-xs"
                  >
                    Soru & Taleplere Git
                  </button>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4 space-y-2">
                  <p className="text-sm font-semibold text-[#0F172A]">Ürün Seçimi Desteği</p>
                  <p className="text-xs text-[#475569]">
                    Mıhlama, kahvaltı veya hediye sepeti için anında danışmandan öneri alın.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate('advisor')}
                    className="btn-secondary px-4 py-2 text-xs"
                  >
                    Alışveriş Danışmanı
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
