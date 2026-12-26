import { useEffect, useState } from 'react';
import { Loader2, ShieldCheck, X } from 'lucide-react';
import {
  bootstrapAdminAccount,
  fetchAuthStatus,
  loginWithEmail,
  registerWithEmail,
  type AuthStatus,
} from '../lib/authClient';

interface AuthPanelProps {
  onSuccess?: (message: string) => void;
  onClose?: () => void;
  isModal?: boolean;
}

type AuthMode = 'login' | 'register' | 'setup-admin';

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'invalid-credential':
      return 'E-posta veya şifre hatalı. Lütfen bilgilerinizi kontrol edin.';
    case 'email-already-in-use':
      return 'Bu e-posta adresi ile kayıtlı bir hesap zaten var. Giriş yapmayı deneyin.';
    case 'reserved-admin-email':
      return 'Bu e-posta yönetici hesabı için ayrılmıştır. İlk yönetici kurulumunu veya giriş ekranını kullanın.';
    case 'weak-password':
      return err instanceof Error ? err.message : 'Şifreniz yeterince güçlü değil.';
    case 'invalid-email':
      return 'Lütfen geçerli bir e-posta adresi girin.';
    case 'too-many-requests':
      return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.';
    case 'postgres-unavailable':
      return 'PostgreSQL veritabanına bağlanılamıyor. Sunucu ve DATABASE_URL ayarlarını kontrol edin.';
    default:
      return err instanceof Error ? err.message : 'İşlem sırasında bir hata oluştu.';
  }
}

