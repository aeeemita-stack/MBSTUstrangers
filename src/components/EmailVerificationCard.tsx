import { useEffect, useState } from 'react';
import { ArrowRight, CheckCircle2, KeyRound, Loader2, Mail, ShieldCheck } from 'lucide-react';

interface EmailVerificationCardProps {
  emailConfigured: boolean;
  onVerified: (token: string, expiresAt: number) => void;
}

const MBSTU_SUFFIX = '@mbstu.ac.bd';

export function EmailVerificationCard({
  emailConfigured,
  onVerified,
}: EmailVerificationCardProps) {
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setTimeout(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const normalizedEmail = email.trim().toLowerCase();
  const isValidEmail =
    normalizedEmail.endsWith(MBSTU_SUFFIX) &&
    /^[a-z0-9._%+-]+@mbstu\.ac\.bd$/.test(normalizedEmail);

  const handleSendOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);

    if (!isValidEmail) {
      setError('Please enter a valid @mbstu.ac.bd email address.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/send-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        retryAfterSeconds?: number;
      };

      if (!res.ok) {
        if (typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0) {
          setResendCooldown(Math.min(60, Math.ceil(data.retryAfterSeconds)));
        }
        setError(data.error || 'Could not send verification code. Please try again.');
        return;
      }

      setStep('otp');
      setOtp('');
      setResendCooldown(60);
      setNotice('6-digit code sent! Check your inbox (and spam folder).');
    } catch {
      setError('Network error while sending code. Please check your connection.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanOtp = otp.replace(/\D/g, '').slice(0, 6);
    if (cleanOtp.length !== 6) {
      setError('Enter the full 6-digit code from your email.');
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/verify-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ email: normalizedEmail, otp: cleanOtp }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        expiresAt?: number;
        error?: string;
      };

      if (!res.ok || !data.token) {
        setError(data.error || 'Invalid or expired verification code.');
        return;
      }

      // Clear sensitive input immediately from React state
      setEmail('');
      setOtp('');
      onVerified(
        data.token,
        typeof data.expiresAt === 'number'
          ? data.expiresAt
          : Date.now() + 14 * 24 * 60 * 60 * 1000
      );
    } catch {
      setError('Network error while verifying code. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rounded-2xl border border-teal-200/85 dark:border-teal-400/25 bg-teal-50/75 dark:bg-[#0f201e]/85 backdrop-blur-md p-4 sm:p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-teal-600/15 dark:bg-teal-400/15 border border-teal-500/25 text-teal-700 dark:text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Student Verification
          </h2>
          <p className="mt-1 text-xs text-slate-600 dark:text-teal-100/80 leading-relaxed">
            MBSTU students only. Your @mbstu.ac.bd email is only used once to send a code
            and is never stored—your chats stay 100% anonymous.
          </p>
        </div>
      </div>

      {!emailConfigured && (
        <div className="rounded-xl border border-amber-300/60 dark:border-amber-500/30 bg-amber-50/85 dark:bg-amber-950/35 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          Email delivery isn&apos;t configured yet on this server. Add{' '}
          <span className="font-mono-num font-semibold">EMAIL_API_KEY</span> in environment
          secrets to enable verification codes.
        </div>
      )}

      {step === 'email' ? (
        <form onSubmit={handleSendOtp} className="space-y-3" noValidate>
          <div className="relative">
            <Mail
              className="w-4 h-4 text-teal-600/80 dark:text-teal-300/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="you@mbstu.ac.bd"
              autoComplete="email"
              inputMode="email"
              disabled={busy}
              className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-teal-500/25 bg-white/95 dark:bg-[#071412]/80 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={busy || resendCooldown > 0 || !email.trim()}
            className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Sending code...</span>
              </>
            ) : resendCooldown > 0 ? (
              <span>Wait {resendCooldown}s to resend</span>
            ) : (
              <>
                <span>Send Verification Code</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtp} className="space-y-3" noValidate>
          <div className="relative">
            <KeyRound
              className="w-4 h-4 text-teal-600/80 dark:text-teal-300/70 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                if (error) setError(null);
              }}
              placeholder="000000"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              autoFocus
              disabled={busy}
              className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-teal-500/25 bg-white/95 dark:bg-[#071412]/80 text-base font-mono-num tracking-[0.28em] text-center text-slate-900 dark:text-slate-100 placeholder:text-slate-400 placeholder:tracking-[0.28em] focus:outline-none focus:ring-2 focus:ring-teal-500 disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={busy || otp.length !== 6}
            className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {busy ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                <span>Verify &amp; Enter</span>
              </>
            )}
          </button>

          <div className="flex items-center justify-between gap-2 text-xs pt-0.5">
            <button
              type="button"
              onClick={() => {
                setStep('email');
                setOtp('');
                setError(null);
                setNotice(null);
              }}
              className="text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300 hover:underline"
            >
              Change email
            </button>

            <button
              type="button"
              disabled={busy || resendCooldown > 0}
              onClick={() => void handleSendOtp()}
              className="font-medium text-teal-700 dark:text-teal-300 hover:underline disabled:opacity-50 disabled:no-underline"
            >
              {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
            </button>
          </div>
        </form>
      )}

      {notice && !error && (
        <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
          {notice}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-rose-700 dark:text-rose-300 font-medium">
          {error}
        </p>
      )}
    </div>
  );
}
