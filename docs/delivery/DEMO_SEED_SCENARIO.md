# سيناريو تهيئة ومحاكاة دورة الحياة الكاملة للديمو (المطابق حرفياً لقاعدة البيانات الحالية)

لتجهيز أي جهاز آخر بنفس البيانات الموجودة هنا حرفياً، نفّذ الخطوات التالية بالترتيب:

---

## الخطوة 1: سحب آخر تحديثات الكود وتنظيف البيانات القديمة
1. سحب آخر تحديثات الكود (`git pull origin main` أو `git pull origin develop`) وبناء وتشغيل الخادم على `http://127.0.0.1:5080`.
2. حذف جميع البيانات القديمة في قاعدة البيانات (`publications`, `consumer_version_usage`, `workflow_decisions`, `workflow_run_stages`, `workflow_runs`, `change_request_files`, `change_requests`, `word_derivative_records`, `revision_files`, `revision_file_requirements`, `document_revisions`, `api_versions`, `integration_developers`, `integrations`, `document_developers`, `document_user_permissions`, `document_role_permissions`, `api_documents`, `file_objects`, `notifications`، ومسح `release_history_events` و`audit_events` عبر `TRUNCATE TABLE release_history_events, audit_events;`).
3. حذف جميع المستخدمين القدامى ما عدا `admin`، وحذف جميع الأدوار القديمة ما عدا `مدير النظام / SystemAdmin`، وحذف مسارات الاعتماد والسياسات القديمة.

---

## الخطوة 2: ضبط الأنظمة والجهات ومجموعات API وأنواع الملفات (مطابقة 100%)
اجعل السجلات التالية هي الموجودة في الجداول الأساسية:
1. **أنظمة الشركة (`company_systems`):**
   - `تحصيل` (`is_active = true`)
   - `تنترة` (`is_active = true`)
2. **المزوّدون الداخليون (`internal_provider_systems`):**
   - `تحصيل` (`is_active = true`)
3. **المزوّدون الخارجيون (`external_provider_systems`):**
   - `aml` (`is_active = true`)
4. **فئات الجهات المستهلكة (`consumer_categories`):**
   - `بنوك` (`is_active = true`)
5. **الجهات المستهلكة (`consumer_entities`):**
   - `الكريمي` (تابعة لفئة `بنوك`، `is_active = true`)
6. **مجموعات واجهات API (`api_groups`):**
   - `مجموعة api المؤسسات المالية` (`is_active = true`)
7. **أنواع الملفات الـ 8 (`file_types`):**
   - `ARCHIVE_ZIP` (`حزمة ملفات مضغوطة (ZIP)` — `.zip` — `52428800`)
   - `EXCEL_SHEET` (`جدول بيانات Excel` — `.xlsx` — `15728640`)
   - `JSON_SCHEMA` (`مخطط JSON` — `.json` — `5242880`)
   - `MARKDOWN_DOC` (`ملف توثيق Markdown` — `.markdown,.md` — `5242880`)
   - `OPENAPI_SPEC` (`مواصفة OpenAPI / Swagger` — `.json,.yaml,.yml` — `10485760`)
   - `PDF_DOC` (`مستند PDF` — `.pdf` — `26214400`)
   - `POSTMAN_COLLECTION` (`مجموعة Postman` — `.json` — `10485760`)
   - `WORD_DOC` (`مستند Word التوثيقي` — `.docx` — `20971520`)
8. **قالب متطلبات الملفات الوحيد (`file_requirement_templates`):**
   - الاسم: **`الافتراضي`** (`is_active = true`) ويضم 5 قواعد:
     - `PDF_DOC` — `REQUIRED` (1..1)
     - `JSON_SCHEMA` — `REQUIRED` (1..1)
     - `OPENAPI_SPEC` — `REQUIRED` (1..2)
     - `POSTMAN_COLLECTION` — `REQUIRED` (1..1)
     - `WORD_DOC` — `OPTIONAL` (0..1)

---

## الخطوة 3: إنشاء الأدوار الرسمية الـ 6 وصلاحياتها
إنشاء الأدوار الـ 6 (`is_active = true, is_pinned = false`):
1. **`مالك الوثيقة`:**
   `dashboard.view`, `api_groups.view`, `api_documents.view`, `api_documents.create`, `api_documents.edit`, `integrations.view`, `integrations.create`, `versions.view`, `versions.create`, `versions.usage.view`, `revisions.view`, `revisions.create`, `revisions.submit`, `files.view`, `files.upload`, `files.delete`, `files.download`, `changes.view`, `changes.create`, `changes.edit`, `changes.submit`, `workflows.view`, `publications.view`
2. **`مطور الواجهات`:**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `versions.create`, `revisions.view`, `revisions.create`, `revisions.submit`, `files.view`, `files.upload`, `files.delete`, `files.download`, `changes.view`, `changes.create`, `changes.edit`, `changes.submit`, `workflows.view`, `workflows.decide`, `publications.view`
3. **`مراجع أمن المعلومات`:**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `revisions.view`, `files.view`, `files.download`, `changes.view`, `workflows.view`, `workflows.decide`
4. **`مراجع الجودة والاختبار`:**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `revisions.view`, `files.view`, `files.download`, `changes.view`, `workflows.view`, `workflows.decide`
5. **`المعتمد النهائي`:**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `versions.usage.view`, `revisions.view`, `files.view`, `files.download`, `changes.view`, `workflows.view`, `workflows.decide`, `publications.view`
6. **`مسؤول النشر`:**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `versions.usage.view`, `versions.usage.manage`, `revisions.view`, `files.view`, `files.download`, `workflows.view`, `publications.view`, `publications.create`, `publications.withdraw`

