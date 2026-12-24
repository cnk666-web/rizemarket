import { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { Loader2, X } from 'lucide-react';
import { auth, facebookProvider, FIREBASE_PROJECT_ID, googleProvider } from '../lib/firebase';

interface AuthPanelProps {
  onSuccess?: (message: string) => void;
  onClose?: () => void;
  isModal?: boolean;
}

type AuthMode = 'login' | 'register' | 'reset';

function mapAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'E-posta veya şifre hatalı. Lütfen bilgilerinizi kontrol edin.';
    case 'auth/email-already-in-use':
      return 'Bu e-posta adresi ile kayıtlı bir hesap zaten var. Giriş yapmayı deneyin.';
    case 'auth/weak-password':
      return 'Şifreniz en az 6 karakter uzunluğunda olmalıdır.';
    case 'auth/invalid-email':
      return 'Lütfen geçerli bir e-posta adresi girin.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Giriş penceresi kapatıldı. Tekrar deneyebilirsiniz.';
    case 'auth/account-exists-with-different-credential':
      return 'Bu e-posta adresi farklı bir giriş yöntemiyle kayıtlı (ör. Google veya e-posta).';
    case 'auth/operation-not-allowed':
      return `Bu giriş yöntemi Firebase konsolunda henüz etkinleştirilmemiş. (${FIREBASE_PROJECT_ID} → Authentication → Sign-in method bölümünden açabilirsiniz.)`;
    case 'auth/too-many-requests':
      return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.';
    default:
      return err instanceof Error ? err.message : 'İşlem sırasında bir hata oluştu.';
  }
}

