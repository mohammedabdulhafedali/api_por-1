# سبرنت دليل التوثيق للمطورين (Documentation Guide MVP)

## النطاق المنفّذ
- **الصلاحية والوصول:** إضافة صلاحية `documentation_guide.view` تحت قسم `وثائق API` (`UI-DOCUMENTATION-GUIDE`) وتفعيلها تلقائياً لدور `مدير النظام / SystemAdmin` وإظهار التبويب في الشريط الجانبي تحت `وثائق API`.
- **الخادم (Backend — ديناميكي بالكامل):**
  - `GET /api/v1/documentation-guide?documentId={guid?}`: يعيد قائمة الوثائق المتاحة للمستخدم فقط (`doc.view`)، ومعها لحظياً للوثيقة المختارة: قالب متطلبات الملفات (الأنواع، الإلزامية، العدد، الامتدادات، الحجم الأقصى)، مسار الاعتماد (المراحل المتوازية والبوابة النهائية)، وسياسة وأنواع التغيير.
  - `GET /api/v1/documentation-guide/templates/{templateKey}/download`: تنزيل أو معاينة القوالب الرسمية الأربعة المحفوظة في `Resources/Templates/`.
- **الواجهة (Frontend):**
  - صفحة [DocumentationGuidePage.tsx](file:///d:/api-portal-1/frontend/src/components/guide/DocumentationGuidePage.tsx) باختيار الوثيقة الديناميكي، الجداول الحية للمتطلبات والمسار وسياسة التغيير، أقسام شرح كتابة التوثيق (`M / C`) مع البحث والأمثلة، ومعاينة (`docx-preview`) وتنزيل القوالب الأربعة.

## التحقق
- **Backend (`ApiGovernance.Host` Release):** نجح البناء بـ `0 Errors`, `0 Warnings`.
- **Frontend (`ESLint` + `vite build`):** نجح `ESLint` على الملفات الجديدة ونجح بناء الإنتاج (`dist/`).
