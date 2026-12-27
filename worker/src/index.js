// Shnayim Mikra — designed sign-in email sender (Cloudflare Worker + Resend).
//
// POST { "email": "user@example.com" }
//   1. Generates a Firebase email-link sign-in URL via Identity Toolkit
//      (accounts:sendOobCode with returnOobLink:true — Firebase does NOT send
//      its own email; we get the link back).
//   2. Sends a designed Hebrew HTML email with that link via Resend.
//
// Secrets (set with `wrangler secret put`, never commit):
//   FIREBASE_SERVICE_ACCOUNT  full JSON of a Firebase service-account key
//   RESEND_API_KEY            Resend API key
// Vars (wrangler.toml): FIREBASE_PROJECT_ID, SITE_URL, FROM_EMAIL

const ALLOWED_ORIGIN = 'https://shnayim-mikra.web.app';
const LOGO_URL = 'https://shnayim-mikra.web.app/%D7%9C%D7%95%D7%92%D7%95%20%D7%A9%D7%A0%D7%99%D7%9D%20%D7%9E%D7%A7%D7%A8%D7%90.png';

// Best-effort in-memory rate limit (per Worker isolate). For stronger limits
// enable Cloudflare Rate Limiting rules on the route in the dashboard.
const hits = new Map(); // key -> [timestamps]
function rateLimited(key, max, windowMs) {
  const now = Date.now();
  const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(key, arr);
  return arr.length > max;
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin',
  };
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

// ── Google service-account OAuth2 (JWT signed with WebCrypto) ──
let cachedToken = null; // { token, exp }

function b64url(data) {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : new Uint8Array(data);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '').replace(/\s+/g, '');
  const bin = atob(b64);
  const buf = new ArrayBuffer(bin.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < bin.length; i++) view[i] = bin.charCodeAt(i);
  return buf;
}

async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  if (cachedToken && cachedToken.exp > now + 60) return cachedToken.token;

  const header = { alg: 'RS256', typ: 'JWT' };
  const claim = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  };
  const unsigned = b64url(JSON.stringify(header)) + '.' + b64url(JSON.stringify(claim));
  const key = await crypto.subtle.importKey(
    'pkcs8', pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned));
  const jwt = unsigned + '.' + b64url(sig);

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) throw new Error('oauth token failed: ' + res.status);
  const data = await res.json();
  cachedToken = { token: data.access_token, exp: now + (data.expires_in || 3600) };
  return cachedToken.token;
}

