import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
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

/**
 * The React inside Next.js 15.5 lost its place when it had to wait for a piece
 * of the page and that piece came a moment later. It then took the page for a
 * different one and built all of it again, so what had been typed was gone. It
 * needs a wait of a few milliseconds at the right moment, which a slow phone
 * meets in about 1 of 100 page loads and a test hardly ever. So this runs that
 * React by itself and makes the wait. `patches/next@….patch` holds the fix.
 */
test('React goes on in the same page after a short wait', async ({ page }) => {
  const next = createRequire(import.meta.url).resolve('next/package.json');
  const root = path.join(path.dirname(next), 'dist/compiled');
  const files = {
    react: 'react/cjs/react.production.js',
    scheduler: 'scheduler/cjs/scheduler.production.js',
    'react-dom': 'react-dom/cjs/react-dom.production.js',
    client: 'react-dom/cjs/react-dom-client.production.js',
  };
  const modules = Object.entries(files).map(
    ([name, file]) =>
      `${JSON.stringify(name)}: (module, exports, require, process) => {${readFileSync(path.join(root, file), 'utf8')}}`,
  );
  await page.setContent('<div id="root"><main><p>Contact</p><input id="box"></main></div>');
  await page.locator('#box').fill('typed early');
  await page.addScriptTag({
    content: `
      const made = {}, code = {${modules.join(',')}};
      const need = (id) => {
        const name = id.split('/').pop();
        if (!made[name]) {
          const module = { exports: (made[name] = {}) };
          code[name](module, module.exports, need, { env: { NODE_ENV: 'production' } });
          made[name] = module.exports;
        }
        return made[name];
      };
      const React = need('react'), h = React.createElement;
      const Content = () => {
        React.useEffect(() => { window.started = true; }, []);
        return [h('p', { key: 1 }, 'Contact'), h('input', { key: 2, id: 'box' })];
      };
      window.faults = [];
      // The part inside <main>, as Next.js hands it over: not there yet when
      // React asks for it, there (status "fulfilled") a moment later.
      let arrive;
      const piece = new Promise((resolve) => { arrive = resolve; });
      piece.status = 'pending';
      const late = {
        $$typeof: Symbol.for('react.lazy'),
        _payload: piece,
        _init: () => {
          if (piece.status === 'fulfilled') return h(Content);
          window.waited = true;
          queueMicrotask(() => { piece.status = 'fulfilled'; arrive(); });
          throw piece;
        },
      };
      // In a transition, as Next.js does it: only then does React wait and resume.
      React.startTransition(() => {
        need('client').hydrateRoot(document.getElementById('root'), h('main', null, late), {
          onRecoverableError: (e) => window.faults.push(e.message),
        });
      });`,
  });
  await page.waitForFunction('window.started');
  expect(await page.evaluate('window.waited')).toBe(true);
  expect(await page.evaluate('window.faults')).toEqual([]);
  await expect(page.locator('#box')).toHaveValue('typed early');
});
