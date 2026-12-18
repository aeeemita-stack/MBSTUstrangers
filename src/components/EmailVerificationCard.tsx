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
    <div className="rounded-2xl border border-teal-400/25 bg-[#0d2224]/92 dark:bg-[#0f201e]/90 backdrop-blur-md p-4 sm:p-5 space-y-4 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-teal-400/15 border border-teal-400/25 text-teal-300 flex items-center justify-center shrink-0 mt-0.5">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-white">
            MBSTU Students Only
          </h2>
          <p className="mt-1 text-xs text-teal-100/80 leading-relaxed">
            Enter your @mbstu.ac.bd email to get a one-time code. No emails or personal
            data are collected or stored—this is only to verify you are an MBSTU student.
            Your chats stay 100% anonymous.
          </p>
          <p className="mt-1.5 text-[11px] text-teal-200/55 leading-snug">
            Tip: Check your Spam/Junk folder if the code doesn&apos;t arrive within a
            minute.
          </p>
        </div>
      </div>

      {!emailConfigured && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-950/45 px-3 py-2 text-xs text-amber-200">
          Email delivery isn&apos;t configured yet on this server. Add{' '}
          <span className="font-mono-num font-semibold">GMAIL_USER</span> and{' '}
          <span className="font-mono-num font-semibold">GMAIL_APP_PASS</span> in
          environment secrets to enable verification codes.
        </div>
      )}

      {step === 'email' ? (
        <form onSubmit={handleSendOtp} className="space-y-3" noValidate>
          <div className="relative">
            <Mail
              className="w-4 h-4 text-teal-300/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
              className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl border border-teal-400/30 bg-slate-900/50 backdrop-blur-md text-sm text-white placeholder:text-teal-200/45 focus:outline-none focus:ring-2 focus:ring-teal-400/70 focus:border-teal-400/60 disabled:opacity-60 [&:-webkit-autofill]:[box-shadow:0_0_0_1000px_#0c1f23_inset] [&:-webkit-autofill]:[-webkit-text-fill-color:#ffffff]"
            />
          </div>

          <button
            type="submit"
            disabled={busy || resendCooldown > 0 || !email.trim()}
            className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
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
              className="w-4 h-4 text-teal-300/75 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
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
              className="w-full min-h-[46px] pl-10 pr-3.5 py-2.5 rounded-xl border border-teal-400/30 bg-slate-900/50 backdrop-blur-md text-base font-mono-num tracking-[0.28em] text-center text-white placeholder:text-teal-200/45 placeholder:tracking-[0.28em] focus:outline-none focus:ring-2 focus:ring-teal-400/70 focus:border-teal-400/60 disabled:opacity-60"
            />
          </div>

          <button
            type="submit"
            disabled={busy || otp.length !== 6}
            className="w-full min-h-[46px] px-5 py-2.5 rounded-xl bg-teal-500 hover:bg-teal-400 text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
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
              className="text-slate-300 hover:text-teal-300 hover:underline"
            >
              Change email
            </button>

            <button
              type="button"
              disabled={busy || resendCooldown > 0}
              onClick={() => void handleSendOtp()}
              className="font-medium text-teal-300 hover:underline disabled:opacity-50 disabled:no-underline"
            >
              {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
            </button>
          </div>
        </form>
      )}

      {notice && !error && (
        <p className="text-xs text-emerald-300 font-medium">
          {notice}
        </p>
      )}

      {error && (
        <p role="alert" className="text-xs text-rose-300 font-medium">
          {error}
        </p>
      )}
    </div>
  );
}
