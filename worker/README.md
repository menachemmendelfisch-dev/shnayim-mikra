# שרת שליחת מייל מעוצב — שניים מקרא

Cloudflare Worker ששולח את מייל קישור ההתחברות בעיצוב של האתר (לוגו, צבעים, כפתור),
במקום התבנית המובנית של Firebase. השליחה דרך Resend.

האתר קורא ל־Worker רק אם `WORKER_URL` מוגדר ב־`N/index.html`; אחרת, וגם אם ה־Worker
נופל, האתר נופל חזרה לשליחה המובנית של Firebase — כך שההתחברות אף פעם לא נשברת.

**סודות לא נכנסים לצ'אט ולא ל־Git.** הם מוזנים רק ב־Cloudflare.

## צעדי התקנה (חד־פעמי)

### 1. חשבון Cloudflare (חינם)
1. הירשם ב־https://dash.cloudflare.com/sign-up
2. אין צורך בדומיין — ה־Worker יקבל כתובת `*.workers.dev`.

### 2. חשבון Resend (חינם, עד 3,000 מיילים בחודש)
1. הירשם ב־https://resend.com
2. API Keys ← Create API Key ← שם `shnayim-mikra` ← העתק את המפתח (מתחיל ב־`re_`).
3. בלי דומיין משלך, המייל יישלח מ־`onboarding@resend.dev` עם שם השולח "שניים מקרא".
   שים לב: בלי דומיין מאומת, Resend מאפשר לשלוח רק לכתובת המייל שאיתה נרשמת —
   לבדיקה זה מספיק, אבל למשתמשים אחרים צריך דומיין מאומת (ראה למטה).

### 3. מפתח חשבון שירות של Firebase
1. Firebase Console ← הפרויקט shnayim-mikra ← Configurações (גלגל שיניים) ←
   Configurações do projeto ← לשונית **Contas de serviço** (Service accounts).
2. **Gerar nova chave privada** (Generate new private key) ← אישור. יורד קובץ JSON.
3. שמור את הקובץ במקום בטוח. **לא לשלוח אותו בצ'אט ולא להעלות ל־Git.**

### 4. פריסת ה־Worker
מהמחשב, בתיקיית `worker/`:

```bash
npm install -g wrangler        # או: npx wrangler
wrangler login                 # פותח דפדפן לאישור Cloudflare
wrangler deploy
wrangler secret put RESEND_API_KEY
# הדבק את מפתח Resend כשמתבקש
wrangler secret put FIREBASE_SERVICE_ACCOUNT
# הדבק את כל תוכן קובץ ה־JSON של חשבון השירות כשמתבקש
```

אפשר גם בלי שורת פקודה: Cloudflare Dashboard ← Workers & Pages ← Create Worker ←
הדבק את `src/index.js` ← Deploy, ואז Settings ← Variables and Secrets ← הוסף את
שני הסודות ואת המשתנים מ־`wrangler.toml`.

בסוף הפריסה תקבל כתובת כמו:
`https://shnayim-mikra-mail.<החשבון-שלך>.workers.dev`

### 5. חיבור האתר
שלח לי את כתובת ה־Worker ואגדיר אותה ב־`WORKER_URL` באתר ואפרוס.
מאותו רגע מייל ההתחברות יישלח מעוצב דרך ה־Worker.

### 6. (בהמשך) דומיין משלך — לשליחה לכל המשתמשים
1. קנה דומיין (כ־10–15 דולר לשנה).
2. ב־Resend ← Domains ← Add Domain ← הוסף את רשומות ה־DNS (SPF/DKIM) שהם מציגים.
3. שנה ב־`wrangler.toml` את `FROM_EMAIL` ל־`שניים מקרא <noreply@הדומיין-שלך>` ופרוס שוב.
אז המייל יגיע מהדומיין שלך עם אימות מלא, וכמעט לא ייפול לספאם.

## הגנת שימוש לרעה
- CORS מוגבל ל־`https://shnayim-mikra.web.app` בלבד.
- בדיקת תקינות כתובת מייל.
- הגבלת קצב בסיסית בזיכרון: עד 10 בקשות לשעה מכתובת IP ועד 5 לשעה לאותו מייל.
  להגנה חזקה יותר אפשר להפעיל Rate Limiting rules ב־Cloudflare Dashboard.
