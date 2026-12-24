# سناریوی کامل ویدیوی معرفی و شرح فنی پروژه — SQL-Sniffer (`SEMI_PRESENT.md`)

> **هدف این فایل:** راهنمای گام‌به‌گام و موبه‌مو برای ضبط ویدیوی ارائه به استاد؛ شامل **متن آماده برای بیان جلوی دوربین**، **دستورهای دقیق ترمینال**، **مسیر کلیک در رابط وب**، **توضیح دقیق هر فایل کد**، و **تمام داده‌ها و نتایج عددی واقعی** (همگام با آخرین اجرای مدل در `2026-12-21T15:20:47Z`).
>
> **مدت زمان پیشنهادی ویدیو:** حدود **۱۵ تا ۲۵ دقیقه** (برای نسخه کوتاه‌تر می‌توانید بخش نمایش تک‌تک فایل‌های فرانت‌اند را سریع‌تر رد کنید).

---

## ۰. چک‌لیست آماده‌سازی قبل از ضبط

- **ترمینال ۱:** آماده در ریشه پروژه (`sql-sniffer/`).
- **ترمینال ۲:** آماده برای اجرای `traffic_simulator.py`، دستورهای `curl` و تست‌ها.
- **مرورگر:** یک پنجره باز با زوم مناسب (۱۰۰٪ یا ۱۱۰٪) روی `http://127.0.0.1:3000` و یک تب دوم برای `http://127.0.0.1:3000/docs`.
- **ویرایشگر کد (VS Code):** آماده برای نمایش سریع فایل‌های کلیدی (`ml/`، `backend/`، `frontend/src/`، `scripts/`).
- **فایل نمونه CSV برای دمو:** می‌توانید از فایل‌های آماده داخل پوشه `data/` استفاده کنید (مثل `data/external_webinject2026_sqli.csv` با ۹۹۹ ردیف یا `data/owasp_burp_sqli_dedup.csv` با ۳۸۶ ردیف).
- **پیش‌نیاز نصب‌شده:** Python 3.10+ و Node.js 18+ (`pip install -r requirements.txt` و `npm install`).

---

## ۱. مقدمه و معرفی کلان پروژه *(زمان پیشنهادی: ۱ دقیقه)*

**روی صفحه چه باشد:** اسلاید عنوان یا تب اول `Dashboard` پروژه `SQL-Sniffer`.

**متن پیشنهادی برای گفتن:**
> «سلام استاد، در این ویدیو پروژه **SQL-Sniffer** را معرفی و بررسی می‌کنم. SQL-Sniffer یک سامانه تشخیص نفوذ مبتنی بر یادگیری ماشین برای شناسایی حملات **SQL Injection** در سطح ورودی‌های HTTP است.
>
> پروژه فقط با **دو زبان** پیاده‌سازی شده است: بک‌اند و خط‌لوله یادگیری ماشین به‌طور کامل با **پایتون** (`FastAPI`، `SQLAlchemy`، `Pydantic`، `pandas`، `scikit-learn 1.2.1` و `cryptography`) و رابط کاربری تعاملی با **React 19 + TypeScript + Tailwind CSS + Recharts**.
>
> از نظر دامنه علمی، مدل ML یک طبقه‌بندی **دودویی** (`Suspicious` / `Normal`) انجام می‌دهد؛ یعنی ابتدا احتمال حمله بودن ورودی را تخمین می‌زند، و در صورت مشکوک بودن، نوع حمله (`UNION-based`، `Time-based`، `Error-based` و...) توسط **قواعد Regex پس از تشخیص** برچسب‌گذاری می‌شود. در ادامه پروژه را لوکال اجرا می‌کنم، با شبیه‌ساز ترافیک تست زنده می‌گیرم، APIها و رابط وب را نشان می‌دهم، کدها را خط‌به‌خط توضیح می‌دهم و در نهایت تمام آمار دیتاست‌ها و نتایج ارزیابی را اعلام می‌کنم.»

---

## ۲. راه‌اندازی لوکال پروژه روی لپ‌تاپ *(زمان پیشنهادی: ۲ دقیقه)*

**روی صفحه چه باشد:** ترمینال ۱ در ریشه پروژه.

### گام ۲.۱ — بررسی پیش‌نیازها و ساختار پوشه‌ها
```bash
python3 --version
node --version
npm --version
ls -la
```
**توضیح:** «در ریشه پروژه پوشه‌های `backend/` (سرور FastAPI)، `ml/` (موتور یادگیری ماشین و آرتیفکت‌های آموزش‌دیده)، `frontend/` (داشبورد React)، `data/` (دیتاست اصلی و بنچمارک‌های مستقل)، `scripts/` (شبیه‌ساز ترافیک)، `tests/` (۳۵ تست خودکار) و `docs/` قرار دارند.»

### گام ۲.۲ — نصب وابستگی‌ها (در صورت اجرای اولیه روی لپ‌تاپ خام)
```bash
pip install -r requirements.txt
npm install
```
*(اگر از قبل نصب شده‌اند فقط دستور را نشان دهید و توضیح دهید `backend/server.py` حتی در محیط‌های کانتینری خام پکیج‌های جاافتاده پایتون را به‌صورت خودکار نصب می‌کند.)*

### گام ۲.۳ — پیکربندی اختیاری `.env`
```bash
cp .env.example .env
cat .env.example
```
**توضیح:**
- `HOST` (پیش‌فرض `127.0.0.1`) و `PORT` (پیش‌فرض `3000`).
- `SQL_SNIFFER_SECRET_KEY`: کلید رمزنگاری Fernet برای رمز عبور SMTP (اگر خالی باشد به‌صورت خودکار در `runtime/.secret.key` با سطح دسترسی `0600` ساخته می‌شود).
- `ADMIN_TOKEN`: اگر مقدار بگیرد، مسیرهای نوشتنی/اسکن/تنظیمات/خروجی‌گیری با هدر Bearer قفل می‌شوند (با مقایسه زمان‌ثابت `hmac.compare_digest`). برای راحتی دمو معمولاً خالی می‌گذاریم تا احراز هویت خاموش باشد.

