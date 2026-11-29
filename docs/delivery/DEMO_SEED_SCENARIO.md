# سيناريو تهيئة ومحاكاة دورة الحياة الكاملة للديمو (End-to-End Demo Scenario)

يمكن للوكيل على أي جهاز تطوير جديد تنفيذ هذا السيناريو تلقائياً بعد تشغيل `scripts/setup-dev-environment.ps1` وتشغيل الخادم الخلفي (`http://127.0.0.1:5080`):

---

## الخطوة 1: تنظيف البيانات المعاملاتية القديمة وإبقاء الأساسيات
1. حذف البيانات المعاملاتية القديمة (`publications`, `consumer_version_usage`, `workflow_runs`, `change_requests`, `document_revisions`, `api_versions`, `integrations`, `api_documents`, `file_objects`, `notifications`) ومسح `release_history_events` و`audit_events` في بيئة التطوير المحلية.
2. إبقاء حساب `admin` ودور `مدير النظام / SystemAdmin` والبيانات الأساسية (`company_systems`, `internal_provider_systems`, `consumer_entities`, `api_groups`, `file_types`).
3. توحيد قالب متطلبات الملفات النشط باسم **`الافتراضي`** (`PDF_DOC`, `JSON_SCHEMA`, `OPENAPI_SPEC`, `POSTMAN_COLLECTION` كمتطلبات إلزامية، و`WORD_DOC` كاختياري).

---

## الخطوة 2: إنشاء الأدوار الرسمية الـ 6 وصلاحياتها
إنشاء الأدوار الـ 6 المطابقة لمصفوفة المراجعة والاعتماد (`Review and Approval Matrix`):
1. **`مالك الوثيقة` (`Document Owner`):**
   `dashboard.view`, `api_groups.view`, `api_documents.view`, `api_documents.create`, `api_documents.edit`, `integrations.view`, `integrations.create`, `versions.view`, `versions.create`, `versions.usage.view`, `revisions.view`, `revisions.create`, `revisions.submit`, `files.view`, `files.upload`, `files.delete`, `files.download`, `changes.view`, `changes.create`, `changes.edit`, `changes.submit`, `workflows.view`, `publications.view`
2. **`مطور الواجهات` (`Development`):**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `versions.create`, `revisions.view`, `revisions.create`, `revisions.submit`, `files.view`, `files.upload`, `files.delete`, `files.download`, `changes.view`, `changes.create`, `changes.edit`, `changes.submit`, `workflows.view`, `workflows.decide`, `publications.view`
3. **`مراجع أمن المعلومات` (`Security`):**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `revisions.view`, `files.view`, `files.download`, `changes.view`, `workflows.view`, `workflows.decide`
4. **`مراجع الجودة والاختبار` (`Quality & Testing`):**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `revisions.view`, `files.view`, `files.download`, `changes.view`, `workflows.view`, `workflows.decide`
5. **`المعتمد النهائي` (`Final Approver`):**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `versions.usage.view`, `revisions.view`, `files.view`, `files.download`, `changes.view`, `workflows.view`, `workflows.decide`, `publications.view`
6. **`مسؤول النشر` (`Publication Owner`):**
   `dashboard.view`, `api_documents.view`, `integrations.view`, `versions.view`, `versions.usage.view`, `versions.usage.manage`, `revisions.view`, `files.view`, `files.download`, `workflows.view`, `publications.view`, `publications.create`, `publications.withdraw`

---

## الخطوة 3: إنشاء المستخدمين التجريبيين الـ 6 (محلياً)
إنشاء 6 حسابات تجريبية محلية (تُمرَّر كلمة المرور المحلية عبر متغير بيئة محلي عند التهيئة دون حفظها في المستودع):
- `owner.demo` (`owner@demo.local`) ← **مالك الوثيقة**
- `dev.demo` (`dev@demo.local`) ← **مطور الواجهات**
- `security.demo` (`security@demo.local`) ← **مراجع أمن المعلومات**
- `qa.demo` (`qa@demo.local`) ← **مراجع الجودة والاختبار**
- `approver.demo` (`approver@demo.local`) ← **المعتمد النهائي**
- `publisher.demo` (`publisher@demo.local`) ← **مسؤول النشر**