---

## الخطوة 4: إنشاء المستخدمين الـ 6 التجريبيين وربطهم بالأدوار
- `أحمد مالك الوثيقة` | `owner.demo` | `owner@demo.local` ← **مالك الوثيقة**
- `سالم مطور الواجهات` | `dev.demo` | `dev@demo.local` ← **مطور الواجهات**
- `نورة مراجع الأمن` | `security.demo` | `security@demo.local` ← **مراجع أمن المعلومات**
- `عمر مراجع الجودة` | `qa.demo` | `qa@demo.local` ← **مراجع الجودة والاختبار**
- `خالد المعتمد النهائي` | `approver.demo` | `approver@demo.local` ← **المعتمد النهائي**
- `ريم مسؤول النشر` | `publisher.demo` | `publisher@demo.local` ← **مسؤول النشر**

---

## الخطوة 5: مسار الاعتماد الرسمي وأنواع وسياسات التغيير
1. **مسار الاعتماد الوحيد:** `مسار اعتماد توثيق API الرسمي` (4 مراحل):
   - `#1` `مراجعة التطوير` ← `مطور الواجهات` *(مراجعة متوازية)*
   - `#2` `مراجعة أمن المعلومات` ← `مراجع أمن المعلومات` *(مراجعة متوازية)*
   - `#3` `مراجعة الجودة والاختبار` ← `مراجع الجودة والاختبار` *(مراجعة متوازية)*
   - `#4` `الاعتماد النهائي` ← `المعتمد النهائي` *(الاعتماد النهائي — البوابة الأخيرة)*
2. **أنواع طلبات التغيير (4 أنواع مربوطة بالمسار الرسمي):**
   - `تعديل كاسر للتوافق (Breaking Change)`
   - `إضافة ميزة متوافقة (Non-Breaking Enhancement)`
   - `تصحيح توثيقي أو أمثلة (Documentation Fix)`
   - `تحديث أمني أو صلاحيات (Security / Auth Update)`
3. **سياسات التغيير (سياستان):**
   - `سياسة التغيير القياسية للواجهات الخارجية` (الأنواع الـ 4)
   - `سياسة التحديثات المتوافقة والتوثيقية` (الأنواع 2 و3 و4)

---

## الخطوة 6: محاكاة دورة الحياة الكاملة حياً عبر واجهات الـ API (`http://127.0.0.1:5080`)
1. **إنشاء وثيقة API والتكامل (1:1)** عبر `owner.demo` (`تحصيل` ← `الكريمي`، مجموعة `مجموعة api المؤسسات المالية`، قالب `الافتراضي`، مسار `مسار اعتماد توثيق API الرسمي`، سياسة `سياسة التغيير القياسية للواجهات الخارجية`، خيار النشر `MANUAL`) ومنح صلاحيات الوثيقة (`document_role_permissions`) للأدوار الـ 6 ولدور `مدير النظام / SystemAdmin` (كل صلاحيات `doc.*`).
2. **الإصدار `v1.0.0` (المراجعة `#1`):**
   - توليد ورفع 5 ملفات حقيقية صالحة لواجهة `Tahseel FI API` (`PDF`, `DOCX`, `OpenAPI YAML`, `JSON Schema`, `Postman Collection`) عبر `dev.demo` وتقديمها للاعتماد.
   - **الجولة 1 (إرجاع متوازٍ — `RETURNED`):**
     - `security.demo` يسجّل `RETURN`: *"يرجى تحديد نافذة قبول X-Timestamp (+/- 300 ثانية) ومدة الاحتفاظ بـ X-Nonce (24 ساعة) لمنع إعادة الإرسال (C13)، وتحديد TLS 1.2 كحد أدنى."*
     - `dev.demo` يسجّل `APPROVE`: *"تمت مطابقة الـ 15 عملية والأمثلة مع بيئة الاختبار."*
     - `qa.demo` يسجّل `RETURN`: *"يرجى توحيد نوع حقل payment_reference_id كـ string (20 خانة) بدلاً من INT في جدول البيانات والمخطط (C01)."*
   - **معالجة الملاحظات وإعادة التقديم (الجولة 2):**
     - `dev.demo` يستبدل ملفي الـ PDF والـ Word بالنسخ المحدثة (`v1.0.0_Fixed`) ويعيد التقديم.
     - يعتمد المراجعون الـ 3 المتوازون (`qa.demo`, `security.demo`, `dev.demo`) ثم يعتمد `approver.demo` البوابة النهائية.
     - ينشر `publisher.demo` الإصدار `v1.0.0` ويعيّنه كإصدار نشط للمستهلك.
3. **طلب التغيير + الإصدار `v1.1.0`:**
   - `owner.demo` ينشئ ويقدّم طلب تغيير من نوع `إضافة ميزة متوافقة (Non-Breaking Enhancement)` (*"توحيد حجم الصفحة الفعلي per_page=80 (C04) وتوثيق عقد إشعار Callback للبنوك (C09) في الإصدار v1.1.0."*) ويُعتمد عبر المراحل الـ 4.
   - `dev.demo` ينشئ الإصدار `v1.1.0` ويرفع ملفاته الـ 5 المحدثة ويقدّمه ← يُعتمد عبر المراحل الـ 4 ← ينشره `publisher.demo` ويرقّي الإصدار النشط للمستهلك إلى `v1.1.0`.
4. **التحقق من سجل الاعتماد الديناميكي (`PDF / Word`):**
   - التحقق من `GET /api/v1/revisions/{revisionId}/governance-certificate` و`/docx?lang=ar|en`.