### گام ۲.۴ — اجرای پروژه (ساخت/فعال‌سازی خودکار `venv` + بیلد فرانت‌اند + راه‌اندازی سرور پایتون)
```bash
npm run dev
```
*(توضیح دهید که این اسکریپت در `package.json` ابتدا `vite build --config frontend/vite.config.ts` را اجرا می‌کند و سپس `node scripts/start_backend.mjs` را صدا می‌زند. این اسکریپت به‌صورت خودکار و کراس‌پلتفرم بررسی می‌کند: اگر پوشه `venv/` یا `.venv/` وجود داشته باشد فقط آن را فعال کرده و سرور را بالا می‌آورد؛ اگر وجود نداشته باشد، محیط `venv/` را می‌سازد، فعال می‌کند، وابستگی‌های `requirements.txt` (شامل `xgboost`) را نصب می‌کند و سپس `python -m backend.server` را اجرا می‌کند. برای تغییر مستقیم host/port:)*
```bash
# مثال تغییر host و port از طریق خط فرمان (بالاترین اولویت)
npm run dev -- --host 0.0.0.0 --port 8080
```
**توضیح:** «وقتی FastAPI بالا می‌آید، در رویداد `startup` ابتدا جداول SQLite را در `runtime/sql-sniffer.db` می‌سازد و همه ۵ مدل `.joblib` (به‌علاوه مدل پایه Regex) را **یک‌بار داخل حافظه** بارگذاری می‌کند تا در زمان پاسخ‌گویی هیچ سربار زیرپروسه‌ای نداشته باشیم.»

### گام ۲.۵ — تست سریع سلامت سرور
در ترمینال ۲:
```bash
curl http://127.0.0.1:3000/api/health
```
**خروجی مورد انتظار:** `"status":"ok"`، `"engine":"fastapi+sklearn"`، `"model_loaded":true`، `"storage":"sqlite+sqlalchemy"`.

---

## ۳. استفاده زنده از `traffic_simulator.py` *(زمان پیشنهادی: ۲.۵ دقیقه)*

**توضیح:** «برای اینکه بتوانیم ترافیک واقعی Apache/Nginx و اسکن‌های API را به‌صورت زنده شبیه‌سازی کنیم، اسکریپت `scripts/traffic_simulator.py` را فقط با کتابخانه استاندارد پایتون (بدون وابستگی خارجی) نوشته‌ام.»

### گام ۳.۱ — حالت ۱: تولید لاگ زنده برای پایشگر (`--mode log`)
1. در مرورگر بروید به تب **`Query Scan`** → بخش **`Access Log Monitor`**.
2. روی **`Start tail`** کلیک کنید تا پایشگر هر `0.5` ثانیه فایل `logs/access.log` را بخواند.
3. در ترمینال ۲ اجرا کنید:
```bash
python3 scripts/traffic_simulator.py --mode log --count 20 --interval 0.5 --attack-ratio 0.45
```
**چه چیزی نشان دهید:** در ترمینال خطوط `[NORMAL]` و `[ATTACK]` (شامل حملات `UNION SELECT`، `SLEEP(5)`، `UN/**/ION`، URL-encoded و `CHAR(...)` با `User-Agent` مثل `sqlmap/1.8.2#stable`) چاپ و به `logs/access.log` اضافه می‌شوند؛ هم‌زمان در رابط وب تعداد رویدادهای جدید بالا می‌رود.

### گام ۳.۲ — حالت ۲: ارسال مستقیم درخواست به API (`--mode api`)
```bash
python3 scripts/traffic_simulator.py --mode api --count 12 --interval 0.6 --attack-ratio 0.5
```
*(اگر `ADMIN_TOKEN` فعال بود، فلگ `--token YOUR_TOKEN` اضافه می‌شود.)*  
**توضیح:** «در این حالت شبیه‌ساز مستقیماً به `POST /api/scan` درخواست JSON می‌زند و همان لحظه `verdict`، درصد ریسک و `attack_type` را در ترمینال نشان می‌دهد.»

### گام ۳.۳ — حالت ۳: ترکیبی (`--mode both`)
```bash
python3 scripts/traffic_simulator.py --mode both --count 6 --interval 0.5
```
*(یا با `--count 0` به‌صورت مداوم تا زدن `Ctrl+C`.)*

---

## ۴. نمایش و تست APIهای موجود (همه ۲۸ مسیر `/api/*`) *(زمان پیشنهادی: ۳ دقیقه)*

### گام ۴.۱ — نمایش Swagger UI و ReDoc
- باز کردن `http://127.0.0.1:3000/docs` (تمام ۲۸ مسیر به‌صورت دسته‌بندی‌شده با اسکیماهای Pydantic).
- اشاره سریع به `http://127.0.0.1:3000/redoc`.
- تست مستقیم یک `POST /api/scan` داخل Swagger با دکمه **Try it out → Execute**.

