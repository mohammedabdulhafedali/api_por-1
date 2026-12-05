import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { AuthenticatedUser } from '../api/authApi';
import { SIDEBAR_GROUPS } from '../constants/uiBaseline';
import { CentralModalDialog, StandaloneFormPage } from '../components/ui';

const user: AuthenticatedUser = { id: 'demo', fullName: 'مستخدم تجريبي', email: 'demo@example.test', isActive: true, authProvider: 'LocalIdentity', roles: [], permissions: [] };
beforeEach(() => {
  localStorage.clear();
  document.documentElement.lang = 'ar';
  document.documentElement.dir = 'rtl';
  document.documentElement.setAttribute('data-theme', 'light');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ items: [], totalCount: 0, unreadCount: 0 }), { status: 200 })));
});
afterEach(() => vi.unstubAllGlobals());

it('shows the current Arabic shell and an explicit empty-permissions state', () => {
  render(<App initialAuthenticatedUser={user} />);
  expect(document.documentElement.dir).toBe('rtl');
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  expect(screen.getByText('لا توجد صلاحيات مسندة')).toBeVisible();
  expect(screen.queryByRole('button', { name: /الأدوار والصلاحيات/ })).not.toBeInTheDocument();
});

it('switches language through the current dropdown and persists direction and preference', () => {
  render(<App initialAuthenticatedUser={user} />);
  fireEvent.click(screen.getByRole('button', { name: 'تبديل لغة الواجهة' }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'English' }));
  expect(document.documentElement.lang).toBe('en');
  expect(document.documentElement.dir).toBe('ltr');
  expect(localStorage.getItem('api_gov_ui_lang')).toBe('en');
  fireEvent.click(screen.getByRole('button', { name: 'Switch interface language' }));
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'العربية' }));
  expect(document.documentElement.dir).toBe('rtl');
});

it('persists light and dark themes while retaining the signed-in session', () => {
  render(<App initialAuthenticatedUser={user} />);
  const toggle = screen.getByRole('button', { name: 'تبديل المظهر النهاري/الليلي' });
  fireEvent.click(toggle);
  expect(localStorage.getItem('api_gov_ui_theme')).toBe('dark');
  expect(screen.getByTestId('authenticated-user-pill')).toBeVisible();
  fireEvent.click(toggle);
  expect(document.documentElement.getAttribute('data-theme')).toBe('light');
});

it('filters navigation by explicit permissions and expands one permitted group at a time', () => {
  render(<App initialAuthenticatedUser={{ ...user, permissions: ['company_systems.view', 'routes.view'] }} />);
  const systems = screen.getByRole('button', { name: /الأنظمة والجهات/ });
  const settings = screen.getAllByRole('button', { name: /الإعدادات/ }).find(button => button.hasAttribute('data-nav-group'))!;
  if (systems.getAttribute('aria-expanded') !== 'true') fireEvent.click(systems);
  fireEvent.click(settings);
  expect(settings).toHaveAttribute('aria-expanded', 'true');
  expect(systems).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('button', { name: /مسارات الاعتماد/ })).toBeVisible();
  expect(screen.queryByRole('button', { name: /الإدارة/ })).not.toBeInTheDocument();
  expect(SIDEBAR_GROUPS.map(group => group.id)).toEqual(['systems', 'settings', 'administration', 'api-documents', 'integrations']);
});

it('opens and closes the mobile drawer at a mobile viewport', () => {
  const width = window.innerWidth;
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
  try {
    render(<App initialAuthenticatedUser={user} />);
    const sidebar = screen.getByLabelText('Sidebar Navigation');
    const toggle = screen.getByRole('button', { name: 'فتح/إغلاق القائمة الجانبية' });
    fireEvent.click(toggle);
    expect(sidebar.className).toContain('mobile-open');
    fireEvent.click(toggle);
    expect(sidebar.className).not.toContain('mobile-open');
  } finally { Object.defineProperty(window, 'innerWidth', { configurable: true, value: width }); }
});

it.each(['success', 'warning', 'error', 'confirm', 'info'] as const)('renders the central %s dialog and supports confirming it', variant => {
  const confirm = vi.fn();
  const cancel = vi.fn();
  render(<CentralModalDialog isOpen variant={variant} title="نتيجة تجريبية" message="تفاصيل تجريبية" confirmLabel="متابعة" cancelLabel="إلغاء" onConfirm={confirm} onCancel={cancel} />);
  expect(screen.getByRole('dialog')).toBeVisible();
  expect(screen.getByText('تفاصيل تجريبية')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'متابعة' }));
  expect(confirm).toHaveBeenCalledOnce();
});

it('keeps create/edit forms standalone and invokes submission and navigation', () => {
  const submit = vi.fn();
  const back = vi.fn();
  render(<StandaloneFormPage formTitle="نموذج تجريبي" backButtonLabel="عودة" submitButtonLabel="حفظ" cancelButtonLabel="إلغاء" onBack={back} onCancel={back} onSubmit={submit}><label>اسم تجريبي<input /></label></StandaloneFormPage>);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('اسم تجريبي'), { target: { value: 'بيانات محفوظة' } });
  fireEvent.click(screen.getByRole('button', { name: 'حفظ' }));
  expect(submit).toHaveBeenCalledOnce();
  expect(screen.getByLabelText('اسم تجريبي')).toHaveValue('بيانات محفوظة');
  fireEvent.click(screen.getByRole('button', { name: 'عودة' }));
  expect(back).toHaveBeenCalledOnce();
});
