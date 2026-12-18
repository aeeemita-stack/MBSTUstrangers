import crypto from 'node:crypto';

export const ANON_JWT_TTL_SECONDS = 14 * 24 * 60 * 60; // 14 days
export const OTP_TTL_SECONDS = 5 * 60; // 5 minutes
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_SEND_COOLDOWN_SECONDS = 60; // max 1 per minute per email hash & IP hash
export const OTP_VERIFY_WINDOW_SECONDS = 5 * 60;
export const OTP_VERIFY_MAX_PER_IP = 12;
export const VERIFIED_COOKIE_NAME = 'mbstu_verified';

const MBSTU_EMAIL_RE = /^[a-z0-9._%+-]+@mbstu\.ac\.bd$/;

function base64UrlEncode(input: Buffer | string): string {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(input, 'utf8');
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): Buffer | null {
  if (!input || !/^[A-Za-z0-9_-]+$/.test(input)) return null;
  const padLen = (4 - (input.length % 4)) % 4;
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  try {
    return Buffer.from(normalized, 'base64');
  } catch {
    return null;
  }
}

/**
 * Validates and normalizes an @mbstu.ac.bd email address strictly.
 * Rejects subdomains, trailing suffixes, whitespace, and invalid characters.
 */
export function normalizeMbstuEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toLowerCase();
  if (trimmed.length < 14 || trimmed.length > 254) return null;
  if (!trimmed.endsWith('@mbstu.ac.bd')) return null;
  if (!MBSTU_EMAIL_RE.test(trimmed)) return null;
  return trimmed;
}

/**
 * One-way salted SHA-256 hash used only transiently for OTP and rate-limit keys.
 */
export function sha256Salted(value: string, salt: string): string {
  return crypto.createHash('sha256').update(`${value}${salt}`).digest('hex');
}

export function generateSixDigitOtp(): string {
  return crypto.randomInt(100000, 1000000).toString();
}

export function constantTimeEqualHex(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Signs a minimal anonymous HS256 JWT containing strictly `{ verified: true, iat, exp }`.
 * Never includes email, emailHash, IP address, or any personal identifier.
 */
export function signAnonymousJwt(secret: string, nowMs = Date.now()): {
  token: string;
  expiresAt: number;
} {
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + ANON_JWT_TTL_SECONDS;
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(JSON.stringify({ verified: true, iat, exp }));
  const signingInput = `${header}.${payload}`;
  const signature = base64UrlEncode(
    crypto.createHmac('sha256', secret).update(signingInput).digest()
  );
  return {
    token: `${signingInput}.${signature}`,
    expiresAt: exp * 1000,
  };
}

/**
 * Verifies an HS256 JWT signed by `signAnonymousJwt` and enforces `verified === true` and `exp`.
 */
export function verifyAnonymousJwt(
  token: unknown,
  secret: string,
  nowMs = Date.now()
): { valid: true; expiresAt: number } | { valid: false } {
  if (typeof token !== 'string' || token.length < 20 || token.length > 1024) {
    return { valid: false };
  }
  const parts = token.split('.');
  if (parts.length !== 3) return { valid: false };

  const [headerB64, payloadB64, sigB64] = parts;
  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = crypto.createHmac('sha256', secret).update(signingInput).digest();
  const actualSig = base64UrlDecode(sigB64);
  if (!actualSig || actualSig.length !== expectedSig.length) {
    return { valid: false };
  }
  if (!crypto.timingSafeEqual(actualSig, expectedSig)) {
    return { valid: false };
  }

  const headerBuf = base64UrlDecode(headerB64);
  const payloadBuf = base64UrlDecode(payloadB64);
  if (!headerBuf || !payloadBuf) return { valid: false };

  try {
    const header = JSON.parse(headerBuf.toString('utf8')) as { alg?: string };
    if (header.alg !== 'HS256') return { valid: false };

    const payload = JSON.parse(payloadBuf.toString('utf8')) as {
      verified?: unknown;
      exp?: unknown;
    };
    if (payload.verified !== true) return { valid: false };
    if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp)) {
      return { valid: false };
    }
    const nowSec = Math.floor(nowMs / 1000);
    if (payload.exp <= nowSec) return { valid: false };

    return { valid: true, expiresAt: payload.exp * 1000 };
  } catch {
    return { valid: false };
  }
}

export function parseCookieValue(
  cookieHeader: string | undefined,
  name: string
): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx === -1) continue;
    const key = pair.slice(0, eqIdx).trim();
    if (key === name) {
      const rawVal = pair.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

export function extractBearerToken(authHeader: string | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  if (!authHeader.toLowerCase().startsWith('bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token.length > 0 ? token : null;
}

export function buildVerifiedCookieHeader(token: string): string {
  return `${VERIFIED_COOKIE_NAME}=${encodeURIComponent(token)}; Max-Age=${ANON_JWT_TTL_SECONDS}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`;
}

function redactSensitiveText(
  raw: string,
  secrets: string[]
): string {
  let out = raw;
  for (const secret of secrets) {
    if (!secret) continue;
    const escaped = secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    out = out.replace(new RegExp(escaped, 'gi'), '[REDACTED]');
  }
  return out.length > 1000 ? `${out.slice(0, 1000)}...` : out;
}

export async function sendOtpEmailViaBrevo(params: {
  apiKey: string;
  senderEmail: string;
  to: string;
  otp: string;
}): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  const { apiKey, senderEmail, to, otp } = params;
  const textContent = [
    'Your MBSTU Stranger verification code is:',
    '',
    `    ${otp}`,
    '',
    'This code expires in 5 minutes.',
    'Your email address is used only once to send this code and is never stored.',
    'If you did not request this code, you can safely ignore this email.',
  ].join('\n');

  const htmlContent = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#071412;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f1f5f9;">
    <div style="max-width:420px;margin:0 auto;background:#0f201e;border:1px solid #1e4b45;border-radius:16px;padding:24px;text-align:center;">
      <div style="font-size:16px;font-weight:700;color:#2dd4bf;margin-bottom:8px;">MBSTU Stranger</div>
      <p style="font-size:14px;color:#cbd5e1;margin:0 0 18px;line-height:1.5;">
        Enter this 6-digit code to verify your student status:
      </p>
      <div style="font-size:32px;font-weight:700;letter-spacing:0.22em;color:#f8fafc;background:#071412;border:1px solid #2dd4bf;border-radius:12px;padding:14px 12px;margin:0 auto 18px;">
        ${otp}
      </div>
      <p style="font-size:12px;color:#94a3b8;margin:0;line-height:1.5;">
        Expires in 5 minutes. Your email is used once and is never stored—your chats stay 100% anonymous.
      </p>
    </div>
  </body>
</html>`;

  try {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'MBSTU Stranger', email: senderEmail },
        to: [{ email: to }],
        subject: 'Your MBSTU Stranger verification code',
        textContent,
        htmlContent,
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text().catch(() => '');
      const safeBody = redactSensitiveText(errorBody, [to, otp, apiKey]);
      console.error('Brevo OTP email failed:', {
        status: response.status,
        body: safeBody,
      });
      return {
        ok: false,
        status: 502,
        message: 'Could not send verification email right now. Please try again later.',
      };
    }

    return { ok: true };
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSensitiveText(rawMsg, [to, otp, apiKey]);
    console.error('Brevo OTP email request error:', safeMsg);
    return {
      ok: false,
      status: 502,
      message: 'Could not reach the email delivery service. Please try again shortly.',
    };
  }
}