async function generateSignInLink(env, email) {
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const token = await getAccessToken(sa);
  const projectId = env.FIREBASE_PROJECT_ID || sa.project_id;
  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:sendOobCode`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        requestType: 'EMAIL_SIGNIN',
        email,
        continueUrl: env.SITE_URL || 'https://shnayim-mikra.web.app/',
        canHandleCodeInApp: true,
        returnOobLink: true,
      }),
    });
  if (!res.ok) throw new Error('sendOobCode failed: ' + res.status + ' ' + (await res.text()).slice(0, 200));
  const data = await res.json();
  if (!data.oobLink) throw new Error('no oobLink in response');
  return data.oobLink;
}

// ── Designed Hebrew email ──
function emailHtml(link) {
  return `<!DOCTYPE html>
<html lang="he" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5efe0;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5efe0;padding:32px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#fffdf6;border:1px solid #e3d5a8;border-radius:20px;overflow:hidden;">
        <tr><td align="center" style="padding:32px 28px 8px;">
          <img src="${LOGO_URL}" alt="שניים מקרא" width="84" height="84" style="border-radius:18px;display:block;">
          <div style="font-size:24px;font-weight:800;color:#161314;margin-top:14px;">שניים מקרא ואחד תרגום</div>
          <div style="font-size:14px;color:#7a6a35;margin-top:4px;">לימוד שבועי של פרשת השבוע</div>
        </td></tr>
        <tr><td style="padding:18px 34px 6px;font-size:16px;line-height:1.75;color:#2b2620;text-align:right;">
          שלום,<br>
          קיבלנו בקשה להתחבר לאתר <strong>שניים מקרא</strong> עם כתובת המייל הזו, כדי לסנכרן את ההתקדמות וההגדרות בין המכשירים. לחצו על הכפתור כדי להתחבר — בלי סיסמה:
        </td></tr>
        <tr><td align="center" style="padding:20px 28px 8px;">
          <a href="${link}" style="display:inline-block;background:linear-gradient(135deg,#e6c65c,#c9a227);color:#161314;font-size:17px;font-weight:800;text-decoration:none;padding:15px 44px;border-radius:999px;">התחברות לאתר</a>
        </td></tr>
        <tr><td style="padding:14px 34px 6px;font-size:13.5px;line-height:1.75;color:#5c5344;text-align:right;">
          הקישור חד־פעמי ותקף לזמן מוגבל. אם הכפתור לא עובד, העתיקו את הכתובת הבאה לדפדפן:<br>
          <a href="${link}" style="color:#9a7b1e;word-break:break-all;font-size:12px;" dir="ltr">${link}</a>
        </td></tr>
        <tr><td style="padding:12px 34px 6px;">
          <div style="background:#faf3dd;border:1px dashed #c9a227;border-radius:14px;padding:14px 18px;font-size:13.5px;line-height:1.75;color:#5c5344;text-align:right;">
            <strong style="color:#161314;">מתחברים מהאפליקציה או ממכשיר בלי מייל?</strong><br>
            פתחו את האתר במכשיר שכבר מחובר ← הגדרות ← אזור אישי ← "ייצר קוד צימוד למכשיר נוסף", והזינו את הקוד בן 6 הספרות במכשיר השני.
          </div>
        </td></tr>
        <tr><td style="padding:16px 34px 30px;font-size:13px;line-height:1.7;color:#8a7d63;text-align:right;">
          אם לא ביקשתם להתחבר, אפשר להתעלם מהמייל הזה — החשבון שלכם בטוח.<br><br>
          בברכה,<br>צוות שניים מקרא<br>
          <a href="https://shnayim-mikra.web.app/" style="color:#9a7b1e;text-decoration:none;">shnayim-mikra.web.app</a>
        </td></tr>
      </table>
      <div style="font-size:11.5px;color:#a2946f;margin-top:16px;">שניים מקרא ואחד תרגום — קריאת פרשת השבוע פעמיים ותרגום אונקלוס פעם אחת</div>
    </td></tr>
  </table>
</body>
</html>`;
}

function emailText(link) {
  return [
    'שלום,',
    '',
    'קיבלנו בקשה להתחבר לאתר שניים מקרא עם כתובת המייל הזו, כדי לסנכרן את ההתקדמות וההגדרות בין המכשירים.',
    'לחצו על הקישור כדי להתחבר — בלי סיסמה:',
    link,
    '',
    'הקישור חד־פעמי ותקף לזמן מוגבל.',
    '',
    'מתחברים מהאפליקציה או ממכשיר בלי מייל? פתחו את האתר במכשיר שכבר מחובר, הגדרות, אזור אישי, "ייצר קוד צימוד למכשיר נוסף", והזינו את הקוד בן 6 הספרות במכשיר השני.',
    '',
    'אם לא ביקשתם להתחבר, אפשר להתעלם מהמייל הזה.',
    '',
    'בברכה,',
    'צוות שניים מקרא',
    'https://shnayim-mikra.web.app/',
  ].join('\n');
}

async function sendEmail(env, email, link) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Bearer ' + env.RESEND_API_KEY,
    },
    body: JSON.stringify({
      from: env.FROM_EMAIL || 'שניים מקרא <onboarding@resend.dev>',
      to: [email],
      subject: 'קישור התחברות לאתר שניים מקרא',
      html: emailHtml(link),
      text: emailText(link),
    }),
  });
  if (!res.ok) throw new Error('resend failed: ' + res.status + ' ' + (await res.text()).slice(0, 200));
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders() });
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405);

    const origin = request.headers.get('Origin') || '';
    if (origin !== ALLOWED_ORIGIN) return json({ ok: false, error: 'origin' }, 403);

    let email = '';
    try {
      const body = await request.json();
      email = String(body.email || '').trim().toLowerCase();
    } catch (e) { /* fall through to validation */ }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return json({ ok: false, error: 'email' }, 400);
    }

    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    if (rateLimited('ip:' + ip, 10, 60 * 60 * 1000) || rateLimited('em:' + email, 5, 60 * 60 * 1000)) {
      return json({ ok: false, error: 'rate' }, 429);
    }

    try {
      const link = await generateSignInLink(env, email);
      await sendEmail(env, email, link);
      return json({ ok: true });
    } catch (e) {
      console.error(e && e.message || e);
      return json({ ok: false, error: 'send' }, 502);
    }
  },
};
