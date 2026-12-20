# راهنمای جامع یادگیری و ارائه پروژه **SQL-Sniffer**

این فایل برای این نوشته شده که بتوانی پروژه **SQL-Sniffer** را از صفر تا صد، مثل یک مهندس مسلط، **بفهمی، توضیح بدهی و از آن دفاع کنی**. همه مفاهیم، فایل‌ها و اعداد این راهنما دقیقاً مطابق همین کدبیس هستند.

---

## فهرست مطالب

1. [نمای کلی و جریان داده (از ورودی تا نمایش)](#۱-نمای-کلی-و-جریان-داده)
2. [ساختار کامل پروژه و نقش هر فایل](#۲-ساختار-کامل-پروژه-و-نقش-هر-فایل)
3. [مفاهیمی که برای ارائه باید بلد باشی](#۳-مفاهیمی-که-برای-ارائه-باید-بلد-باشی)
   - [الف) امنیت وب و SQL Injection](#الف-امنیت-وب-و-sql-injection)
   - [ب) یادگیری ماشین و پردازش متن (ML / NLP)](#ب-یادگیری-ماشین-و-پردازش-متن-ml--nlp)
   - [پ) بک‌اند پایتون و دیتابیس](#پ-بک‌اند-پایتون-و-دیتابیس)
   - [ت) فرانت‌اند (React + TypeScript + Vite)](#ت-فرانت‌اند-react--typescript--vite)
   - [ث) تست، مهندسی و تصمیمات معماری](#ث-تست-مهندسی-و-تصمیمات-معماری)
4. [تقلب‌نامه اعداد کلیدی (Cheat Sheet)](#۴-تقلب‌نامه-اعداد-کلیدی)
5. [سوالات محتمل داور / استاد و پاسخ‌های کوتاه و دقیق](#۵-سوالات-محتمل-داور--استاد-و-پاسخ‌های-دقیق)
6. [پرامپت آماده برای آموزش کامل توسط هوش مصنوعی](#۶-پرامپت-آماده-برای-آموزش-توسط-هوش-مصنوعی)

---

## ۱. نمای کلی و جریان داده

**SQL-Sniffer** یک سامانه تشخیص نفوذ (IDS) برای شناسایی حملات **SQL Injection** است که از **بک‌اند ۱۰۰٪ پایتون** (`FastAPI` + `SQLAlchemy` + `scikit-learn`) و **داشبورد وب React/TypeScript** تشکیل شده است.

### مسیر کامل یک کوئری در سیستم (End-to-End Flow)

```text
ورودی کاربر (یکی از ۴ مسیر):
  1. اسکن تکی (Query Scan)         → POST /api/scan
  2. آپلود CSV (تا 200k ردیف)      → POST /api/scan/batch
  3. چسباندن لاگ (تا 100 خط)       → POST /api/monitor/analyze
  4. پایش زنده فایل لاگ (Thread)   → LogMonitor._poll_loop()
               │
               ▼
  [۱] خواندن تنظیمات سراسری از SQLite (system_settings)
      مدل فعال (default_model_id) + آستانه تصمیم (default_threshold)
               │
               ▼
  [۲] پیش‌پردازش و نرمال‌سازی (ml/normalize.py)
      • URL percent-decoding (تا ۲ مرحله)
      • حذف/فروپاشی کامنت‌های درون‌خطی (UN/**/ION → UNION)
      • رمزگشایی هگز (0x61646d696e → admin) و CHAR(...)
      • یکسان‌سازی فاصله‌ها و حروف کوچک
      • استخراج پرچم‌های مبهم‌سازی (analyze_obfuscation)
               │
               ▼
  [۳] استخراج ویژگی (ml/detect.py + vectorizer.joblib)
      • FeatureUnion: TF-IDF کلمه‌ای (1-2) + کاراکتری char_wb (3-5) → 92,285 ستون
      • به‌علاوه 22 ویژگی عددی ساختاری (فقط برای Random Forest)
               │
               ▼
  [۴] پیش‌بینی دودویی (Suspicious = 1 / Normal = 0)
      مقایسه احتمال خروجی مدل با threshold سراسری
               │
               ▼
  [۵] توضیح‌پذیری (XAI) + برچسب‌گذاری نوع حمله
      • مدل‌های خطی: بیشترین اثر coef_ * x
      • Random Forest: بیشترین اثر feature_importances_ * |x|
      • Regex Baseline: قواعد تطابق‌یافته
      • tag_attack_type(): برچسب‌گذاری نوع حمله با Regex (پس از تشخیص، نه ML چندکلاسه)
               │
               ▼
  [۶] ذخیره در SQLite WAL (جدول events) + بررسی قوانین هشدار (alerts.py)
      • اگر امتیاز ریسک >= min_risk و منبع مجاز باشد:
        – کنترل ضداسپم (Cooldown)
        – یا صف تجمیعی (Digest Timer)
        – ارسال ایمیل از طریق SMTP (رمزنگاری‌شده با Fernet)
        – ثبت نتیجه (sent / failed / suppressed) در جدول alert_logs
               │
               ▼
  [۷] نمایش زنده در داشبورد React (usePolling)
      • آمار و نمودارها از GET /api/stats (تجمیع SQL با فیلترهای مشترک)
      • جدول رویدادها از GET /api/events (صفحه‌بندی page / page_size)
      • خروجی CSV/JSON جریانی از GET /api/events/export
```

---

## ۲. ساختار کامل پروژه و نقش هر فایل

```text
sql-sniffer/
├── backend/              # کل بک‌اند پایتون (FastAPI + SQLAlchemy + امنیت + هشدار)
│   ├── server.py         # نقطه ورود Uvicorn؛ خواندن .env، فلگ‌های --host/--port،
│   │                     # نصب خودکار وابستگی‌ها و SafeH11Protocol برای پروکسی‌ها
│   ├── auth.py           # محافظ اختیاری ADMIN_TOKEN با مقایسه زمان‌ثابت (hmac.compare_digest)
│   ├── main.py           # تعریف تمام ۲۴ مسیر REST API، صفحه‌بندی، خروجی جریانی و سرو React SPA
│   ├── schemas.py        # مدل‌های Pydantic برای اعتبارسنجی ورودی‌ها و تولید مستندات /docs
│   ├── models.py         # جداول ORM در SQLAlchemy:
│   │                     # Event, SystemSettings, AlertSettings, AlertLog
│   ├── database.py       # موتور SQLite (حالت WAL + ایندکس‌ها)، آمار SQL، صفحه‌بندی و export جریانی
│   ├── crypto.py         # رمزنگاری احرازشده Fernet برای رمز عبور SMTP (پیشوند enc::)
│   ├── alerts.py         # ارسال ایمیل SMTP در پس‌زمینه، Cooldown، تایمر Digest و لاگ ممیزی
│   └── log_monitor.py    # پارسر لاگ Apache/Nginx و ترد پس‌زمینه دنبال‌کننده فایل (Tailer)
│
├── ml/                   # پایپ‌لاین یادگیری ماشین (scikit-learn)
│   ├── normalize.py      # نرمال‌سازی ضد مبهم‌سازی و تشخیص نشانه‌های obfuscation
│   ├── preprocess.py     # خواندن CSV، یکتاسازی، حذف برچسب متناقض، تقسیم 80/20 و تست نشت داده
│   ├── baseline_regex.py # مدل پایه غیر ML (WAF Regex) و تابع tag_attack_type()
│   ├── obfuscation_set.py# ۱۴۰ نمونه مبهم‌سازی (Ablation) و ۶۰ نمونه استرس OOD
│   ├── metrics.py        # محاسبه Accuracy/Precision/Recall/F1/FPR/ROC-AUC/PR-AUC و sweep آستانه
│   ├── train_model.py    # آموزش بازتولیدپذیر ۵ مدل و ذخیره .joblib + metrics.json
│   ├── detect.py         # استنتاج درون‌پروسه‌ای، detect_batch()، مقایسه ۵ مدل و تولید XAI
│   └── artifacts/        # فایل‌های آماده مدل‌ها (.joblib) و گزارش metrics.json
│
├── frontend/             # رابط کاربری وب (React 19 + TypeScript + Vite + Tailwind + Recharts)
│   ├── vite.config.ts    # تنظیمات Vite و تقسیم باندل‌ها (manualChunks: vendor / charts)
│   └── src/
│       ├── App.tsx       # پوسته ۴ تبی، مدیریت وضعیت فیلتر، polling و مودال قفل ADMIN_TOKEN
│       ├── types.ts      # تعریف تایپ‌ها و اینترفیس‌های TypeScript مشترک با API
│       ├── index.css     # تنظیمات Tailwind و استایل سفارشی اسلایدرهای بدون بوردر
│       ├── lib/
│       │   ├── api.ts        # توابع fetch تایپ‌شده، نگهداری ADMIN_TOKEN فقط در حافظه JS
│       │   ├── format.ts     # قالب‌بندی اعداد، زمان نسبی/مطلق و برش متن
│       │   └── usePolling.ts # هوک polling ایمن با AbortController
│       └── components/
│           ├── Navbar.tsx           # هدر، تب‌ها، وضعیت سرور، دکمه سراسری Clear All و Lock/Unlock
│           ├── KpiCards.tsx         # کارت‌های آماری بالای داشبورد
│           ├── ThreatTimeline.tsx   # نمودار خط زمانی ۲۴ ساعته (Recharts)
│           ├── AttackTypes.tsx      # نمودار توزیع انواع حمله
│           ├── LiveFeed.tsx         # جدول رویدادها + فیلترها + صفحه‌بندی + Export + Reset
│           ├── Scanner.tsx          # فرم اسکن تکی + نتیجه XAI + مقایسه ۵ مدل
│           ├── BatchAndLog.tsx      # آپلود CSV قطعه‌ای (4MB slice) + پایشگر و ورود لاگ
│           ├── ModelPerformance.tsx # آزمایشگاه مدل (تنظیم سراسری، نمودارهای ROC/PR، Ablation، OOD)
│           ├── AlertTab.tsx         # SMTP، قوانین اعلان (Cooldown/Digest/Set) و تاریخچه صفحه‌بندی‌شده
│           ├── Footer.tsx           # پاورقی برنامه
│           └── ui.tsx               # کامپوننت‌های پایه (Card، Badge، Skeleton، ConfirmModal)
│
├── data/                 # دیتاست خام Modified_SQL_Dataset.csv
├── tests/                # ۲۹ تست خودکار (test_ml.py و test_api.py)
├── docs/                 # مستندات فنی (API.md, ARCHITECTURE.md, MODEL.md, DATASET.md)
├── .env.example          # الگوی متغیرهای محیطی (HOST, PORT, SQL_SNIFFER_SECRET_KEY, ADMIN_TOKEN)
├── requirements.txt      # وابستگی‌های پایتون با نسخه دقیق
├── package.json          # اسکریپت‌های بیلد فرانت‌اند و میانبر اجرای سرور پایتون
├── README.md / README.fa.md
└── LEARN.md              # همین راهنما
```

---

## ۳. مفاهیمی که برای ارائه باید بلد باشی

هر بخش را به ترتیب اولویت بررسی کن و تیک بزن.

### الف) امنیت وب و SQL Injection
- [ ] **مفهوم SQL Injection (SQLi):** چرا ترکیب مستقیم ورودی کاربر با رشته کوئری خطرناک است؟ (تفاوت `data` و `code`)
- [ ] **انواع رایج حملات SQLi (که در `ml/baseline_regex.py` برچسب‌گذاری می‌شوند):**
  - `UNION-based`، `Boolean-based / Tautology` (`' OR '1'='1'--`)، `Stacked Queries` (`; DROP TABLE ...`)، `Time-based Blind` (`SLEEP`, `WAITFOR DELAY`, `pg_sleep`)، `Error-based` (`EXTRACTVALUE`, `UPDATEXML`)، `Comment Injection` (`--`, `#`, `/*`)
- [ ] **تکنیک‌های مبهم‌سازی (Evasion / Obfuscation):**
  - URL Encoding و Double URL Encoding (`%2527` → `%27` → `'`)
  - Inline Comment Splitting (`UN/**/ION SE/**/LECT`)
  - Hex & CHAR Encoding (`0x61646d696e`, `CHAR(97,100,109,105,110)`)
  - Mixed Case و Whitespace Bypass (تب، newline، فاصله اضافی)
- [ ] **چرا فقط WAF/Regex کافی نیست؟** در این پروژه `RegexBaseline` فقط `67.67%` Recall و `77.57%` F1 داشته چون الگوهای جدید و مبهم را از دست می‌دهد.
- [ ] **تفاوت `127.0.0.1` و `0.0.0.0`:** لوکال هاست فقط از همان سیستم قابل دسترس است، اما `0.0.0.0` روی همه کارت‌های شبکه گوش می‌دهد.
- [ ] **رمزنگاری Symmetric (Fernet) برای رمز SMTP:** رمز به‌صورت plaintext در دیتابیس ذخیره نمی‌شود؛ از `SQL_SNIFFER_SECRET_KEY` (یا فایل خودکار `runtime/.secret.key` با دسترسی `0600`) کلید Fernet ساخته می‌شود و مقدار با پیشوند `enc::` ذخیره می‌گردد.
- [ ] **مکانیزم اختیاری `ADMIN_TOKEN`:**
  - چرا با `hmac.compare_digest` مقایسه می‌شود؟ (جلوگیری از Timing Attack)
  - چرا در فرانت‌اند فقط در حافظه JavaScript نگه داشته می‌شود و نه در `localStorage`؟ (کاهش ریسک سرقت در XSS)
  - وقتی `ADMIN_TOKEN` خالی است، ابزار برای استفاده لوکال بدون رمز باز است؛ وقتی ست می‌شود، مسیرهای نوشتنی/اسکن، تنظیمات، SMTP، کنترل مانیتور، خروجی، Reset و Clear All همگی `401` برمی‌گردانند.
- [ ] **تفاوت Reset و Clear All:**
  - `Reset` (کنار جدول رویدادها): فقط جدول `events` را پاک می‌کند.
  - `Clear All` (نوار بالا): مانیتور را متوقف می‌کند، تایمرهای Cooldown/Digest را ریست می‌کند، تمام رویدادها، تاریخچه ایمیل، تنظیمات و رمز SMTP را حذف و تنظیمات سراسری مدل/آستانه را به پیش‌فرض برمی‌گرداند.

### ب) یادگیری ماشین و پردازش متن (ML / NLP)
- [ ] **مسئله این پروژه:** طبقه‌بندی دودویی (**Binary Classification**) با دو کلاس `0 = Normal` و `1 = Suspicious`.
- [ ] **نرمال‌سازی متن (Normalization):** چرا قبل از بردارسازی انجام می‌شود و در مطالعه Ablation چه اثری روی Recall داشت؟ (`94.0%` → `97.0%`)
- [ ] **TF-IDF و `FeatureUnion`:**
  - TF-IDF چیست؟ (اهمیت توکن در یک کوئری نسبت به کل دیتاست، همراه با `sublinear_tf=True`)
  - چرا ترکیب **Word n-grams `(1, 2)`** و **Character n-grams `char_wb (3, 5)`**؟ (کلمات ساختار دستورات SQL را می‌گیرند، کاراکترها در برابر املای متفاوت و مبهم‌سازی مقاوم‌اند)
  - مفهوم **Sparse Matrix** (`92,285` ستون، `min_df=2`)
- [ ] **ویژگی‌های ساختاری (22 ویژگی برای Random Forest):** مثلاً آنتروپی متن، تعداد کوتیشن/کامنت/عملگرها، نسبت کلمات کلیدی SQL — چون درخت تصمیم روی داده‌های بسیار پراکنده (high-dim sparse) نسبت به بردارهای عددی فشرده عملکرد و سرعت متفاوتی دارد.
- [ ] **آشنایی مفهومی با ۵ روش مقایسه‌شده:**
  1. **Logistic Regression:** مدل خطی احتمالی (sigmoid)، سریع، خروجی احتمال واقعی، تفسیرپذیر با ضرایب (`coef_`) — *پیش‌فرض اولیه*.
  2. **Linear SVM (`CalibratedClassifierCV`):** پیدا کردن ابرصفحه با بیشترین حاشیه؛ چون SVM ذاتاً احتمال نمی‌دهد، با کالیبراسیون (`cv=3`) به احتمال تبدیل شده است.
  3. **Complement Naive Bayes:** بسیار سریع و با Recall بالا (`99.34%`)، اما به‌خاطر فرض استقلال ویژگی‌ها، خطای مثبت کاذب بالایی دارد (`FPR = 9.25%`).
  4. **Random Forest:** ترکیب `120` درخت تصمیم با وزن‌دهی متوازن کلاس‌ها (`class_weight="balanced"`) روی ویژگی‌های ساختاری و کاهش‌یافته.
  5. **Regex Baseline:** قواعد ثابت کلاسیک (غیر ML) به‌عنوان مبنای مقایسه.
- [ ] **عدم نشت داده (Data Leakage) و بهداشت دیتاست:**
  - حذف رکوردهای تکراری پس از نرمال‌سازی (`108` مورد) و برچسب‌های متناقض (`2` مورد) **قبل از** Split.
  - **Stratified Split** (حفظ نسبت کلاس‌ها در train و test) و `assert` کردن صفر بودن هم‌پوشانی (`leakage_overlap = 0`).
  - **5-Fold Stratified Cross-Validation:** برای اطمینان از این‌که نتیجه خوب تصادفی نبوده (`mean ± std`).
- [ ] **معیارهای ارزیابی (بلد باش دقیق بگویی هرکدام چه معنایی دارد):**
  - `TP`, `TN`, `FP`, `FN` و **Confusion Matrix**
  - **Accuracy** (چرا به‌تنهایی در دیتاست نامتوازن گمراه‌کننده است؟)
  - **Precision** (از آن‌هایی که حمله تشخیص دادیم، چند درصد واقعی حمله بود؟)
  - **Recall / Sensitivity** (از کل حملات واقعی، چند درصد را پیدا کردیم؟)
  - **F1-Score** (میانگین هارمونیک Precision و Recall)
  - **FPR (False Positive Rate)** (چند درصد درخواست‌های سالم اشتباهی بلاک/آلارم می‌شوند؟ — خیلی مهم برای امنیت!)
  - **ROC-AUC و PR-AUC** (کیفیت رتبه‌بندی مدل در همه آستانه‌ها)
- [ ] **تنظیم آستانه تصمیم (Threshold Tuning):**
  - اثر کم کردن آستانه (`0.20`): Recall بالاتر، اما FP بیشتر.
  - اثر زیاد کردن آستانه (`0.70`): FPR کمتر و Best F1 (`99.60%`).
- [ ] **توضیح‌پذیری (Explainable AI / XAI):**
  - در مدل‌های خطی: سهم هر ویژگی = `وزن مدل (coef_) × مقدار ویژگی (x)`.
  - در Random Forest: سهم ویژگی = `feature_importances_ × |x|`.
- [ ] **Ablation Study و OOD Benchmark:**
  - **Ablation:** مقایسه مدل با و بدون نرمال‌سازی روی ۱۴۰ نمونه مبهم‌سازی تا ثابت شود هر جزء پایپ‌لاین واقعاً ارزش دارد.
  - **OOD (Out-of-Distribution):** آزمایش مدل روی ۶۰ نمونه تازه که در دیتاست اصلی نبوده‌اند (به‌صراحت اعلام‌شده که یک مجموعه استرس دستی است، نه دیتاست Kaggle دوم).
- [ ] **سوگیری دیتاست (Dataset Bias Audit):** وجود کوئری‌های واقعی سبک وردپرس در کلاس سالم (`10,923` با `SELECT`، `215` با `UNION SELECT`، `389` با `wp_`) و پیامد آن.
- [ ] **ذخیره مدل با `joblib`:** فرق `train_model.py` (آموزش آفلاین) و `detect.py` (استنتاج سریع درون‌پروسه‌ای).

### پ) بک‌اند پایتون و دیتابیس
- [ ] **FastAPI و OpenAPI/Swagger (`/docs`):** تعریف مسیرها با decorator، اعتبارسنجی خودکار ورودی و تولید مستندات تعاملی.
- [ ] **Pydantic (`schemas.py`):** اعتبارسنجی نوع داده، بازه عددی (`ge`/`le` مثلاً `threshold` بین `0.05` تا `0.95` و `min_risk` بین `50` تا `100`).
- [ ] **Dependency Injection (`Depends`):** نحوه تزریق نشست دیتابیس (`get_db`) و بررسی توکن (`require_admin`) به مسیرها.
- [ ] **Uvicorn و `SafeH11Protocol`:** تفاوت ASGI server (Uvicorn) با فریم‌ورک (FastAPI)، و چرا در `server.py` هدرهای `Upgrade` غیر WebSocket (مثل `h2c`) اصلاح می‌شوند.
- [ ] **SQLAlchemy ORM و SQLite WAL Mode:**
  - ۴ جدول: `events`, `system_settings`, `alert_settings`, `alert_logs`.
  - **WAL (Write-Ahead Logging):** چرا باعث هم‌زمانی بهتر خواندن و نوشتن می‌شود؟
  - ایندکس‌ها روی `ts`, `prediction`, `source`, `verdict`, `attack_type` برای فیلتر و آمار سریع.
- [ ] **صفحه‌بندی (Pagination) و خروجی جریانی (Streaming Export):**
  - `OFFSET/LIMIT` سمت سرور با `page` و `page_size` (سقف `100`) برای جداول رویدادها و تاریخچه ایمیل.
  - **Keyset Pagination + `StreamingResponse`** در `/api/events/export` برای دانلود فایل‌های بزرگ بدون پر شدن RAM.
- [ ] **تحلیل دسته‌ای CSV با `pandas` و `detect_batch()`:** پردازش chunk به chunk (`2,000` ردیف)، استنتاج برداری (vectorized) به‌جای حلقه تک‌به‌تک کند، و محدودیت `200,000` ردیف / `100 MB`.
- [ ] **مالتی‌تردینگ (Threading) در پایتون:**
  - `LogMonitor`: یک ترد پس‌زمینه که فایل لاگ را با `seek(file_offset)` می‌خواند (تشخیص truncate/rotate شدن فایل و حذف خطوط تکراری).
  - `alerts.py`: ارسال ایمیل و تایمر Digest در پس‌زمینه تا پاسخ API اسکن کند نشود (`threading.Lock` برای جلوگیری از Race Condition).
- [ ] **پیکربندی محیط اجرا:** خواندن `.env` بدون بازنویسی env vars واقعی و اولویت فلگ‌های خط فرمان (`--host`, `--port`).

### ت) فرانت‌اند (React + TypeScript + Vite)
- [ ] **چرا پروژه با `npm run dev` اجرا می‌شود و چرا حدود ۵۴٪ کد TypeScript است؟**
  - بک‌اند ۱۰۰٪ پایتون است. `npm run dev` فقط یک اسکریپت میانبر است که فرانت‌اند React را با `vite build` می‌سازد و سپس `python3 -m backend.server` را اجرا می‌کند.
  - تمام فایل‌های `.ts`/`.tsx` فقط مربوط به رابط کاربری (`frontend/`) هستند (فرم‌ها، جداول صفحه‌بندی‌شده، نمودارها و مودال‌ها).
- [ ] **معماری SPA (Single Page Application):** خروجی بیلدشده (`frontend/dist/`) توسط خود FastAPI (`serve_spa`) سرو می‌شود.
- [ ] **مفاهیم پایه React در این پروژه:**
  - کامپوننت‌های تابعی، `useState`, `useEffect`, `useCallback`, `useMemo`
  - **Polling ایمن (`usePolling.ts`):** دریافت دوره‌ای وضعیت/آمار با `AbortController` برای لغو درخواست‌های قدیمی هنگام تغییر فیلتر یا خروج از کامپوننت.
  - **Debounce** روی فیلتر جستجو (`250ms`) تا با هر کلید درخواست API ارسال نشود.
  - نگه‌داشتن تب `Query Scan` به‌صورت mounted (`hidden`) تا یک اسکن دسته‌ای در حال اجرا با جابه‌جایی تب قطع نشود.
  - **Dirty-state Pattern** در تب `Alert`: دکمه‌های `Save email` و `Set` فقط وقتی کاربر چیزی تغییر داده فعال می‌شوند و قبل از کلیک هیچ تغییری روی سرور اعمال نمی‌شود.
- [ ] **TypeScript:** چرا بهتر از JS خام است؟ قرارداد مشخص بین بک‌اند و فرانت‌اند در `types.ts` (مثل `ScanEvent`, `AlertSettings`, `ModelResponse`) و خطایابی زمان کامپایل با `tsc --noEmit`.
- [ ] **خواندن فایل‌های بزرگ CSV در مرورگر (`BatchAndLog.tsx`):** اعتبارسنجی قطعه‌ای ۴ مگابایتی (`File.slice`) تا فایل ۱۰۰ مگابایتی مرورگر را فریز نکند.
- [ ] **Recharts و Tailwind CSS:** نمودارهای واکنش‌گرا (`ResponsiveContainer`)، کلاس‌های utility-first در Tailwind، و استایل سفارشی `.range-slider` در `index.css`.
- [ ] **Vite و `manualChunks`:** چرا پکیج‌های سنگین (`recharts`/`d3` و `vendor`) از کد اصلی جدا می‌شوند (بهبود کش مرورگر).
- [ ] **دسترسی‌پذیری و UX در `ConfirmModal`:** بستن با `Escape`، نمایش واضح لیست مواردی که قرار است حذف شوند.

### ث) تست، مهندسی و تصمیمات معماری
- [ ] **تست‌های خودکار (`29/29` موفق):**
  - `tests/test_ml.py`: تست نرمال‌سازی، جلوگیری از نشت داده، ویژگی‌های ساختاری، مقایسه ۵ مدل، XAI و Regex.
  - `tests/test_api.py`: تست مسیرهای FastAPI با `TestClient` (اعتبارسنجی، تنظیمات سراسری، رمزنگاری SMTP، Cooldown/Digest، صفحه‌بندی تاریخچه ایمیل و رویدادها، `Clear All`، `ADMIN_TOKEN`، عدم نوشتن لاگ ساختگی در `access.log` و `SafeH11Protocol`).
- [ ] **چرا SQLite به‌جای PostgreSQL؟** برای ابعاد یک ابزار لوکال/آموزشی بدون نیاز به سرویس دیتابیس جداگانه، SQLite در حالت WAL با ایندکس‌ها بسیار سریع، ساده و بدون پیکربندی است.
- [ ] **چرا استنتاج درون‌پروسه‌ای (In-Process)؟** بارگذاری `.joblib` یک‌بار در FastAPI باعث تأخیر خیلی پایین (حدود `2.89ms`) و نبود پیچیدگی ارتباط بین دو سرویس می‌شود.
- [ ] **چرا حذف خودکار رکوردهای قدیمی (Retention Policy) پیاده نشد؟** آگاهانه برای جلوگیری از پیچیدگی اضافی در ابعاد غیر-Enterprise؛ کاربر هر لحظه با `Reset` یا `Clear All` می‌تواند دیتابیس را پاک کند.

---

## ۴. تقلب‌نامه اعداد کلیدی

| مورد | مقدار دقیق در پروژه |
|---|---|
| دیتاست خام / یکتا | `30,918` خام ← **`30,808`** یکتا (`108` تکراری حذف، `2` تعارض برچسب حذف) |
| تقسیم‌بندی Train / Test | `24,646` آموزش (80%) / `6,162` آزمون (20%) — هم‌پوشانی: **`0`** |
| تعداد ویژگی‌ها | **`92,285`** ستون TF-IDF + **`22`** ویژگی ساختاری (برای Random Forest) |
| **Logistic Regression** *(پیش‌فرض)* | Acc `99.68%` · P `99.73%` · R `99.38%` · F1 `99.56%` · FPR `0.15%` · ROC-AUC `99.89%` · PR-AUC `99.90%` · حجم `602 KB` |
| **Linear SVM (calibrated)** | Acc `99.74%` · P `99.73%` · R `99.56%` · F1 `99.65%` · FPR `0.15%` · ROC-AUC `99.87%` |
| **Random Forest** | Acc `99.69%` · P `99.65%` · R `99.51%` · F1 `99.58%` · FPR `0.21%` · ROC-AUC `100.00%` |
| **Complement NB** | Acc `93.90%` · P `86.15%` · R `99.34%` · F1 `92.28%` · FPR `9.25%` |
| **Regex Baseline** | Acc `85.64%` · P `90.86%` · R `67.67%` · F1 `77.57%` · FPR `3.95%` |
| آستانه Best-F1 | `0.70` (F1 `99.60%`, P `99.87%`, R `99.34%`, FPR `0.08%`, `FP=3, FN=15`) |
| آستانه High-Recall | `0.20` (R `99.65%`, F1 `99.47%`, FPR `0.41%`, `FP=16, FN=8`) |
| مطالعه Ablation (`140` نمونه) | Recall خام **`94.0%`** ← نرمال‌سازی‌شده **`97.0%`** (`URL encoding`: `75%` ← `95%`) با `FPR = 0.0%` |
| بنچمارک OOD (`60` نمونه) | LR & SVM: `98.33%` Acc (`0%` FPR) · RF & Regex: `100.0%` Acc (`0%` FPR) |
| سوگیری دیتاست (کلاس سالم) | `10,923` دارای `SELECT` · `215` دارای `UNION SELECT` · `389` دارای `wp_` |
| تعداد مسیرهای API | `24` مسیر REST API (به‌علاوه `/docs` و `/redoc` و سرو SPA) |
| سقف اسکن دسته‌ای CSV | `200,000` ردیف / `100 MB` (چانک‌های `2,000`تایی در بک‌اند، اسلایس `4 MB` در فرانت) |
| تست‌های خودکار | `29 / 29` موفق (`test_ml.py` + `test_api.py`) |

---

## ۵. سوالات محتمل داور / استاد و پاسخ‌های دقیق

1. **«چرا وقتی Linear SVM کمی F1 بالاتری دارد، Logistic Regression پیش‌فرض است؟»**
   - اختلاف روی مجموعه آزمون ناچیز است (`99.56%` در برابر `99.65%`)، اما Logistic Regression مستقیماً احتمال کالیبره‌شده می‌دهد، حجم فایل مدلش کمتر است (`602 KB` در برابر `1,128 KB`)، توضیح‌پذیری مستقیم با ضرایب دارد، و کاربر در **Model Lab** هر لحظه می‌تواند مدل سراسری را به Linear SVM یا Random Forest تغییر دهد.
2. **«آیا نوع حمله (مثل UNION یا Time-based) هم با یادگیری ماشین تشخیص داده می‌شود؟»**
   - خیر و این موضوع را شفاف در UI و مستندات هم نوشته‌ایم: مدل ML فقط **تشخیص دودویی** (`Suspicious`/`Normal`) انجام می‌دهد و نام نوع حمله *پس از تشخیص* توسط قواعد Regex (`tag_attack_type`) برچسب‌گذاری می‌شود.
3. **«از کجا مطمئن هستید که مدل روی دیتاست Overfit نشده یا نشت داده رخ نداده؟»**
   - قبل از Split، تمام کوئری‌ها نرمال‌سازی و یکتا شدند (`108` تکراری و `2` تعارض برچسب حذف شد)، هم‌پوشانی train/test با `assert` صفر تضمین شده، **5-Fold Stratified CV** پایداری بسیار بالایی نشان می‌دهد (`std <= 0.1%` برای LR/SVM/RF) و علاوه بر آن یک مجموعه **OOD** ۶۰تایی و **Ablation** ۱۴۰تایی هم اجرا شده است.
4. **«مشکل یا محدودیت اصلی دیتاست چیست؟»**
   - در کلاس سالم (`Label = 0`) کوئری‌های واقعی وردپرس وجود دارد (`10,923` با `SELECT` و `215` با `UNION SELECT`). بنابراین عبارات SQL خامِ بدون کوتیشن/کامنت/شرط ممکن است امتیاز ریسک پایین‌تری بگیرند؛ این مورد در ممیزی سوگیری شفاف گزارش شده است.
5. **«چرا پروژه با `npm run dev` اجرا می‌شود و بیش از نیمی از کد TypeScript است؟»**
   - بک‌اند و یادگیری ماشین ۱۰۰٪ پایتون هستند (`FastAPI` + `scikit-learn`). `npm run dev` فقط یک اسکریپت میانبر برای بیلد کردن فرانت‌اند React و سپس اجرای `python3 -m backend.server` است. حجم بالای TypeScript هم صرفاً مربوط به کامپوننت‌های داشبورد، فرم‌ها و نمودارها در پوشه `frontend/` است.
6. **«امنیت خود سیستم چطور تأمین می‌شود؟»**
   - سرور به‌صورت پیش‌فرض روی `127.0.0.1` اجرا می‌شود؛ رمز SMTP با Fernet رمزنگاری‌شده در دیتابیس می‌ماند؛ و اگر قرار باشد روی شبکه (`HOST=0.0.0.0`) اجرا شود، `ADMIN_TOKEN` اختیاری با مقایسه زمان‌ثابت (`hmac.compare_digest`) مسیرهای حساس، اسکن، SMTP، export و پاک‌سازی را قفل می‌کند (و توکن در مرورگر فقط در حافظه JS می‌ماند).
7. **«وقتی ۲۰۰ هزار ردیف وارد دیتابیس شود، برنامه یا مرورگر از کار نمی‌افتد؟»**
   - خیر؛ فایل در مرورگر به‌صورت قطعه‌های ۴ مگابایتی بررسی می‌شود، در بک‌اند با `detect_batch()` برداری و چانک‌های ۲٬۰۰۰تایی درج می‌شود، جداول با صفحه‌بندی سمت سرور (`page`/`page_size` تا `100`) نمایش داده می‌شوند و خروجی CSV/JSON هم به‌صورت Streaming و با Keyset Pagination تولید می‌شود.
8. **«تفاوت `Reset` و `Clear All` چیست؟»**
   - `Reset` کنار جدول فقط رویدادهای تشخیص را پاک می‌کند، اما `Clear All` در هدر همه‌چیز (رویدادها، تاریخچه ایمیل، تنظیمات و رمز SMTP، قوانین اعلان، تایمرهای Cooldown/Digest و تنظیمات سراسری مدل/آستانه) را پاک می‌کند و Log Monitor را متوقف می‌سازد؛ هر دو هم پنجره تأییدیه دارند.

---

## ۶. پرامپت آماده برای آموزش توسط هوش مصنوعی

متن داخل کادر زیر را دقیقاً کپی کن و به یک هوش مصنوعی بده تا قدم‌به‌قدم تمام پروژه را به زبان ساده به تو آموزش دهد:

```text
تو نقش یک مربی ارشد مهندسی نرم‌افزار، امنیت وب و یادگیری ماشین را داری.
می‌خواهم پروژه «SQL-Sniffer» را برای ارائه و دفاع به‌صورت کامل، عمیق ولی بسیار ساده و قابل فهم یاد بگیرم.

مشخصات واقعی پروژه من:
- موضوع: سامانه تشخیص نفوذ (IDS) برای حملات SQL Injection.
- بک‌اند ۱۰۰٪ پایتون: FastAPI، Uvicorn (با SafeH11Protocol برای حذف هدرهای Upgrade غیر WebSocket)، Pydantic، SQLAlchemy ORM روی SQLite (حالت WAL با ۴ جدول: events, system_settings, alert_settings, alert_logs)، pandas برای اسکن CSV تا ۲۰۰ هزار ردیف/۱۰۰MB، threading برای پایش زنده لاگ Apache/Nginx (LogMonitor) و ارسال ایمیل پس‌زمینه (SMTP + Cooldown + Digest timer)، رمزنگاری Fernet برای رمز SMTP، و محافظ اختیاری ADMIN_TOKEN با hmac.compare_digest.
- یادگیری ماشین (ml/): نرمال‌سازی ضد مبهم‌سازی (URL decoding دو مرحله‌ای، inline comment collapse، hex/CHAR decoding)، حذف تکراری‌ها و تعارض برچسب‌ها با تضمین صفر بودن نشت داده (30,918 → 30,808 رکورد، تقسیم Stratified 80/20)، FeatureUnion از word TF-IDF (1-2) و char_wb TF-IDF (3-5) با 92,285 ویژگی به‌علاوه 22 ویژگی ساختاری برای Random Forest، مقایسه ۵ روش (Logistic Regression، Linear SVM کالیبره‌شده، Complement NB، Random Forest، Regex Baseline)، explainability (XAI با coef_*x و feature_importances_*|x|)، برچسب‌گذاری نوع حمله پس از تشخیص با Regex، مطالعه Ablation روی ۱۴۰ نمونه مبهم‌سازی، بنچمارک OOD روی ۶۰ نمونه، و ممیزی سوگیری وردپرس در دیتاست.
- فرانت‌اند (حدود ۵۴٪ حجم کد): React 19 + TypeScript + Vite + Tailwind CSS + Recharts در ۴ تب (Dashboard, Query Scan, Model Lab, Alert)، با صفحه‌بندی سمت سرور (page/page_size)، خروجی CSV/JSON جریانی (keyset pagination)، هوک usePolling با AbortController، نگهداری ADMIN_TOKEN فقط در حافظه JS، خواندن قطعه‌ای ۴MB فایل CSV در مرورگر، الگوی dirty-state برای فرم‌های SMTP و Notifications، و ConfirmModal برای Reset / Clear / Clear All.
- سرور پیش‌فرض روی 127.0.0.1:3000 اجرا می‌شود (قابل تغییر با .env یا فلگ‌های --host و --port). ۲۹ تست خودکار در tests/test_ml.py و tests/test_api.py دارد.

روش تدریس تو باید دقیقاً این‌طور باشد:
1. تدریس را در ۶ فصل کوتاه و منظم پیش ببر:
   - فصل ۱: امنیت وب و SQL Injection (انواع حملات، مبهم‌سازی، محدودیت Regex، رمزنگاری Fernet، ADMIN_TOKEN و Timing Attack، 127.0.0.1 در برابر 0.0.0.0)
   - فصل ۲: یادگیری ماشین و NLP (نرمال‌سازی، TF-IDF و FeatureUnion، ماتریس پراکنده، مقایسه ۵ مدل، جلوگیری از Data Leakage، 5-Fold CV، معیارهای Accuracy/Precision/Recall/F1/FPR/ROC-AUC/PR-AUC، Threshold Tuning، XAI، Ablation و OOD، سوگیری وردپرس)
   - فصل ۳: بک‌اند پایتون و دیتابیس (FastAPI، Pydantic، Dependency Injection، Uvicorn/ASGI، SQLAlchemy و SQLite WAL، ایندکس‌ها، Pagination در برابر Keyset Streaming Export، Threading و Lock، پردازش chunked با pandas)
   - فصل ۴: فرانت‌اند (چرا با npm run dev اجرا می‌شود و چرا ۵۴٪ کد TS است، SPA، کامپوننت‌های React و Hooks، TypeScript Interfaces، Polling + AbortController + Debounce، Dirty-State Pattern، Vite manualChunks)
   - فصل ۵: تست‌نویسی، معماری و Trade-offها (چرا SQLite، چرا استنتاج درون‌پروسه‌ای، چرا عدم نیاز به Retention Policy، تست‌های واحد و یکپارچه)
   - فصل ۶: شبیه‌سازی کامل جلسه دفاع (۱۰ سوال سخت استاد/داور + نقد پاسخ‌های من)
2. در هر پیام **فقط یک فصل** (یا حتی نصف فصل اگر سنگین است) را تدریس کن؛ مثال‌های ملموس از همین پروژه بزن و هیچ‌چیز را با کلمات مبهم رد نکن.
3. در پایان هر درس:
   - ۳ سوال مفهومی کوتاه از من بپرس (از ساده تا کمی چالشی) تا مطمئن شوی فهمیده‌ام.
   - منتظر پاسخ من بمان، پاسخ‌هایم را تصحیح و تکمیل کن و بعد برو سراغ درس بعدی.
4. زبان آموزش فارسی روان، صمیمی، دقیق و بدون حاشیه باشد؛ اصطلاحات تخصصی انگلیسی را کنار توضیح فارسی بیاور.
5. همین الان با فصل ۱ شروع کن.
```
