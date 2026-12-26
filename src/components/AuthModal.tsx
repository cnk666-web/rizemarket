import { useEffect, useRef, useState } from 'react';
import {
  type AuthProvider,
  type ConfirmationResult,
  createUserWithEmailAndPassword,
  RecaptchaVerifier,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { Loader2, Mail, Smartphone, X } from 'lucide-react';
import {
  appleProvider,
  auth,
  facebookProvider,
  FIREBASE_PROJECT_ID,
  githubProvider,
  googleProvider,
  microsoftProvider,
  twitterProvider,
} from '../lib/firebase';

interface AuthPanelProps {
  onSuccess?: (message: string) => void;
  onClose?: () => void;
  isModal?: boolean;
}

type AuthMode = 'login' | 'register' | 'reset';
type CredentialTab = 'email' | 'phone';
type SocialProviderId = 'google' | 'apple' | 'facebook' | 'twitter' | 'microsoft' | 'github';
type LoadingTarget = SocialProviderId | 'email' | 'phone' | null;

const SOCIAL_PROVIDER_META: Record<
  SocialProviderId,
  { label: string; provider: AuthProvider; consoleLabel: string }
> = {
  google: { label: 'Google', provider: googleProvider, consoleLabel: 'Google' },
  apple: { label: 'Apple', provider: appleProvider, consoleLabel: 'Apple' },
  facebook: { label: 'Facebook', provider: facebookProvider, consoleLabel: 'Facebook' },
  twitter: { label: 'X', provider: twitterProvider, consoleLabel: 'Twitter / X' },
  microsoft: { label: 'Microsoft', provider: microsoftProvider, consoleLabel: 'Microsoft' },
  github: { label: 'GitHub', provider: githubProvider, consoleLabel: 'GitHub' },
};

function normalizeTurkishPhoneToE164(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s()-]/g, '');
  if (!cleaned) return null;
  if (cleaned.startsWith('+')) {
    return /^\+[1-9]\d{9,14}$/.test(cleaned) ? cleaned : null;
  }
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('5')) {
    return `+90${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('05')) {
    return `+90${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith('905')) {
    return `+${digits}`;
  }
  return null;
}

function mapAuthError(err: unknown, providerLabel?: string): string {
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
    case 'auth/invalid-phone-number':
      return 'Lütfen geçerli bir cep telefonu numarası girin (ör. +90 5XX XXX XX XX).';
    case 'auth/invalid-verification-code':
      return 'Doğrulama kodu hatalı. SMS ile gelen 6 haneli kodu tekrar kontrol edin.';
    case 'auth/code-expired':
      return 'Doğrulama kodunun süresi doldu. Yeni kod isteyebilirsiniz.';
    case 'auth/captcha-check-failed':
      return 'Güvenlik doğrulaması (reCAPTCHA) tamamlanamadı. Lütfen tekrar deneyin.';
    case 'auth/billing-not-enabled':
      return `SMS ile telefon girişi için Firebase projesinde (${FIREBASE_PROJECT_ID}) Blaze planı ve Phone sağlayıcısı etkin olmalıdır.`;
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Giriş penceresi kapatıldı. Tekrar deneyebilirsiniz.';
    case 'auth/popup-blocked':
      return 'Tarayıcı açılır pencereyi engelledi. Pop-up izni verip tekrar deneyin.';
    case 'auth/account-exists-with-different-credential':
      return 'Bu e-posta adresi farklı bir giriş yöntemiyle kayıtlı (ör. Google veya e-posta).';
    case 'auth/operation-not-allowed':
      return `${providerLabel ? `${providerLabel} girişi` : 'Bu giriş yöntemi'} Firebase konsolunda henüz etkinleştirilmemiş. (${FIREBASE_PROJECT_ID} → Authentication → Sign-in method bölümünden açabilirsiniz.)`;
    case 'auth/unauthorized-domain':
      return `Bu alan adı Firebase Authentication yetkili alan adları listesinde değil (${FIREBASE_PROJECT_ID} → Authentication → Settings → Authorized domains).`;
    case 'auth/too-many-requests':
      return 'Çok fazla deneme yapıldı. Lütfen biraz bekleyip tekrar deneyin.';
    default:
      return err instanceof Error ? err.message : 'İşlem sırasında bir hata oluştu.';
  }
}

