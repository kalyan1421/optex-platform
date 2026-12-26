import { expect, test, type Page } from '@playwright/test';
import { interactive } from './lib/interactive';

/**
 * On a slow connection a form can be filled in before its scripts arrive. The
 * text used to vanish with the next key pressed, and the sign-in page showed no
 * form at all until then.
 */

/** Opens [path] with the scripts held back, as on a slow phone; answers how to let them in. */
async function openWithoutScripts(page: Page, path: string): Promise<() => void> {
  let letIn = () => {};
  const held = new Promise<void>((resolve) => (letIn = resolve));
  await page.route(/\.m?js(\?|$)/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(path, { waitUntil: 'commit' });
  return letIn;
}

test('sign-in keeps an email typed before the page was ready', async ({ page }) => {
  const letIn = await openWithoutScripts(page, '/login?redirect=%2Fcheckout');
  const email = page.locator('#login-email');
  await email.fill('early@optex-test.local');
  letIn();
  await interactive(email);
  await page.locator('#login-password').fill('some-password');
  await expect(email).toHaveValue('early@optex-test.local');
  await expect(page.getByText('Sign in to check out.')).toBeVisible();

  const sent = page.waitForRequest((r) => r.url().endsWith('/auth/login'));
  await page.route('**/auth/login', (route) => route.abort());
  await page.getByRole('button', { name: /sign in/i }).click();
  expect((await sent).postDataJSON()).toEqual({
    email: 'early@optex-test.local',
    password: 'some-password',
  });
});

test('sign-up keeps the name and the agreement', async ({ page }) => {
  const letIn = await openWithoutScripts(page, '/signup');
  const agreed = page.getByRole('checkbox', { name: /I agree to the Terms/ });
  await page.locator('#signup-name').fill('Early Customer');
  await agreed.check();
  letIn();
  await interactive(page.locator('#signup-email'));
  await page.locator('#signup-email').fill('early@optex-test.local');
  await expect(page.locator('#signup-name')).toHaveValue('Early Customer');
  await expect(agreed).toBeChecked();
});

test('the contact form keeps a message', async ({ page }) => {
  const letIn = await openWithoutScripts(page, '/contact');
  await page.locator('#contact-message').fill('Do you fit lenses to my own frame?');
  letIn();
  await interactive(page.locator('#contact-name'));
  await page.locator('#contact-name').fill('Early Customer');
  await expect(page.locator('#contact-message')).toHaveValue('Do you fit lenses to my own frame?');
});

/** A press the page could not handle yet reloaded it: the form came back empty, with no message. */
for (const { path, field, button } of [
  { path: '/login', field: '#login-email', button: /^sign in$/i },
  { path: '/signup', field: '#signup-email', button: /^create account$/i },
  { path: '/forgot-password', field: '#forgot-email', button: /^send reset link$/i },
  { path: '/contact', field: '#contact-email', button: /^send message$/i },
  { path: '/faq', field: '#newsletter-email', button: /^subscribe$/i },
]) {
  test(`${path}: the ${field} form cannot be sent before the page is ready`, async ({ page }) => {
    const letIn = await openWithoutScripts(page, path);
    const box = page.locator(field);
    const send = page.locator('form', { has: box }).getByRole('button', { name: button });
    await box.fill('early@optex-test.local');
    await expect(send).toBeDisabled();
    await box.press('Enter');
    letIn();
    await expect(send).toBeEnabled();
    await expect(box).toHaveValue('early@optex-test.local');
    expect(new URL(page.url()).search).toBe('');
  });
}

test('a search sent before the page was ready still searches', async ({ page }) => {
  await openWithoutScripts(page, '/search');
  await page.locator('#search-page-box').fill('round');
  const form = page.locator('form', { has: page.locator('#search-page-box') });
  await form.getByRole('button', { name: /^search$/i }).click();
  await expect(page).toHaveURL(/\/search\?q=round$/);
  await expect(page.getByText(/round/i).first()).toBeVisible();
});