### گام ۴.۲ — فهرست کامل ۲۸ مسیر API
| دسته | متد و مسیر | کاربرد |
|---|---|---|
| **System** | `GET /api/health` | وضعیت سرور، بارگذاری مدل، دیتابیس و مانیتور |
| | `GET /api/auth/status` | وضعیت فعال/غیرفعال بودن قفل `ADMIN_TOKEN` |
| | `POST /api/auth/verify` | بررسی صحت توکن ادمین |
| | `GET /api/model` | کل محتوای `metrics.json` (۵ مدل، CV، گروهی، شباهت، Ablation، OOD) |
| | `GET /api/settings/detection` | دریافت مدل و آستانه سراسری فعال |
| | `PUT /api/settings/detection` | ذخیره مدل و آستانه سراسری جدید |
| | `POST /api/reset` | پاک‌کردن **فقط** رویدادهای تشخیص |
| | `POST /api/system/clear-all` | پاک‌سازی سراسری (رویدادها، هشدارها، SMTP، توقف مانیتور و بازگشت پیش‌فرض) |
| **Detection** | `POST /api/scan` | اسکن تکی با XAI و مقایسه اختیاری ۵ مدل |
| | `POST /api/scan/batch` | اسکن دسته‌ای CSV (همراه با محاسبه اختیاری `TP/TN/FP/FN`) |
| | `GET /api/monitor/status` | وضعیت ترد پایشگر لاگ |
| | `POST /api/monitor/start` | شروع پایش زنده فایل لاگ |
| | `POST /api/monitor/stop` | توقف پایش زنده |
| | `POST /api/monitor/analyze` | تحلیل خطوط لاگ چسبانده‌شده با حذف تکراری بر اساس SQLite |
| **Events** | `GET /api/events` | لیست صفحه‌بندی‌شده و فیلترشده رویدادها |
| | `PATCH /api/events/{event_id}/review` | ثبت برچسب انسانی (`0` سالم، `1` مخرب، `null` بررسی‌نشده) |
| | `GET /api/events/export` | خروجی جریانی (streaming) CSV/JSON بدون سقف ردیف با تایم‌زون |
| | `GET /api/stats` | آمار KPI، نمودار ۲۴ ساعته، انواع حمله و ماتریس `TP/TN/FP/FN` |
| **Model Eval** | `GET /api/model/external-benchmarks` | فهرست ۶ دیتاست مستقل داخلی در `data/` |
| | `GET /api/model/external-benchmarks/results` | ماتریس آماده `5 مدل × 7 ردیف` از `external_benchmarks.json` |
| | `POST /api/model/evaluate-external` | ارزیابی جریانی NDJSON بدون سقف ردیف/حجم (با `bundled_id` یا آپلود CSV) |
| **Alerts** | `GET /api/alerts/settings` | دریافت تنظیمات SMTP و اعلان‌ها (رمز بدون افشا) |
| | `PUT /api/alerts/smtp` | ذخیره SMTP با رمزنگاری Fernet روی رمز عبور |
| | `PUT /api/alerts/notifications` | ذخیره قوانین اعلان، `cooldown` و `digest` |
| | `POST /api/alerts/test` | ارسال ایمیل آزمایشی |
| | `GET /api/alerts/history` | تاریخچه صفحه‌بندی‌شده ارسال ایمیل |
| | `DELETE /api/alerts/history` | پاک‌کردن تاریخچه ایمیل |
| | `POST /api/alerts/digest/flush` | ارسال فوری صف ایمیل‌های تجمیعی |

### گام ۴.۳ — تست عملی چند API کلیدی با `curl` در ترمینال ۲
```bash
# ۱) اسکن یک حمله مبهم‌سازی‌شده همراه با مقایسه هم‌زمان هر ۵ مدل
curl -s -X POST http://127.0.0.1:3000/api/scan \
  -H "Content-Type: application/json" \
  -d '{"query":"admin%27/**/UN/**/ION/**/SELECT/**/1,2--","compare":true}' | python3 -m json.tool

# ۲) دریافت آمار فیلترشده و بررسی‌شده (به تایم‌زون تهران دقت کنید)
curl -s "http://127.0.0.1:3000/api/stats?hours=24" | python3 -m json.tool | head -n 45

# ۳) دریافت صفحه اول رویدادها با فیلتر فقط مشکوک‌ها
curl -s "http://127.0.0.1:3000/api/events?verdict=Suspicious&page=1&page_size=5" | python3 -m json.tool | head -n 40

# ۴) برچسب‌گذاری انسانی یک رویداد (مثال id=1 به‌عنوان مخرب واقعی)
curl -s -X PATCH http://127.0.0.1:3000/api/events/1/review \
  -H "Content-Type: application/json" \
  -d '{"ground_truth":1}' | python3 -m json.tool

# ۵) خروجی جریانی CSV با تایم‌زون تهران و UTC
curl -s "http://127.0.0.1:3000/api/events/export?format=csv&tz=Asia/Tehran" | head -n 5
curl -s "http://127.0.0.1:3000/api/events/export?format=csv&tz=UTC" | head -n 5

# ۶) فهرست ۶ دیتاست داخلی خارجی و اجرای استریم NDJSON روی OWASP Burp (386 ردیف)
curl -s http://127.0.0.1:3000/api/model/external-benchmarks | python3 -m json.tool
curl -s -N -X POST "http://127.0.0.1:3000/api/model/evaluate-external?bundled_id=owasp_burp_sqli&model_id=logistic_regression&threshold=0.5&tz=Asia/Tehran" | tail -n 3
```
*(اگر `ADMIN_TOKEN` فعال بود، `-H "Authorization: Bearer YOUR_TOKEN"` را به درخواست‌های محافظت‌شده اضافه کنید.)*

---

## ۵. کار با برنامه در Web UI (تور موبه‌مو هر ۴ تب) *(زمان پیشنهادی: ۵ دقیقه)*

### تب ۱ — `Dashboard`
1. **نوار بالا (Header):**
   - انتخابگر **منطقه زمانی**: تغییر بین **`Tehran`** (پیش‌فرض، `+03:30`) و **`UTC`** — نشان دهید تمام ساعت‌های نمودارها، جدول رویدادها و فایل خروجی CSV/JSON بلافاصله تغییر می‌کنند (و عبارت مبهم `IRST` حذف شده است).
   - دکمه **`Clear All`** (فقط پنجره تأییدیه را باز کنید و `Cancel` بزنید تا داده‌ها پاک نشوند!): توضیح دهید که همه موارد تحت تأثیر را صریح فهرست می‌کند.
   - وضعیت سمت چپ پایین: `Backend online - Model ready`.
2. **کارت‌های KPI:**
   - نشان دهید `Model Accuracy` عمداً از داشبورد اصلی حذف شده و به‌جایش شمارنده‌های عملیاتی **Unreviewed** و **`TP / TN / FP / FN`** (بر اساس ترکیب برچسب انسانی/دیتاست با تشخیص ML) نمایش داده می‌شوند.
   - روی یکی از کارت‌ها (مثلاً `Unreviewed` یا `FP`) کلیک کنید تا جدول بلافاصله فیلتر شود.