export function AuthPanel({ onSuccess, onClose, isModal = false }: AuthPanelProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [credentialTab, setCredentialTab] = useState<CredentialTab>('email');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');

  const [phoneInput, setPhoneInput] = useState('');
  const [smsCode, setSmsCode] = useState('');
  const [smsConfirmation, setSmsConfirmation] = useState<ConfirmationResult | null>(null);
  const recaptchaContainerRef = useRef<HTMLDivElement | null>(null);
  const recaptchaVerifierRef = useRef<RecaptchaVerifier | null>(null);

  const [loading, setLoading] = useState<LoadingTarget>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    return () => {
      if (recaptchaVerifierRef.current) {
        try {
          recaptchaVerifierRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
        recaptchaVerifierRef.current = null;
      }
    };
  }, []);

  function resetRecaptcha() {
    if (recaptchaVerifierRef.current) {
      try {
        recaptchaVerifierRef.current.clear();
      } catch {
        // ignore clear errors
      }
      recaptchaVerifierRef.current = null;
    }
  }

  async function handleSocialSignIn(providerId: SocialProviderId) {
    const meta = SOCIAL_PROVIDER_META[providerId];
    setErrorMsg('');
    setInfoMsg('');
    setLoading(providerId);
    try {
      await signInWithPopup(auth, meta.provider);
      onSuccess?.(`${meta.label} hesabınızla giriş yapıldı.`);
      onClose?.();
    } catch (err) {
      setErrorMsg(mapAuthError(err, meta.consoleLabel));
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
        setErrorMsg(mapAuthError(err, 'E-posta/Şifre'));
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
      setErrorMsg(mapAuthError(err, 'E-posta/Şifre'));
    } finally {
      setLoading(null);
    }
  }

  async function handlePhoneSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    if (smsConfirmation) {
      const cleanCode = smsCode.trim();
      if (!/^\d{6}$/.test(cleanCode)) {
        setErrorMsg('Lütfen SMS ile gelen 6 haneli doğrulama kodunu girin.');
        return;
      }
      setLoading('phone');
      try {
        const cred = await smsConfirmation.confirm(cleanCode);
        if (mode === 'register' && fullName.trim().length >= 2) {
          try {
            await updateProfile(cred.user, { displayName: fullName.trim().slice(0, 120) });
          } catch {
            // Non-fatal profile update
          }
        }
        onSuccess?.('Telefon numaranızla giriş yapıldı.');
        onClose?.();
      } catch (err) {
        setErrorMsg(mapAuthError(err, 'Telefon (SMS)'));
      } finally {
        setLoading(null);
      }
      return;
    }

    const e164Phone = normalizeTurkishPhoneToE164(phoneInput);
    if (!e164Phone) {
      setErrorMsg('Geçerli bir cep telefonu numarası girin (ör. 05XX XXX XX XX veya +905XXXXXXXXX).');
      return;
    }

    if (!recaptchaContainerRef.current) {
      setErrorMsg('Güvenlik doğrulama alanı hazırlanamadı. Lütfen tekrar deneyin.');
      return;
    }

    setLoading('phone');
    try {
      resetRecaptcha();
      const verifier = new RecaptchaVerifier(auth, recaptchaContainerRef.current, {
        size: 'invisible',
      });
      recaptchaVerifierRef.current = verifier;
      const confirmation = await signInWithPhoneNumber(auth, e164Phone, verifier);
      setSmsConfirmation(confirmation);
      setSmsCode('');
      setInfoMsg(`${e164Phone} numarasına 6 haneli doğrulama kodu gönderildi.`);
    } catch (err) {
      resetRecaptcha();
      setErrorMsg(mapAuthError(err, 'Telefon (SMS)'));
    } finally {
      setLoading(null);
    }
  }

  const actionVerb = mode === 'register' ? 'Kayıt Ol' : 'Giriş Yap';

  const panelBody = (
    <>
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

      {/* All Native Social & OAuth Providers */}
      {mode !== 'reset' && (
        <div className="space-y-2">
          {/* Primary: Google (also covers YouTube / Gmail accounts) */}
          <button
            type="button"
            disabled={loading !== null}
            onClick={() => handleSocialSignIn('google')}
            className="btn-secondary w-full h-10 px-4 text-xs font-semibold flex items-center justify-center gap-2.5 disabled:opacity-60"
          >
            {loading === 'google' ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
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
            <span>Google ile {actionVerb}</span>
          </button>

          {/* Tier 2: Apple & Facebook */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => handleSocialSignIn('apple')}
              className="h-9.5 px-3 rounded-xl text-xs font-semibold bg-[#0F172A] text-[#FFFFFF] border border-[#0F172A] dark:bg-[#F5F5F5] dark:text-[#121212] dark:border-[#F5F5F5] hover:opacity-92 active:scale-[0.985] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 min-w-0"
            >
              {loading === 'apple' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current shrink-0" aria-hidden="true">
                  <path d="M17.05 20.28c-.98.95-2.05.88-3.08.4-1.09-.5-2.08-.48-3.24 0-1.44.62-2.2.44-3.06-.4C2.79 15.25 3.51 7.59 9.05 7.31c1.35.07 2.29.74 3.08.8 1.18-.24 2.31-.93 3.57-.84 1.51.12 2.65.72 3.4 1.8-3.12 1.87-2.38 5.98.48 7.13-.57 1.5-1.31 2.99-2.54 4.09zM12.03 7.25c-.15-2.23 1.66-4.07 3.74-4.25.29 2.58-2.34 4.5-3.74 4.25z" />
                </svg>
              )}
              <span className="truncate">Apple</span>
            </button>

            <button
              type="button"
              disabled={loading !== null}
              onClick={() => handleSocialSignIn('facebook')}
              className="h-9.5 px-3 rounded-xl text-xs font-semibold bg-[#1877F2] text-white border border-[#166FE5] hover:bg-[#166FE5] active:scale-[0.985] transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 min-w-0"
            >
              {loading === 'facebook' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current shrink-0" aria-hidden="true">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                </svg>
              )}
              <span className="truncate">Facebook</span>
            </button>
          </div>

          {/* Tier 3: X, Microsoft & GitHub */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={loading !== null}
              onClick={() => handleSocialSignIn('twitter')}
              title={`X ile ${actionVerb}`}
              className="btn-secondary h-9.5 px-2.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-60 min-w-0"
            >
              {loading === 'twitter' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-current shrink-0" aria-hidden="true">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
              )}
              <span className="truncate">X</span>
            </button>

            <button
              type="button"
              disabled={loading !== null}
              onClick={() => handleSocialSignIn('microsoft')}
              title={`Microsoft ile ${actionVerb}`}
              className="btn-secondary h-9.5 px-2.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-60 min-w-0"
            >
              {loading === 'microsoft' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                  <rect x="2" y="2" width="9.5" height="9.5" fill="#F25022" />
                  <rect x="12.5" y="2" width="9.5" height="9.5" fill="#7FBA00" />
                  <rect x="2" y="12.5" width="9.5" height="9.5" fill="#00A4EF" />
                  <rect x="12.5" y="12.5" width="9.5" height="9.5" fill="#FFB900" />
                </svg>
              )}
              <span className="truncate">Microsoft</span>
            </button>

            <button
              type="button"
              disabled={loading !== null}
              onClick={() => handleSocialSignIn('github')}
              title={`GitHub ile ${actionVerb}`}
              className="btn-secondary h-9.5 px-2.5 text-xs flex items-center justify-center gap-1.5 disabled:opacity-60 min-w-0"
            >
              {loading === 'github' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current shrink-0" aria-hidden="true">
                  <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
                </svg>
              )}
              <span className="truncate">GitHub</span>
            </button>
          </div>

          <div className="relative pt-1 pb-0.5 flex items-center">
            <div className="flex-1 border-t border-[#E2E8F0]" />
            <span className="px-3 text-[11px] text-[#64748B]">veya doğrudan devam et</span>
            <div className="flex-1 border-t border-[#E2E8F0]" />
          </div>

          {/* Email vs Phone (SMS) Method Switcher */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setCredentialTab('email');
                setErrorMsg('');
                setInfoMsg('');
              }}
              className={`h-9 px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                credentialTab === 'email'
                  ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C] font-semibold'
                  : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A] hover:border-[#CBD5E1]'
              }`}
            >
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span>E-posta</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCredentialTab('phone');
                setErrorMsg('');
                setInfoMsg('');
              }}
              className={`h-9 px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                credentialTab === 'phone'
                  ? 'border-[#EA580C] bg-[#FFF7ED] text-[#EA580C] font-semibold'
                  : 'border-[#E2E8F0] bg-[#FFFFFF] text-[#475569] hover:text-[#0F172A] hover:border-[#CBD5E1]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5 shrink-0" />
              <span>Telefon (SMS)</span>
            </button>
          </div>
        </div>
      )}

      {/* Email / Password Form (also used for password reset) */}
      {(mode === 'reset' || credentialTab === 'email') && (
        <form onSubmit={handleEmailSubmit} className="space-y-2.5">
          {mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">Ad Soyad</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Örn: Zeynep Demir"
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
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
              className="w-full px-3.5 py-2 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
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
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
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
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
              />
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-[#8C2F2F] leading-relaxed bg-[#F8FAFC] border border-[#8C2F2F]/25 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}
          {infoMsg && (
            <p className="text-xs text-[#EA580C] leading-relaxed bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl px-3 py-2">
              {infoMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={loading !== null}
            className="btn-primary w-full h-10.5 text-sm font-semibold flex items-center justify-center gap-2"
          >
            {loading === 'email' && <Loader2 className="w-4 h-4 animate-spin" />}
            {mode === 'login'
              ? 'Giriş Yap'
              : mode === 'register'
                ? 'Hesap Oluştur'
                : 'Bağlantı Gönder'}
          </button>

          <div className="flex items-center justify-between pt-0.5 text-xs text-[#475569]">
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
      )}

      {/* Phone (SMS OTP) Form */}
      {mode !== 'reset' && credentialTab === 'phone' && (
        <form onSubmit={handlePhoneSubmit} className="space-y-2.5">
          {mode === 'register' && !smsConfirmation && (
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Ad Soyad (İsteğe bağlı)
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Örn: Zeynep Demir"
                className="w-full px-3.5 py-2 rounded-xl text-sm bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
              />
            </div>
          )}

          {!smsConfirmation ? (
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                Cep Telefonu Numarası
              </label>
              <input
                type="tel"
                required
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="05XX XXX XX XX"
                className="w-full px-3.5 py-2 rounded-xl text-sm font-mono tabular-nums bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
              />
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-[#0F172A] mb-1">
                6 Haneli SMS Doğrulama Kodu
              </label>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={smsCode}
                onChange={(e) => setSmsCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••••"
                className="w-full px-3.5 py-2 rounded-xl text-base font-mono font-semibold tracking-[0.35em] text-center bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none focus:border-[#EA580C]"
              />
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-[#8C2F2F] leading-relaxed bg-[#F8FAFC] border border-[#8C2F2F]/25 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}
          {infoMsg && (
            <p className="text-xs text-[#EA580C] leading-relaxed bg-[#F1F5F9] border border-[#E2E8F0] rounded-xl px-3 py-2">
              {infoMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={loading !== null}
            className="btn-primary w-full h-10.5 text-sm font-semibold flex items-center justify-center gap-2"
          >
            {loading === 'phone' && <Loader2 className="w-4 h-4 animate-spin" />}
            {smsConfirmation ? 'Doğrula ve Devam Et' : 'SMS Kodu Gönder'}
          </button>

          {smsConfirmation && (
            <div className="flex items-center justify-between pt-0.5 text-xs text-[#475569]">
              <button
                type="button"
                onClick={() => {
                  setSmsConfirmation(null);
                  setSmsCode('');
                  setErrorMsg('');
                  setInfoMsg('');
                  resetRecaptcha();
                }}
                className="underline underline-offset-2 hover:text-[#0F172A] cursor-pointer"
              >
                Numarayı değiştir
              </button>
            </div>
          )}
        </form>
      )}

      {/* Invisible reCAPTCHA mount node for Firebase Phone Auth */}
      <div ref={recaptchaContainerRef} />
    </>
  );

  if (isModal) {
    return (
      <div className="bg-[#FFFFFF] border border-[#E2E8F0] rounded-2xl shadow-[0_24px_48px_-16px_rgba(15,23,42,0.28)] w-full max-w-[440px] max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden">
        {/* Anchored header so title & close button are always 100% visible */}
        <div className="shrink-0 flex items-start justify-between gap-3 px-5 sm:px-6 pt-5 pb-3.5 border-b border-[#E2E8F0]/80">
          <div className="space-y-1 min-w-0">
            <h2 className="font-display text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A]">
              {mode === 'login'
                ? 'Giriş Yap'
                : mode === 'register'
                  ? 'Üye Ol'
                  : 'Şifre Sıfırlama'}
            </h2>
            <p className="text-xs text-[#475569] leading-relaxed">
              {mode === 'login'
                ? 'Siparişlerinizi takip etmek ve hızlı alışveriş yapmak için giriş yapın.'
                : mode === 'register'
                  ? 'Rizeden.net üyeliği oluşturarak sepetlerinizi ve sipariş geçmişinizi kaydedin.'
                  : 'Hesabınıza bağlı e-posta adresine şifre yenileme bağlantısı gönderelim.'}
            </p>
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

        {/* Internally scrollable modal body */}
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
              ? 'Rizeden.net üyeliği oluşturarak yöresel sepetlerinizi ve sipariş geçmişinizi kaydedin.'
              : 'Hesabınıza bağlı e-posta adresine şifre yenileme bağlantısı gönderelim.'}
        </p>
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
