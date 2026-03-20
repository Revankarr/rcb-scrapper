const puppeteer = require('puppeteer');

const MAIN_SITE = 'https://www.royalchallengers.com';

let browser = null;

async function getBrowser() {
  if (!browser || !browser.connected) {
    browser = await puppeteer.launch({
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    });
  }
  return browser;
}

async function newTrackedPage() {
  const b = await getBrowser();
  const page = await b.newPage();

  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (['image', 'font', 'media', 'stylesheet'].includes(req.resourceType())) {
      req.abort();
    } else {
      req.continue();
    }
  });

  await page.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
  );

  return page;
}

/**
 * Every poll: visits https://www.royalchallengers.com and checks whether
 * a "Tickets" link has appeared anywhere on the page (nav, banner, body).
 *
 * Returns:
 *   { available: true,  ticketUrl, linkText }  — link appeared, go book!
 *   { available: false, reason }               — no ticket link yet
 *   { available: null,  error }                — page load error
 */
async function checkTickets() {
  let page = null;
  try {
    page = await newTrackedPage();
    await page.goto(MAIN_SITE, { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    const result = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      for (const a of anchors) {
        const text = (a.innerText || '').toLowerCase().trim();
        const href = (a.href || '').toLowerCase();
        if (text.includes('ticket') || href.includes('ticket')) {
          return { found: true, href: a.href, linkText: a.innerText.trim() };
        }
      }
      return { found: false };
    });

    if (result.found) {
      return { available: true, ticketUrl: result.href, linkText: result.linkText };
    }

    return { available: false, reason: 'No ticket link on page — not on sale yet' };
  } catch (err) {
    browser = null;
    return { available: null, error: err.message };
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

async function closeBrowser() {
  if (browser) await browser.close().catch(() => {});
  browser = null;
}

module.exports = { checkTickets, closeBrowser };