---

## الخطوة 4: مسار الاعتماد الرسمي وأنواع وسياسات التغيير
1. **مسار الاعتماد:** `مسار اعتماد توثيق API الرسمي` (4 مراحل):
   - `#1` `مراجعة التطوير` ← `مطور الواجهات` *(مراجعة متوازية)*
   - `#2` `مراجعة أمن المعلومات` ← `مراجع أمن المعلومات` *(مراجعة متوازية)*
   - `#3` `مراجعة الجودة والاختبار` ← `مراجع الجودة والاختبار` *(مراجعة متوازية)*
   - `#4` `الاعتماد النهائي` ← `المعتمد النهائي` *(الاعتماد النهائي — البوابة الأخيرة)*
2. **أنواع طلبات التغيير (4 أنواع):**
   - `تعديل كاسر للتوافق (Breaking Change)`
   - `إضافة ميزة متوافقة (Non-Breaking Enhancement)`
   - `تصحيح توثيقي أو أمثلة (Documentation Fix)`
   - `تحديث أمني أو صلاحيات (Security / Auth Update)`
3. **سياسات التغيير (سياستان):**
   - `سياسة التغيير القياسية للواجهات الخارجية` (الأنواع الـ 4)
   - `سياسة التحديثات المتوافقة والتوثيقية` (الأنواع 2 و3 و4)

---

## الخطوة 5: محاكاة دورة الحياة الكاملة عبر واجهات الـ API
1. **إنشاء وثيقة API والتكامل (1:1)** عبر `owner.demo` ومنح صلاحيات الوثيقة (`document_role_permissions`) للأدوار الـ 6 ولدور `مدير النظام / SystemAdmin`.
2. **الإصدار `v1.0.0` (المراجعة `#1`):**
   - توليد ورفع 5 ملفات صالحة (`PDF`, `DOCX`, `OpenAPI YAML`, `JSON Schema`, `Postman Collection`) عبر `dev.demo` وتقديمها للاعتماد.
   - **الجولة 1 (إرجاع متوازٍ — `RETURNED`):**
     - `security.demo` يسجّل `RETURN` (توضيح نافذة `X-Timestamp` ومدة الاحتفاظ بـ `X-Nonce` وحد `TLS 1.2+`).
     - `dev.demo` يسجّل `APPROVE`.
     - `qa.demo` يسجّل `RETURN` (توحيد نوع `payment_reference_id` كـ `string` بطول 20 خانة).
   - **معالجة الملاحظات وإعادة التقديم (الجولة 2):**
     - `dev.demo` يستبدل ملفي الـ PDF والـ Word بالنسخ المحدثة ويعيد التقديم.
     - يعتمد المراجعون الـ 3 المتوازون (`qa.demo`, `security.demo`, `dev.demo`) ثم يعتمد `approver.demo` البوابة النهائية.
     - ينشر `publisher.demo` الإصدار `v1.0.0` ويعيّنه كإصدار نشط للمستهلك.
3. **طلب التغيير + الإصدار `v1.1.0`:**
   - `owner.demo` ينشئ ويقدّم طلب تغيير من نوع `إضافة ميزة متوافقة (Non-Breaking Enhancement)` (توحيد `per_page=80` وتوثيق عقد `Callback`) ويُعتمد عبر المراحل الـ 4.
   - `dev.demo` ينشئ الإصدار `v1.1.0` ويرفع ملفاته الـ 5 المحدثة ويقدّمه ← يُعتمد عبر المراحل الـ 4 ← ينشره `publisher.demo` ويرقّي الإصدار النشط للمستهلك إلى `v1.1.0`.
4. **التحقق من سجل الاعتماد الديناميكي (`PDF / Word`):**
   - التحقق من `GET /api/v1/revisions/{revisionId}/governance-certificate` و`/docx?lang=ar|en`.
