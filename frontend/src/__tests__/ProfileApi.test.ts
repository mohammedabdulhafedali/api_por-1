import { afterEach, expect, it, vi } from 'vitest';
import { updateOwnProfile } from '../api/authApi';

afterEach(() => vi.unstubAllGlobals());

it('saves both profile names with CSRF and the authenticated session', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(new Response(JSON.stringify({ token: 'synthetic-csrf', headerName: 'X-CSRF-TOKEN' }), { status: 200 }))
    .mockResolvedValueOnce(new Response(JSON.stringify({ fullName: 'مستخدم تجريبي', fullNameEn: 'Demo User' }), { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
  const updated = await updateOwnProfile({ fullName: ' مستخدم تجريبي ', fullNameEn: ' Demo User ', username: ' demo.user ', email: ' demo@example.test ' }, 'ar');
  const [url, request] = fetchMock.mock.calls[1];
  expect(url).toBe('/api/v1/me');
  expect(request.credentials).toBe('include');
  expect(request.method).toBe('PATCH');
  expect(request.headers['X-CSRF-TOKEN']).toBe('synthetic-csrf');
  expect(JSON.parse(request.body)).toEqual({ fullName: 'مستخدم تجريبي', fullNameEn: 'Demo User', username: 'demo.user', email: 'demo@example.test' });
  expect(updated.fullNameEn).toBe('Demo User');
});