3. **نمودارها:** `Threat Timeline` (۲۴ ساعت گذشته) و `Attack Types`.
4. **جدول `Recent Detection Events`:**
   - اعمال فیلترها (`search`، `verdict`، `review`، `attack_type`، `source`، `min_risk`، `hours`) و نشان دادن این که هم KPIها، هم نمودارها و هم Export هماهنگ عوض می‌شوند.
   - تغییر `page_size` و **وارد کردن مستقیم شماره صفحه** داخل کادر عددی صفحه‌بندی (مثلاً تایپ `2` و Enter).
   - باز کردن **پنجره جزئیات یک رویداد طولانی**: نشان دهید کادر متن خام و نرمال‌سازی‌شده از صفحه بیرون نمی‌زند و **بدون نوار اسکرول ظاهری** قابل اسکرول است.
   - تغییر برچسب انسانی در مودال (`Normal` / `Suspicious` / `Unreviewed`) و مشاهده آپدیت لحظه‌ای کارت‌های `TP/TN/FP/FN` و `Unreviewed`.
   - کلیک روی دکمه خروجی `csv` / `json` و نشان دادن فرمت ساعت تهران/UTC در فایل دانلودشده.

### تب ۲ — `Query Scan`
1. **اسکن تکی (`SQL Injection Detection`):**
   - تست یک نمونه مخرب ساده (`1' UNION SELECT username, password FROM users--`).
   - تست یک حمله مبهم‌سازی‌شده (`admin%27/**/OR/**/1%3D1--`) و نشان دادن پرچم‌های مبهم‌سازی و کادر **`Normalized input (used by model)`**.
   - تست یک ورودی سالم (`blue running shoes`) و بررسی امتیاز ریسک پایین.
   - توضیح بخش **`Detection Rationale (XAI - coef × x)`** (میله‌های قرمز = افزایش ریسک، سبز = کاهش ریسک).
   - فعال بودن تیک **`Compare all 5 models`** و نشان دادن جدول **`Live 5-Model Comparison (same query)`** (مقایسه زنده هر ۵ مدل همراه با `Verdict`، `Risk Score`، `Tag / Matched Rules` و `Latency`).
2. **اسکن دسته‌ای CSV (`Batch Scan`):**
   - آپلود `data/external_webinject2026_sqli.csv` (۹۹۹ ردیف) یا یک CSV برچسب‌دار کوچک.
   - نشان دادن **نوار پیشرفت زنده** با شمارش `TP/TN/FP/FN` و دکمه لغو (و اشاره به پشتیبانی از فایل‌های تا **۲۰۰٬۰۰۰ ردیف / ۱۰۰ مگابایت** با اعتبارسنجی قطعه‌ای ۴ MB).
3. **پایشگر و ورود لاگ (`Access Log Monitor`):**
   - نشان دادن بخش چسباندن خطوط لاگ (`Paste access log lines`) بدون سقف خط + حذف تکراری بر اساس SQLite.
   - روشن/خاموش کردن `Start tail` / `Stop tail` روی `logs/access.log`.

### تب ۳ — `Model Lab`
1. **تنظیمات سراسری (`Global Runtime Configuration`):**
   - توضیح دهید مدل پیش‌فرض (`Logistic Regression`) و آستانه (`0.50` یا دکمه سریع **`Best-F1: 0.40`**) از اینجا برای کل برنامه تنظیم می‌شوند.
2. **جدول مقایسه ۵ مدل** روی `6,162` کوئری دیده‌نشده (`LR`, `Random Forest`, `XGBoost`, `Complement NB`, `Regex Baseline`).
3. **اعتبارسنجی علمی ضد نشت:**
   - پنل **5-Fold Stratified CV**.
   - پنل **Group-Based Evaluation** (`GroupShuffleSplit` و `5-Fold GroupKFold` بر اساس `template_skeleton` با **`0` هم‌پوشانی گروه**).
   - پنل **Near-Duplicate & Template Leakage Audit** (هم‌پوشانی قالب `19.85%` و شباهت کسینوسی).
4. **منحنی‌ها و ابزارهای تحلیل:** `ROC Curve`، `Precision–Recall Curve`، **`Threshold Tuning`** (مقایسه `0.40` با `0.50` و `0.20`)، **`Normalization Ablation (140 cases)`**، **`Curated OOD Stress Benchmark (60 cases)`** و **`Dataset Bias Audit`** (گزارش شفاف وجود `SELECT` و `wp_` وردپرس در کلاس سالم!).
5. **بخش `External Dataset Testing (No Retraining)`:**
   - باز کردن منوی انتخاب **`Bundled external dataset`** و نشان دادن هر ۶ دیتاست آماده.
   - اجرای **`WebInject2026 + PayloadsAllTheThings (999)`** با `Logistic Regression` و نمایش نتیجه زنده: **`F1: 93.4%`**، **`TP: 311`**، **`TN: 644`**، **`FP: 16`**، **`FN: 28`** و زمان تهران!
   - اجرای یک دیتاست فقط-حمله مثل **`OWASP Burp Intruder (386)`** و نشان دادن `Recall: 87.0%` و علامت `—` برای معیارهای دوکلاسه (Precision/F1/FPR/ROC-AUC) + نمونه False Negativeها.
   - کلیک روی **`Download JSON report`**.
   - اسکرول به جدول **`Multi-Dataset External Benchmark Matrix (6 Frozen Models, t=0.50)`** و توضیح ردیف `Combined 5 New Datasets (47,101)` و علت خطای مثبت روی فرم‌های چندپارامتری CSIC.

### تب ۴ — `Alert`
1. **کارت `SMTP Configuration`:** نمایش فیلدهای هاست/پورت/رمزنگاری (`STARTTLS`/`SSL/TLS`/`None`) و توضیح این که رمز عبور با **Fernet** رمزنگاری شده (`enc::`) در SQLite ذخیره می‌شود.
2. **کارت `Email Notifications`:** توضیح فیلتر منابع (`scanner`, `csv-batch`, `log-import`, `log-monitor`)، اسلایدر حداقل ریسک (`50%–100%`)، **`Cooldown` ضداسپم**، **`Digest` تجمیعی** و دکمه `Set` (فقط در حالت dirty فعال می‌شود).
3. **کارت `Alert Delivery History`:** تاریخچه صفحه‌بندی‌شده با فیلتر `sent`/`failed`/`suppressed` و دکمه `Clear` با تأییدیه.

---

## ۶. نمایش کدها و توضیح دقیق وظیفه هر فایل *(زمان پیشنهادی: ۵ تا ۷ دقیقه)*

