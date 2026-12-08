import { test, expect } from '@playwright/test';

test.describe('Customer UI smoke', () => {
  test('home page loads', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/bitnbolt|iot|electronics/i);
    await expect(page.locator('body')).toBeVisible();
  });

  test('sign-in page renders', async ({ page }) => {
    await page.goto('/auth/signin');
    await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
    await expect(page.locator('input[type="email"], input[name="email"]').first()).toBeVisible();
  });

  test('shop page loads', async ({ page }) => {
    await page.goto('/product');
    await expect(page.locator('body')).toBeVisible();
    await expect(page).not.toHaveURL(/auth\/signin/);
  });

  test('cart page loads', async ({ page }) => {
    await page.goto('/cart');
    await expect(page.locator('body')).toBeVisible();
  });

  test('checkout page is reachable', async ({ page }) => {
    await page.goto('/checkout');
    await expect(page.locator('body')).toBeVisible();
  });
});