export function AuthPanel({ onSuccess, onClose, isModal = false }: AuthPanelProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    fetchAuthStatus()
      .then((status) => {
        if (!active) return;
        setAuthStatus(status);
        if (!status.adminClaimed && !status.envAdminConfigured) {
          setEmail((prev) => prev || status.primaryAdminEmailHint || '');
        }
      })
      .catch(() => {
        // Non-fatal: keep normal login/register visible
      });
    return () => {
      active = false;
    };
  }, []);

  const canSetupAdmin = Boolean(
    authStatus && !authStatus.adminClaimed && !authStatus.envAdminConfigured,
  );

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Lütfen e-posta adresinizi girin.');
      return;
    }

    const minPassLen = mode === 'setup-admin' ? 8 : 6;
    if (password.length < minPassLen) {
      setErrorMsg(`Şifre en az ${minPassLen} karakter olmalıdır.`);
      return;
    }

    if (mode === 'register' || mode === 'setup-admin') {
      if (fullName.trim().length < 2) {
        setErrorMsg('Lütfen ad soyad bilgisini girin.');
        return;
      }
      if (password !== passwordConfirm) {
        setErrorMsg('Girdiğiniz şifreler birbiriyle eşleşmiyor.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'setup-admin') {
        await bootstrapAdminAccount(fullName.trim(), cleanEmail, password);
        onSuccess?.('Yönetici hesabınız oluşturuldu ve giriş yapıldı.');
        onClose?.();
      } else if (mode === 'register') {
        await registerWithEmail(fullName.trim(), cleanEmail, password);
        onSuccess?.('Üyeliğiniz oluşturuldu ve giriş yapıldı.');
        onClose?.();
      } else {
        await loginWithEmail(cleanEmail, password);
        onSuccess?.('Hesabınıza giriş yapıldı.');
        onClose?.();
      }
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'admin-already-configured' || code === 'admin-already-claimed') {
        fetchAuthStatus()
          .then((status) => setAuthStatus(status))
          .catch(() => {});
        setMode('login');
      }
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(false);
    }
  }

  const panelBody = (
    <>
      {canSetupAdmin && (
        <div className="rounded-xl border border-[#EA580C]/30 bg-[#FFF7ED] p-3 text-xs text-[#0F172A] space-y-2">
          <div className="flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 text-[#EA580C] shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <p className="font-semibold">İlk Yönetici Kurulumu</p>
              <p className="text-[#475569]">
                Henüz bir yönetici şifresi belirlenmedi. Sunucunuza özel ilk yönetici hesabını hemen oluşturabilirsiniz.
              </p>
            </div>
          </div>
          {mode !== 'setup-admin' && (
            <button
              type="button"
              onClick={() => {
                setMode('setup-admin');
                setErrorMsg('');
                if (authStatus?.primaryAdminEmailHint) {
                  setEmail(authStatus.primaryAdminEmailHint);
                }
              }}
              className="w-full h-8 rounded-lg bg-[#EA580C] text-white font-semibold hover:opacity-92 transition-opacity cursor-pointer"
            >
              Yönetici Şifresi Belirle
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] text-xs font-medium">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setErrorMsg('');
          }}
          className={`py-2 rounded-lg cursor-pointer transition-all ${
            mode === 'login'
              ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs font-semibold'
              : 'text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          Giriş Yap
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setErrorMsg('');
          }}
          className={`py-2 rounded-lg cursor-pointer transition-all ${
            mode === 'register'
              ? 'bg-[#FFFFFF] text-[#0F172A] shadow-xs font-semibold'
              : 'text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          Üye Ol
        </button>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3">
        {(mode === 'register' || mode === 'setup-admin') && (
          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">Ad Soyad</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder={mode === 'setup-admin' ? 'Örn: Mağaza Yöneticisi' : 'Örn: Zeynep Demir'}
              className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-[#0F172A] mb-1">E-posta</label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ornek@posta.com"
            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#0F172A] mb-1">Şifre</label>
          <input
            type="password"
            required
            minLength={mode === 'setup-admin' ? 8 : 6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'setup-admin' ? 'En az 8 karakter' : 'En az 6 karakter'}
            className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
          />
        </div>

        {(mode === 'register' || mode === 'setup-admin') && (
          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">Şifre Tekrar</label>
            <input
              type="password"
              required
              minLength={mode === 'setup-admin' ? 8 : 6}
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              placeholder="Şifrenizi tekrar girin"
              className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
            />
          </div>
        )}

        {errorMsg && (
          <p className="text-xs text-[#8C2F2F] leading-relaxed bg-[#F8FAFC] border border-[#8C2F2F]/25 rounded-xl px-3 py-2">
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="btn-primary w-full h-10.5 text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {loading && <Loader2 className="w-4 h-4 animate-spin" />}
          {mode === 'login'
            ? 'Giriş Yap'
            : mode === 'setup-admin'
              ? 'Yönetici Hesabını Oluştur'
              : 'Hesap Oluştur'}
        </button>
      </form>
    </>
  );

  const heading =
    mode === 'login'
      ? 'Giriş Yap'
      : mode === 'setup-admin'
        ? 'İlk Yönetici Kurulumu'
        : 'Üye Ol';

  const subtitle =
    mode === 'login'
      ? 'Siparişlerinizi takip etmek ve yönetim paneline erişmek için sunucu hesabınızla giriş yapın.'
      : mode === 'setup-admin'
        ? 'Bu işlem yalnızca bir kez yapılır ve yönetici şifreniz sunucunuzda güvenli özet olarak saklanır.'
        : 'Rizeden.net üyeliği oluşturarak sepetlerinizi ve sipariş geçmişinizi kaydedin.';

  if (isModal) {
    return (
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl shadow-[0_24px_48px_-16px_rgba(15,23,42,0.28)] w-full max-w-[440px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-3.5 border-b border-[#E2E8F0]/80">
          <div className="space-y-1 min-w-0">
            <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A]">
              {heading}
            </h2>
            <p className="text-xs text-[#475569] leading-relaxed">{subtitle}</p>
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Kapat"
              className="shrink-0 -mr-1 -mt-1 w-9 h-9 rounded-lg flex items-center justify-center text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 py-4 space-y-3.5">
          {panelBody}
        </div>
      </div>
    );
  }

  return (
    <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl shadow-[0_24px_48px_-16px_rgba(15,23,42,0.22)] w-full max-w-[480px] p-6 md:p-7 space-y-4">
      <div className="space-y-1.5">
        <h2 className="font-display text-2xl font-semibold tracking-tight text-[#0F172A]">
          {heading}
        </h2>
        <p className="text-xs text-[#475569] leading-relaxed">{subtitle}</p>
      </div>
      {panelBody}
    </div>
  );
}

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  useEffect(() => {
    if (!open) return;

    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyPaddingRight = document.body.style.paddingRight;
    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.paddingRight = prevBodyPaddingRight;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/55 backdrop-blur-[2px] p-3 sm:p-4 overflow-hidden overscroll-none"
      role="dialog"
      aria-modal="true"
      aria-label="Üyelik ve Giriş"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[440px] max-h-full flex flex-col"
      >
        <AuthPanel isModal onClose={onClose} onSuccess={onSuccess} />
      </div>
    </div>
  );
}