### الف) هسته یادگیری ماشین (`ml/`)
| فایل | توابع / کلاس‌های کلیدی | دقیقاً چه کاری انجام می‌دهد |
|---|---|---|
| `ml/normalize.py` | `normalize_query`, `analyze_obfuscation`, `has_unclosed_comment`, `is_high_noise_input`, `_collapse_inline_comment`, `_decode_hex_literal`, `_decode_char_func` | تا ۲ مرحله URL-decode، حذف انتخابی کامنت‌های درون‌خطی (اتصال `UN/**/ION` → `UNION` و `47/*noise*/19` → `4719` و حفظ فاصله بین توکن‌های مستقل)، عدم حذف کامنت باز `/*` تا انتهای رشته + پرچم‌های `unclosed_comment` و `high_noise`، دیکود hex و `CHAR(...)`، یکدست‌سازی فاصله و lowercase. |
| `ml/preprocess.py` | `load_dataset`, `analyze_dataset_bias`, `deduplicate_dataset`, `check_leakage`, `template_skeleton`, `compute_similarity_audit`, `build_tfidf_vectorizer`, `extract_structural_features` | خواندن CSV با pandas، ممیزی سوگیری وردپرس، حذف تکراری‌ها و برچسب‌های متناقض، بررسی `0` هم‌پوشانی بین train/test، ساخت اسکلت قالب (`<S>`, `<N>`) و ممیزی شباهت کسینوسی، ساخت `FeatureUnion` با **`97,399`** ویژگی TF-IDF (word `1–2` با `SQL_TOKEN_PATTERN` + `char_wb 3–5`, `min_df=2`) و **`24`** ویژگی ساختاری (شامل آنتروپی شانون، تعداد کوتیشن/عملگر/کامنت، `has_unclosed_comment` و `is_high_noise`). |
| `ml/hard_negatives.py` | `generate_benign_http_params` | تولید قطعی **`1,200`** پارامتر سالم عمومی HTTP (URL، قیمت، تاریخ، کد، تگ HTML، درصد-انکودینگ، لاگ) با `seed=1337` که **فقط به بخش‌های آموزش** اضافه می‌شوند و **`0`** هم‌پوشانی با `external_webinject2026_sqli.csv` دارند (برای کاهش وزن کاذب نشانه‌های منفرد `w:1`, `w:=`, `w:#`). |
| `ml/baseline_regex.py` | `RegexBaseline`, `tag_attack_type` | مدل پایه غیر-ML (قواعد کلاسیک WAF) برای مقایسه علمی، به‌علاوه تابع برچسب‌گذاری نوع حمله پس از تشخیص ML. |
| `ml/metrics.py` | `evaluate_predictions`, `threshold_sweep`, `confusion_counts`, `scores_from_cm` | محاسبه ماتریس درهم‌ریختگی، دقت، Precision، Recall، F1، FPR، ROC-AUC، PR-AUC، نمونه‌برداری منحنی‌ها برای UI و جاروب آستانه (`0.20` تا `0.95`). |
| `ml/obfuscation_set.py` | `OBFUSCATION_BENCHMARK`, `EXTERNAL_OOD_BENCHMARK` | بنچمارک ۱۴٠ موردی مطالعه Ablation (۵ نوع مبهم‌سازی × ۲۰ + ۴۰ سالم مرزی) و ۶۰ موردی استرس OOD. |
| `ml/train_model.py` | `_build_models`, `_eval_obfuscation`, `_write_thesis_tables`, `main` | خط‌لوله بازتولیدپذیر آموزش هر **۵ خانواده مدل** (`LR`, `CNB`, `Random Forest`, `XGBoost`, `Regex`)، اجرای 5-fold Stratified CV، `GroupShuffleSplit`، `5-fold GroupKFold`، ممیزی کسینوسی، Ablation و OOD، ذخیره مدل‌های `.joblib` در `ml/artifacts/models/` و نوشتن `metrics.json` و `thesis_tables.md`. |
| `ml/detect.py` | `_load_bundle`, `detect`, `detect_batch`, `compare_models`, `_explain_linear`, `_explain_rf`, `_explain_xgb_shap`, `_explain_xgb_csr_fast` | بارگذاری کش‌شده (`@lru_cache`) مدل‌ها، استنتاج تکی و برداری، مقایسه زنده ۵ مدل، XAI خطی (`coef × x`)، XAI ساختاری Random Forest (`feature_importances_ × |x|`) و XAI محلی دقیق **TreeSHAP** (`pred_contribs=True`) برای `XGBoost` (به‌همراه نسخة سریع gain-importance در اسکن دسته‌ای). |
| `ml/benchmark_external.py` | `_score_all_models`, `_evaluate_frame`, `main` | ارزیابی هر ۵ مدل منجمد بدون آموزش مجدد روی همه ۶ دیتاست خارجی + تجمیع `47,101` ردیف جدید و ذخیره `ml/artifacts/external_benchmarks.json`. |
| `ml/render_figures.py` | توابع رسم نمودار | بازتولید ۶ تصویر آفلاین PNG از `metrics.json` در `ml/artifacts/figures/`. |

> **نکته کلیدی درباره `XGBoost` (در صورت پرسش استاد):** «مدل **`XGBoost`** به‌صورت مستقیم (`xgboost-cpu` روی لینوکس/ویندوز و `xgboost` روی macOS) با `tree_method="hist"` روی همان **ماتریس خلوت TF-IDF** آموزش داده شده، فقط **`75.9 KB`** حجم دارد، روی داده داخلی `F1=99.40%` و روی **مجموع ۵ دیتاست خارجی جدید (`47,101` ردیف)** بهترین عملکرد کل را با **`F1=98.13%`** و فقط **`0.14%` FPR** به دست آورده است.»

