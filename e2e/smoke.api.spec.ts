import { test, expect } from '@playwright/test';

test.describe('API smoke', () => {
  test('health endpoint reports service up', async ({ request }) => {
    const res = await request.get('/api/health');
    // Allow one deploy lag after introducing /api/health
    if (res.status() === 404) {
      test.skip(true, '/api/health not deployed on this target yet');
    }
    expect(res.status(), await res.text()).toBeLessThan(500);
    const body = await res.json();
    expect(body.service).toBe('bitnbolt.in');
    expect(body).toHaveProperty('db');
    expect(body).toHaveProperty('ts');
  });

  test('public settings respond', async ({ request }) => {
    const res = await request.get('/api/settings/public');
    if (res.status() === 404) {
      test.skip(true, '/api/settings/public not deployed on this target yet');
    }
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.settings).toBeTruthy();
    expect(typeof body.settings.guestCheckoutEnabled).toBe('boolean');
  });

  test('products list responds', async ({ request }) => {
    const res = await request.get('/api/products?pageSize=1');
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    expect(Array.isArray(body.items)).toBeTruthy();
  });

  test('admin session rejects unauthenticated', async ({ request }) => {
    const res = await request.get('/api/admin/session');
    expect(res.status()).toBe(401);
  });

  test('vendor session rejects unauthenticated', async ({ request }) => {
    const res = await request.get('/api/vendor/session');
    expect(res.status()).toBe(401);
  });
});
