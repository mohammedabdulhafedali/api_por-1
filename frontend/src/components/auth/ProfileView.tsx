import { useRef, useState } from 'react';
import { ApiProblemError, AuthenticatedUser, updateOwnProfile, validateEnglishName } from '../../api/authApi';
import { AppLanguage, UI_STRINGS } from '../../constants/uiBaseline';
import { CentralModalDialog, FormField, StandaloneFormPage, TextInput } from '../ui';

export interface ProfileViewProps {
  lang: AppLanguage;
  user: AuthenticatedUser;
  onBack: () => void;
  onSessionExpired: () => void;
  onProfileUpdated: (updated: AuthenticatedUser) => void;
}

const COPY = {
  ar: {
    badge: 'الحساب الشخصي',
    title: 'بياناتي الشخصية',
    subtitle: 'يمكنك تحديث اسمك الكامل واسم المستخدم وبريدك الإلكتروني.',
    backBtn: 'العودة',
    submitBtn: 'حفظ',
    cancelBtn: 'إلغاء',
    fullNameLabel: 'الاسم الكامل (عربي)',
    fullNameEnLabel: 'الاسم الكامل (إنجليزي)',
    usernameLabel: 'اسم المستخدم',
    emailLabel: 'البريد الإلكتروني',
    requiredFullName: 'يرجى إدخال الاسم الكامل بالعربية (حرفان على الأقل).',
    requiredFullNameEn: 'يرجى إدخال الاسم الكامل بالإنجليزية (حرفان على الأقل).',
    requiredUsername: 'يرجى إدخال اسم المستخدم (حرفان على الأقل).',
    requiredEmail: 'يرجى إدخال البريد الإلكتروني.',
    errorTitle: 'تعذر تحديث البيانات',
    errorMsg: 'يرجى التحقق من الحقول المطلوبة ثم إعادة المحاولة.',
    successTitle: 'تم التحديث بنجاح',
    successMsg: 'تم حفظ تعديلات بياناتك الشخصية بنجاح.',
  },
  en: {
    badge: 'Personal Profile',
    title: 'My Profile',
    subtitle: 'Update your full name, username, and email address.',
    backBtn: 'Back',
    submitBtn: 'Save',
    cancelBtn: 'Cancel',
    fullNameLabel: 'Full Name (Arabic)',
    fullNameEnLabel: 'Full Name (English)',
    usernameLabel: 'Username',
    emailLabel: 'Email Address',
    requiredFullName: 'Arabic full name is required (at least 2 characters).',
    requiredFullNameEn: 'English full name is required (at least 2 characters).',
    requiredUsername: 'Username is required (at least 2 characters).',
    requiredEmail: 'Email address is required.',
    errorTitle: 'Profile Update Failed',
    errorMsg: 'Please verify all required fields and try again.',
    successTitle: 'Profile Updated',
    successMsg: 'Your personal details have been saved successfully.',
  },
} as const;