### ب) بک‌اند ماژولار (`backend/`)
| فایل | مسئولیت دقیق |
|---|---|
| `backend/server.py` | اجرای Uvicorn با خواندن `.env`، فلگ‌های `--host`/`--port`، نصب خودکار پکیج‌های جاافتاده در کانتینر خام و کلاس `SafeH11Protocol` (حذف هدرهای `Upgrade` غیر-WebSocket برای جلوگیری از خطای `400` پشت پروکسی). |
| `backend/main.py` | ورودی سبک ۵۳ خطی FastAPI: وصل‌کردن ۵ روتر، `init_db` و `_load_bundle()` هنگام startup و سرو کردن SPA ساخته‌شده در `frontend/dist/`. |
| `backend/auth.py` | محافظ اختیاری `require_admin` با مقایسه زمان‌ثابت (`hmac.compare_digest`). |
| `backend/crypto.py` | مشتق‌سازی کلید و رمزنگاری/رمزگشایی **Fernet** برای رمز SMTP (پیشوند `enc::`). |
| `backend/models.py` | ۴ جدول SQLAlchemy ORM: `events`، `system_settings`، `alert_settings` و `alert_logs`. |
| `backend/database.py` | موتور SQLite با حالت **WAL**، تبدیل تایم‌زون (`Asia/Tehran` / `UTC`)، فیلترهای مشترک، صفحه‌بندی سمت سرور، خروجی جریانی CSV/JSON با keyset pagination و بدون سقف ردیف، و تابع `clear_all_data`. |
| `backend/csv_utils.py` | ابزار مشترک تشخیص ستون‌های CSV، پارس برچسب دودویی و محاسبه `TP/TN/FP/FN`. |
| `backend/log_monitor.py` | پارسر لاگ Apache/Nginx و کلاس تردمحور `LogMonitor` (بررسی هر `0.5s`، بدون سقف خط، `detect_batch` + درج دسته‌ای). |
| `backend/alerts.py` | ارسال ایمیل SMTP، زمان‌بندی **Cooldown** ضداسپم، صف **Digest** تجمیعی و ثبت تاریخچه ممیزی. |
| `backend/schemas.py` | مدل‌های اعتبارسنجی ورودی Pydantic و تولید خودکار OpenAPI. |
| `backend/routers/*.py` | ۵ روتر ماژولار: `system.py`، `detection.py`، `events.py`، `model_eval.py` (شامل اندپوینت استریمی NDJSON نامحدود `POST /api/model/evaluate-external` و ماتریس `GET /api/model/external-benchmarks/results`) و `alerts.py`. |

### پ) فرانت‌اند (`frontend/src/`)
| فایل / پوشه | مسئولیت دقیق |
|---|---|
| `App.tsx` | پوسته ۴ تبی، مدیریت polling، تایم‌زون، مودال بازگشایی `ADMIN_TOKEN` (فقط در حافظه JS، نه `localStorage`). |
| `lib/api.ts` | توابع `fetch` و خواننده استریم NDJSON (`evaluateExternalDatasetStream`). |
| `lib/csv.ts` | اعتبارسنجی قطعه‌ای ۴ MB فایل‌های CSV بزرگ و ابزارهای مشترک. |
| `lib/format.ts` و `lib/timezone.tsx` | قالب‌بندی واقعی تاریخ/ساعت بر اساس `Asia/Tehran` و `UTC`. |
| `components/Dashboard.tsx`، `KpiCards.tsx`، `ThreatTimeline.tsx`، `AttackTypes.tsx`، `LiveFeed.tsx` | داشبورد زنده، KPIها، فیلترهای مشترک، صفحه‌بندی با ورود مستقیم شماره صفحه، مودال جزئیات قابل اسکرول بدون نوار اسکرول و ثبت برچسب انسانی. |
| `components/Scanner.tsx` | اسکن تکی، نمایش متن نرمال‌سازی‌شده، نمودار XAI و جدول مقایسه زنده ۵ مدل. |
| `components/BatchAndLog.tsx` و `EvaluationProgress.tsx` | اسکن دسته‌ای CSV، پایشگر/ورود لاگ و نوار پیشرفت مشترک با `TP/TN/FP/FN` زنده. |
| `components/ModelPerformance.tsx` و `components/model/*` | `ModelConfigCard`، `EvaluationCharts`، `LeakageAndGroupPanels` و `ExternalDatasetPanel` (منوی انتخاب ۶ دیتاست داخلی + ماتریس ۷×۵). |
| `components/AlertTab.tsx` و `components/alerts/*` | `SmtpCard`، `NotificationsCard` و `AlertHistoryCard`. |

### ت) اسکریپت‌ها و تست‌های خودکار (`scripts/` و `tests/`)
- **`scripts/start_backend.mjs`:** لانچر کراس‌پلتفرم (`npm run dev` / `npm start`) برای ساخت/فعال‌سازی خودکار محیط `venv/` و نصب `requirements.txt` در ساخت اول.
- **`scripts/traffic_simulator.py`:** تولید ترافیک واقعی Apache/Nginx و HTTP روی `/api/scan`.
اجرای زنده در ترمینال ۲:
```bash
python3 -m unittest discover -s tests -v
```
- **`tests/test_ml.py`:** تست نرمال‌سازی (URL دوبل، کامنت درون‌خطی، hex/CHAR، `unclosed_comment` و `high_noise`)، حذف تکراری/تعارض، کشف نشت داده، وکتورسازی و ۲۴ ویژگی ساختاری، `test_hard_negatives_zero_external_overlap` و `test_live_five_model_comparison`.
- **`tests/test_api.py`:** تست سلامت، قفل `ADMIN_TOKEN`، اسکن و مقایسه ۵ مدل، برچسب‌گذاری و ماتریس `TP/TN/FP/FN`، تایم‌زون و استریم CSV/JSON، استریم خارجی NDJSON، رمزنگاری SMTP + Cooldown + Digest، صفحه‌بندی تاریخچه و `clear-all`.
- **نتیجه فعلی:** **`35/35` تست موفق** + تایپ‌چک TypeScript (`npm run lint`) و بیلد تولیدی (`npm run build`) سالم.

---

## ۷. تمام داده‌ها و نتایج عددی برای اعلام به استاد *(زمان پیشنهادی: ۳ دقیقه)*

### ۷.۱ موجودی دیتاست‌ها (`data/` — مجموع **`79,019` ردیف**، **`9.4 MB`**)

