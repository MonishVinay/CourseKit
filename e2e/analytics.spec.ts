import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const DIST_DIR = path.resolve(process.cwd(), 'apps/web/dist');

function mimeType(filePath: string): string {
  if (filePath.endsWith('.js')) return 'application/javascript; charset=utf-8';
  if (filePath.endsWith('.css')) return 'text/css; charset=utf-8';
  return 'text/html; charset=utf-8';
}

test.describe('GA4 Production Analytics & Privacy Guards', () => {
  test('pushes genuine Arguments objects, transmits sanitized collection events when opted in, and blocks sensitive/opted-out traffic', async ({
    browser,
  }) => {
    const context = await browser.newContext();
    const collectedEvents: { cmd: string; payload: Record<string, unknown> }[] = [];
    let gtagScriptLoads = 0;

    await context.route('https://coursekit-bphc.onrender.com/**', async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/config') {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            googleEnabled: true,
            devAuthEnabled: false,
            allowedDomain: 'hyderabad.bits-pilani.ac.in',
          }),
        });
      }
      if (url.pathname.startsWith('/api/')) {
        return route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'UNAUTHENTICATED' }),
        });
      }
      let filePath = path.join(DIST_DIR, url.pathname === '/' ? 'index.html' : url.pathname);
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      return route.fulfill({
        status: 200,
        contentType: mimeType(filePath),
        body: fs.readFileSync(filePath),
      });
    });

    // Simulate Google's gtag.js behavior: strictly reject plain Arrays and only accept [object Arguments]
    await context.route('https://www.googletagmanager.com/gtag/js**', async (route) => {
      gtagScriptLoads++;
      return route.fulfill({
        status: 200,
        contentType: 'application/javascript; charset=utf-8',
        body: `
          (function () {
            var dl = window.dataLayer || [];
            function processItem(item) {
              if (Object.prototype.toString.call(item) !== '[object Arguments]') return;
              var args = Array.prototype.slice.call(item);
              if (args[0] === 'event' && args[1] === 'page_view') {
                fetch('https://www.google-analytics.com/g/collect?tid=G-7VJ6QJTVDK&dl=' + encodeURIComponent(args[2].page_location || ''), { method: 'POST', body: JSON.stringify(args[2]) });
              }
            }
            for (var i = 0; i < dl.length; i++) processItem(dl[i]);
            var origPush = dl.push.bind(dl);
            dl.push = function (item) {
              processItem(item);
              return origPush(item);
            };
          })();
        `,
      });
    });

    await context.route('https://www.google-analytics.com/g/collect**', async (route) => {
      const body = route.request().postData();
      if (body) {
        collectedEvents.push({ cmd: 'page_view', payload: JSON.parse(body) });
      }
      return route.fulfill({ status: 204, body: '' });
    });

    const page = await context.newPage();
    await page.goto('https://coursekit-bphc.onrender.com/?utm_source=whatsapp', {
      waitUntil: 'networkidle',
      referer: 'https://www.google.com/search?q=bits+secret',
    });

    await expect.poll(() => gtagScriptLoads).toBe(1);
    await expect.poll(() => collectedEvents.length).toBe(1);
    expect(collectedEvents[0].payload).toEqual({
      page_title: 'Coursekit — BITS Hyderabad Timetable Planner',
      page_location: 'https://coursekit-bphc.onrender.com/',
      page_path: '/',
      page_referrer: 'https://www.google.com',
    });

    // Verify all command items in window.dataLayer are genuine [object Arguments]
    const tags = await page.evaluate(() => {
      const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer ?? [];
      return dl.slice(0, 8).map((x) => Object.prototype.toString.call(x));
    });
    expect(tags.every((t) => t === '[object Arguments]')).toBe(true);

    // Verify opting out disables future collection across reloads
    await page.getByTestId('analytics-consent-toggle').click();
    const pageOptedOut = await context.newPage();
    await pageOptedOut.goto('https://coursekit-bphc.onrender.com/', { waitUntil: 'networkidle' });
    expect(gtagScriptLoads).toBe(1);
    expect(collectedEvents.length).toBe(1);
    await pageOptedOut.close();

    // Verify OAuth / sensitive error URLs never load the tag even if re-enabled
    await page.getByTestId('analytics-consent-toggle').click();
    const pageSensitive = await context.newPage();
    await pageSensitive.goto('https://coursekit-bphc.onrender.com/login?authError=oauth_secret', {
      waitUntil: 'networkidle',
    });
    await expect(pageSensitive.locator('script[data-coursekit-ga]')).toHaveCount(0);
    expect(gtagScriptLoads).toBe(1);
    await pageSensitive.close();

    await context.close();
  });
});
