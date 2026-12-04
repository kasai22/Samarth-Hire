import { expect, test } from '@playwright/test';
import { ADMIN, APP } from '../playwright.config';

// Enterprise E5: billing pages need a session; the payment webhook refuses anything unsigned and
// does not exist on the admin host. (Paid journeys need accounts on the hosted dev project, D-89;
// the database suite covers payment, webhook and credit rules end to end.)
test.describe('billing and payments', () => {
  test('billing, order, receipt and checkout pages require sign-in', async ({ page }) => {
    const id = '00000000-0000-0000-0000-000000000000';
    for (const path of ['/billing', `/billing/orders/${id}`, `/billing/receipts/${id}`, `/jobs/${id}/checkout`]) {
      await page.goto(`${APP}${path}`);
      await expect(page).toHaveURL(/\/login/);
    }
  });

  test('the webhook refuses unsigned and wrongly signed deliveries', async ({ request }) => {
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_x', order_id: 'order_x', amount: 47082, currency: 'INR' } } } });
    const unsigned = await request.post(`${APP}/api/v1/payments/webhook`, { data: body, headers: { 'content-type': 'application/json' } });
    expect(unsigned.status()).toBe(400);
    expect(await unsigned.json()).toEqual({ result: 'invalid_signature' });
    const forged = await request.post(`${APP}/api/v1/payments/webhook`, {
      data: body,
      headers: { 'content-type': 'application/json', 'x-razorpay-signature': 'a'.repeat(64), 'x-razorpay-event-id': 'evt_forged' },
    });
    expect(forged.status()).toBe(400);
  });

  test('the webhook does not exist on the admin host', async ({ page }) => {
    // The browser resolves admin.localhost (the API client does not); a GET reaches the same routing.
    const res = await page.goto(`${ADMIN}/api/v1/payments/webhook`);
    expect(res?.status()).toBe(404);
  });

  test('the admin price list requires an admin session', async ({ page }) => {
    await page.goto(`${ADMIN}/packages`);
    await expect(page).toHaveURL(/\/login/);
  });
});