| فایل | ردیف | SQLi (`1`) | سالم (`0`) | هم‌پوشانی با آموزش | نقش و منبع |
|---|---:|---:|---:|---:|---|
| `Modified_SQL_Dataset.csv` | 30,919 | 11,382 | 19,537 | — | دیتاست اصلی آموزش/آزمون داخلی (پس از پاک‌سازی: **`30,809`** یکتا، `107` تکراری حذف، `2` متناقض کنار گذاشته شد؛ `24,647` آموزش + `6,162` آزمون دیده‌نشده با **`0`** هم‌پوشانی) |
| `ml/hard_negatives.py` *(تولیدی)* | 1,200 | 0 | 1,200 | **فقط در آموزش** | پارامترهای سالم سخت HTTP (`seed=1337`؛ **`0`** هم‌پوشانی با تست خارجی) |
| `external_webinject2026_sqli.csv` | 999 | 339 | 660 | `1` (`0.10%`) | `WebInject2026` (DOI: `10.5281/zenodo.24415915`, CC-BY-4.0) + `PayloadsAllTheThings` (MIT) |
| `http_params_dataset_dedup.csv` | 22,554 | 10,464 | 12,090 | **`0` (`0.00%`)** | `Morzeux/HttpParamsDataset` (فقط `sqli` + `norm`؛ بدون XSS/CMDi/path-traversal) |
| `web_attacks_csic_sqli_dedup.csv` | 12,957 | 1,494 | 11,463 | **`0` (`0.00%`)** | `shengqin/web-attacks` (شامل فرم‌های `normal` از CSIC 2010 + SQLi یکتا؛ بدون XSS) |
| `sqliv5_adversarial_dedup.csv` | 10,468 | 9,584 | 884 | **`0` (`0.00%`)** | `nidnogg/sqliv5-dataset` (حملات مبهم‌سازی‌شده **WAF-A-MoLE** + اختلاف با SQLiV3) |
| `sqlmap_and_waf_bypasses_dedup.csv` | 736 | 736 | 0 | **`0` (`0.00%`)** | فقط حمله: الگوهای XML رسمی `sqlmap` + دورزدن‌های `libinjection` + `FuzzDB` |
| `owasp_burp_sqli_dedup.csv` | 386 | 386 | 0 | **`0` (`0.00%`)** | فقط حمله: `mahabharat/OWASP` (درخواست‌های واقعی Burp Intruder روی `testphp.vulnweb.com`) |

> **جمع ۵ دیتاست جدید اضافه‌شده:** **`47,101` ردیف یکتا** (`22,664` SQLi / `24,437` سالم) با **هم‌پوشانی صفر** با دیتاست‌های قبلی و همدیگر.

### ۷.۲ نتایج روی مجموعه آزمون داخلی دیده‌نشده (`6,162` ردیف، `t=0.50`)

| مدل | Accuracy | Precision | Recall | F1 | FPR | ROC-AUC | PR-AUC | TP | TN | FP | FN | Latency (ms) | Size (KB) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **Logistic Regression** *(پیش‌فرض)* | **99.63%** | **99.73%** | 99.25% | 99.49% | **0.15%** | 99.83% | 99.82% | 2,244 | 3,895 | 6 | 17 | **2.68** | 632.1 |
| Random Forest | **99.71%** | 99.65% | **99.56%** | **99.60%** | 0.21% | **99.97%** | **99.97%** | 2,251 | 3,893 | 8 | 10 | 25.79 | 1,002.0 |
| **XGBoost** *(TF-IDF خلوت)* | 99.56% | **99.73%** | 99.07% | 99.40% | **0.15%** | 99.88% | 99.81% | 2,240 | 3,895 | 6 | 21 | 7.94 | **75.9** |
| Complement Naive Bayes | 93.90% | 86.18% | 99.29% | 92.27% | 9.23% | 99.81% | 99.75% | 2,245 | 3,541 | 360 | 16 | 4.07 | 1,658.7 |
| Regex Baseline *(غیر ML)* | 85.86% | 90.93% | 68.29% | 78.00% | 3.95% | 82.17% | 73.73% | 1,544 | 3,747 | 154 | 717 | 0.01 | 3.1 |

- **آستانه Best-F1 (LR):** `t = 0.40` (`F1 = 99.49%`, `Prec = 99.69%`, `Rec = 99.29%`, `FPR = 0.18%`, `FP = 7`, `FN = 16`).
- **آستانه High-Recall (LR):** `t = 0.20` (`Recall = 99.51%`, `F1 = 99.38%`, `FPR = 0.44%`, `FP = 17`, `FN = 11`).
- **اعتبارسنجی ۵-بخشی (Stratified CV) و گروهی (`25,358` قالب یکتا، `0` هم‌پوشانی گروه):**
  - `Logistic Regression`: 5-Fold CV F1 **`99.60 ± 0.01%`** | GSS F1 **`99.51%`** | 5-Fold GroupKFold F1 **`99.57 ± 0.15%`**
  - `Random Forest`: 5-Fold CV F1 **`99.60 ± 0.07%`** | GSS F1 **`99.58%`** | 5-Fold GroupKFold F1 **`99.35 ± 0.28%`**
  - `XGBoost`: 5-Fold CV F1 **`99.49 ± 0.02%`** | GSS F1 **`99.56%`** | 5-Fold GroupKFold F1 **`99.45 ± 0.14%`**
  - `Complement NB`: 5-Fold CV F1 **`92.35 ± 0.25%`** | GSS F1 **`94.13%`** | 5-Fold GroupKFold F1 **`91.97 ± 8.03%`**
- **ممیزی شباهت داخل مجموعه اصلی:** هم‌پوشانی قالب `19.85%` (`1,223 / 6,162`: مخرب `30.12%`، سالم `13.89%`)؛ میانگین بیشینه شباهت کسینوسی `0.6121`.

### ۷.۳ Ablation نرمال‌سازی (`140` نمونه) و استرس OOD (`60` نمونه)
- **Ablation (`Logistic Regression`):**
  - خام: Accuracy **`91.43%`** | Recall **`88.00%`** (`TP=88, FN=12, FP=0`) | `URL encoding`: **`45.0%`** (`9/20`)
  - نرمال‌سازی‌شده: Accuracy **`97.86%`** | Recall **`97.00%`** (`TP=97, FN=3, FP=0`) | `URL encoding`: **`95.0%`** (`19/20`) | `inline_comment`: `95.0%` (`19/20`) | `hex_char`: `100.0%` | `mixed_case`: `100.0%` | `whitespace`: `95.0%` | `benign`: `100.0%` (`40/40`).