export function ProfileView({
  lang,
  user,
  onBack,
  onSessionExpired,
  onProfileUpdated,
}: ProfileViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [fullNameEn, setFullNameEn] = useState(user.fullNameEn ?? '');
  const [username, setUsername] = useState(user.username ?? '');
  const [email, setEmail] = useState(user.email);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [modal, setModal] = useState<{
    variant: 'success' | 'error';
    title: string;
    message: string;
  } | null>(null);

  const fullNameRef = useRef<HTMLInputElement | null>(null);
  const fullNameEnRef = useRef<HTMLInputElement | null>(null);
  const usernameRef = useRef<HTMLInputElement | null>(null);
  const emailRef = useRef<HTMLInputElement | null>(null);

  const t = UI_STRINGS[lang];
  const copy = COPY[lang];

  const handleSubmit = async () => {
    const nextErrors: Record<string, string> = {};
    if (fullName.trim().length < 2) nextErrors.fullName = copy.requiredFullName;
    const enErr = validateEnglishName(fullNameEn, lang);
    if (enErr) nextErrors.fullNameEn = enErr;
    if (username.trim().length < 2) nextErrors.username = copy.requiredUsername;
    if (!email.trim()) nextErrors.email = copy.requiredEmail;

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors);
      setModal({
        variant: 'error',
        title: copy.errorTitle,
        message: copy.errorMsg,
      });
      return;
    }

    try {
      const updated = await updateOwnProfile({ fullName, fullNameEn, username, email }, lang);
      setErrors({});
      onProfileUpdated(updated);
      setModal({
        variant: 'success',
        title: copy.successTitle,
        message: copy.successMsg,
      });
    } catch (err) {
      if (err instanceof ApiProblemError && err.status === 401) {
        onSessionExpired();
        return;
      }
      const apiErr = err instanceof ApiProblemError ? err : null;
      setModal({
        variant: 'error',
        title: apiErr?.title ?? copy.errorTitle,
        message: apiErr?.message ?? copy.errorMsg,
      });
    }
  };

  const handleCloseModal = () => {
    const current = modal;
    setModal(null);
    if (current?.variant === 'success') {
      onBack();
    } else if (errors.fullName) {
      fullNameRef.current?.focus();
    } else if (errors.fullNameEn) {
      fullNameEnRef.current?.focus();
    } else if (errors.username) {
      usernameRef.current?.focus();
    } else if (errors.email) {
      emailRef.current?.focus();
    }
  };

  return (
    <>
      <StandaloneFormPage
        modeBadgeLabel={copy.badge}
        formTitle={copy.title}
        formSubtitle={copy.subtitle}
        backButtonLabel={copy.backBtn}
        submitButtonLabel={copy.submitBtn}
        cancelButtonLabel={copy.cancelBtn}
        onBack={onBack}
        onCancel={onBack}
        onSubmit={() => {
          void handleSubmit();
        }}
      >
        <div className="form-grid-2">
          <FormField
            id="profile-fullname"
            label={copy.fullNameLabel}
            required
            error={errors.fullName}
          >
            <TextInput
              ref={fullNameRef}
              id="profile-fullname"
              value={fullName}
              hasError={Boolean(errors.fullName)}
              onChange={(e) => {
                setFullName(e.target.value);
                setErrors((prev) => ({ ...prev, fullName: '' }));
              }}
            />
          </FormField>

          <FormField
            id="profile-fullname-en"
            label={copy.fullNameEnLabel}
            required
            error={errors.fullNameEn}
          >
            <TextInput
              ref={fullNameEnRef}
              id="profile-fullname-en"
              ltrCode
              englishOnly
              placeholder="e.g. Mohammed Al-Maqtari"
              value={fullNameEn}
              hasError={Boolean(errors.fullNameEn)}
              onChange={(e) => {
                setFullNameEn(e.target.value);
                setErrors((prev) => ({ ...prev, fullNameEn: '' }));
              }}
            />
          </FormField>

          <FormField
            id="profile-username"
            label={copy.usernameLabel}
            required
            error={errors.username}
          >
            <TextInput
              ref={usernameRef}
              id="profile-username"
              ltrCode
              value={username}
              hasError={Boolean(errors.username)}
              onChange={(e) => {
                setUsername(e.target.value);
                setErrors((prev) => ({ ...prev, username: '' }));
              }}
            />
          </FormField>

          <FormField
            id="profile-email"
            label={copy.emailLabel}
            required
            error={errors.email}
          >
            <TextInput
              ref={emailRef}
              id="profile-email"
              type="email"
              ltrCode
              value={email}
              hasError={Boolean(errors.email)}
              onChange={(e) => {
                setEmail(e.target.value);
                setErrors((prev) => ({ ...prev, email: '' }));
              }}
            />
          </FormField>
        </div>
      </StandaloneFormPage>

      <CentralModalDialog
        isOpen={modal !== null}
        variant={modal?.variant ?? 'info'}
        title={modal?.title ?? ''}
        message={modal?.message ?? ''}
        confirmLabel={t.modalConfirmBtn}
        closeAriaLabel={t.modalCloseAria}
        onConfirm={handleCloseModal}
      />
    </>
  );
}