export function AuthPanel({ onSuccess, onClose, isModal = false }: AuthPanelProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [loading, setLoading] = useState<'email' | 'google' | 'facebook' | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  async function handleGoogle() {
    setErrorMsg('');
    setInfoMsg('');
    setLoading('google');
    try {
      await signInWithPopup(auth, googleProvider);
      onSuccess?.('Google hesabınızla giriş yapıldı.');
      onClose?.();
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(null);
    }
  }

  async function handleFacebook() {
    setErrorMsg('');
    setInfoMsg('');
    setLoading('facebook');
    try {
      await signInWithPopup(auth, facebookProvider);
      onSuccess?.('Facebook hesabınızla giriş yapıldı.');
      onClose?.();
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(null);
    }
  }

  async function handleEmailSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setErrorMsg('Lütfen e-posta adresinizi girin.');
      return;
    }

    if (mode === 'reset') {
      setLoading('email');
      try {
        await sendPasswordResetEmail(auth, cleanEmail);
        setInfoMsg('Şifre sıfırlama bağlantısı e-posta adresinize gönderildi.');
      } catch (err) {
        setErrorMsg(mapAuthError(err));
      } finally {
        setLoading(null);
      }
      return;
    }

    if (password.length < 6) {
      setErrorMsg('Şifre en az 6 karakter olmalıdır.');
      return;
    }

    if (mode === 'register') {
      if (fullName.trim().length < 2) {
        setErrorMsg('Lütfen ad soyad bilgisini girin.');
        return;
      }
      if (password !== passwordConfirm) {
        setErrorMsg('Girdiğiniz şifreler birbiriyle eşleşmiyor.');
        return;
      }
    }

    setLoading('email');
    try {
      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
        await updateProfile(cred.user, { displayName: fullName.trim().slice(0, 120) });
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // Non-fatal if verification mail cannot send immediately
        }
        onSuccess?.('Üyeliğiniz oluşturuldu. Lütfen e-posta adresinizi doğrulayın.');
        onClose?.();
      } else {
        await signInWithEmailAndPassword(auth, cleanEmail, password);
        onSuccess?.('Hesabınıza giriş yapıldı.');
        onClose?.();
      }
    } catch (err) {
      setErrorMsg(mapAuthError(err));
    } finally {
      setLoading(null);
    }
  }

  return (
    <div
      className={`bg-[#FFFFFF] border border-[#E2E8F0] w-full ${
        isModal ? 'max-w-[440px] relative' : 'max-w-[480px]'
      } p-6 md:p-8 space-y-6`}
    >
      {isModal && onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Kapat"
          className="absolute top-4 right-4 w-9 h-9 flex items-center justify-center text-[#475569] hover:text-[#0F172A] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      <div className="space-y-1.5 pr-8">
        <h2 className="font-display text-2xl font-medium text-[#0F172A]">
          {mode === 'login'
            ? 'Giriş Yap'
            : mode === 'register'
              ? 'Üye Ol'
              : 'Şifre Sıfırlama'}
        </h2>
        <p className="text-xs text-[#475569] leading-relaxed">
          {mode === 'login'
            ? 'Siparişlerinizi takip etmek ve kayıtlı adreslerinizle hızlı alışveriş yapmak için giriş yapın.'
            : mode === 'register'
              ? 'rizemarket.net üyeliği oluşturarak yöresel sepetlerinizi ve sipariş geçmişinizi kaydedin.'
              : 'Hesabınıza bağlı e-posta adresine şifre yenileme bağlantısı gönderelim.'}
        </p>
      </div>

      {/* Segmented Login / Register switcher */}
      {mode !== 'reset' && (
        <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F1F5F9] border border-[#E2E8F0] text-xs font-medium">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setErrorMsg('');
              setInfoMsg('');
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
              setInfoMsg('');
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
      )}

      {/* Social Providers: Google & Facebook */}
      {mode !== 'reset' && (
        <div className="space-y-2.5">
          <button
            type="button"
            disabled={loading !== null}
            onClick={handleGoogle}
            className="btn-secondary w-full py-2.5 px-4 text-xs flex items-center justify-center gap-2.5 disabled:opacity-60"
          >
            {loading === 'google' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
            )}
            Google ile {mode === 'register' ? 'Kayıt Ol' : 'Giriş Yap'}
          </button>

          <button
            type="button"
            disabled={loading !== null}
            onClick={handleFacebook}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-medium bg-[#1877F2] text-white border border-[#166FE5] shadow-[0_1px_2px_rgba(15,23,42,0.12),inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-[#166FE5] hover:-translate-y-px active:translate-y-0 active:scale-[0.985] transition-all flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-60"
          >
            {loading === 'facebook' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
              </svg>
            )}
            Facebook ile {mode === 'register' ? 'Kayıt Ol' : 'Giriş Yap'}
          </button>

          <div className="relative py-2 flex items-center">
            <div className="flex-1 border-t border-[#E2E8F0]" />
            <span className="px-3 text-[11px] text-[#64748B]">veya e-posta ile</span>
            <div className="flex-1 border-t border-[#E2E8F0]" />
          </div>
        </div>
      )}

      {/* Email / Password Form */}
      <form onSubmit={handleEmailSubmit} className="space-y-3.5">
        {mode === 'register' && (
          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">Ad Soyad</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Örn: Zeynep Demir"
              className="w-full px-3 py-2.5 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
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
            className="w-full px-3 py-2.5 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
          />
        </div>

        {mode !== 'reset' && (
          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">Şifre</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="En az 6 karakter"
              className="w-full px-3 py-2.5 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
        )}

        {mode === 'register' && (
          <div>
            <label className="block text-xs font-medium text-[#0F172A] mb-1">Şifre Tekrar</label>
            <input
              type="password"
              required
              minLength={6}
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
              placeholder="Şifrenizi tekrar girin"
              className="w-full px-3 py-2.5 text-sm bg-white border border-[#E2E8F0] focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
        )}

        {errorMsg && (
          <p className="text-xs text-[#8C2F2F] leading-relaxed bg-[#F8FAFC] border border-[#8C2F2F]/25 px-3 py-2">
            {errorMsg}
          </p>
        )}
        {infoMsg && (
          <p className="text-xs text-[#1D4ED8] leading-relaxed bg-[#F1F5F9] border border-[#E2E8F0] px-3 py-2">
            {infoMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={loading !== null}
          className="btn-primary w-full py-3 text-sm flex items-center justify-center gap-2"
        >
          {loading === 'email' && <Loader2 className="w-4 h-4 animate-spin" />}
          {mode === 'login'
            ? 'Giriş Yap'
            : mode === 'register'
              ? 'Hesap Oluştur'
              : 'Bağlantı Gönder'}
        </button>

        <div className="flex items-center justify-between pt-1 text-xs text-[#475569]">
          {mode === 'login' ? (
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setErrorMsg('');
                setInfoMsg('');
              }}
              className="underline underline-offset-2 hover:text-[#0F172A] cursor-pointer"
            >
              Şifremi unuttum
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg('');
                setInfoMsg('');
              }}
              className="underline underline-offset-2 hover:text-[#0F172A] cursor-pointer"
            >
              Giriş ekranına dön
            </button>
          )}
        </div>
      </form>
    </div>
  );
}

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AuthModal({ open, onClose, onSuccess }: AuthModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/50 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Üyelik ve Giriş"
      onClick={onClose}
    >
      <div onClick={(e) => e.stopPropagation()} className="w-full max-w-[440px]">
        <AuthPanel isModal onClose={onClose} onSuccess={onSuccess} />
      </div>
    </div>
  );
}