- **بنچمارک استرس OOD (`60` نمونه دست‌چین):** **`XGBoost` و `Regex` `100.00%`** (`0.00%` FPR)، LR `98.33%`، RF `96.67%`، CNB `95.00%`.

### ۷.۴ آزمون مستقل خارجی (`WebInject2026`, `999` ردیف, `t=0.50`)
- **Logistic Regression:** `FP=16` (`FPR=2.42%`) | **`F1=93.39%`** (`TP=311, TN=644, FN=28, AUC=98.55%`).
- **XGBoost:** `FP=37` (`FPR=5.61%`) | `F1=90.54%` (`TP=311, TN=623, FN=28, AUC=97.82%`).
- **Random Forest:** `FP=47` (`FPR=7.12%`) | `F1=90.50%`.
- **Complement NB:** `FP=14` (`FPR=2.12%`) | `F1=89.34%`.
- **Regex Baseline:** `FP=74` (`FPR=11.21%`) | `F1=90.01%` (`Recall=99.71%`).

### ۷.۵ آزمون چنددیتاستی جدید (`47,101` ردیف یکتا، **`0.00%` هم‌پوشانی**، بدون آموزش مجدد، `t=0.50`)

| دیتاست | ردیف | LR | CNB | RF | XGBoost | Regex |
|---|---:|---:|---:|---:|---:|---:|
| **`HttpParamsDataset`** *(F1 / FPR)* | 22,554 | **99.95%** (`0.07%`) | 82.93% (`34.60%`) | 63.36% (`0.00%`) | **99.32%** (`0.06%`) | 85.83% (`0.00%`) |
| **`Web Attacks + CSIC 2010`** *(F1 / FPR)* | 12,957 | 60.53% (`12.86%`) | **94.27%** (`0.24%`) | 89.50% (`0.04%`) | **93.77%** (`0.14%`) | 88.99% (`0.47%`) |
| **`SQLiV5 Adversarial`** *(F1 / FPR)* | 10,468 | **99.53%** (`2.04%`) | 96.63% (`65.16%`) | 98.00% (`1.24%`) | 97.71% (`1.36%`) | 77.62% (`1.24%`) |
| **`sqlmap + libinjection + FuzzDB`** *(Recall)* | 736 | 99.59% (`FN=3`) | **99.73%** (`FN=2`) | 58.02% (`FN=309`) | 97.28% (`FN=20`) | 75.27% (`FN=182`) |
| **`OWASP Burp Intruder`** *(Recall)* | 386 | 87.05% (`FN=50`) | 85.75% (`FN=55`) | **90.67%** (`FN=36`) | 83.16% (`FN=65`) | 65.54% (`FN=133`) |
| **مجموع ۵ دیتاست جدید** *(F1 / FPR)* | **47,101** | 96.06% (`6.14%`) | 89.64% (`19.59%`) | 82.92% (`0.07%`) | **98.13%** (`0.14%`) | 82.63% (`0.27%`) |

### ۷.۶ گزارش صادقانه محدودیت‌ها و کارهای آینده (ارزش علمی بالا در ارائه!)
1. **برتری چشمگیر `XGBoost` در بنچمارک ترکیبی:** مدل `XGBoost` روی ماتریس خلوت TF-IDF در مجموع ۵ دیتاست جدید (`47,101` ردیف) بهترین **`F1 = 98.13%`** را با تنها **`35` خطای مثبت (`0.14%` FPR)** ثبت کرد — هم مشکل انفجار FP روی CSIC در مدل خطی LR (`1,474` مورد) را برطرف کرد و هم مشکل افت Recall روی `HttpParamsDataset` در Random Forest (`46.37%`) را!
2. **سوگیری دیتاست اصلی (`Bias Audit`):** در کلاس سالم `Modified_SQL_Dataset.csv`، `10,923` کوئری دارای `SELECT`، `215` مورد دارای `UNION SELECT` و `389` مورد دارای `wp_` (کوئری‌های سالم وردپرس) وجود دارد.
3. **علت اصلی خطای مثبت `Logistic Regression` روی ۵ دیتاست جدید:** **`98.3%`** از کل خطاهای مثبت LR (`1,474` از `1,500`) صرفاً روی رشته‌های فرم چندپارامتری `k=v&k=v` در **CSIC 2010** رخ داد.
4. **پروب‌های بسیار کوتاه fuzzing:** خطاهای منفی `OWASP Burp Intruder` بیشتر تک‌علامت‌هایی مثل `'^'`، `'&'` و `'%5c%22'` هستند.
5. **انتخاب آستانه `Best-F1`:** در حال حاضر روی test set محاسبه می‌شود؛ تفکیک یک `validation split` مستقل بهبود علمی بعدی خواهد بود.
6. **پیشنهاد گام بعدی:** تجزیه رشته‌های `k=v&k=v` به پارامترهای منفرد پیش از ورود به مدل + کالیبراسیون آستانه Random Forest.

---

## ۸. جمع‌بندی پایانی ویدیو *(زمان پیشنهادی: ۳۰ ثانیه)*

**متن پیشنهادی:**
> «در مجموع، **SQL-Sniffer** یک سامانه کامل، ماژولار و قابل بازتولید برای تشخیص حملات SQL Injection است که از نرمال‌سازی ضدمبهم‌سازی و XAI (از جمله TreeSHAP برای XGBoost) تا پایش زنده لاگ، هشدار ایمیلی رمزنگاری‌شده، رابط وب کامل با تایم‌زون تهران/UTC، راه‌اندازی خودکار `venv` با `npm run dev` و **مقایسه ۵ خانواده مجزای مدل روی ۶ دیتاست مستقل غیرتکراری (بیش از ۴۸ هزار ردیف آزمون خارجی با ۰٪ هم‌پوشانی)** را پوشش می‌دهد. تمام کدها، مستندات و ۳۵ تست خودکار پروژه آماده اجرا و بررسی هستند. سپاس از توجه شما استاد!»
