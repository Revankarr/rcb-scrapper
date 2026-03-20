const puppeteer = require('puppeteer');

const MAIN_SITE = 'https://www.royalchallengers.com';
const TICKET_ROUTE = 'https://www.royalchallengers.com/tickets';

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

// Check main site for a ticket link in the nav/page
async function checkMainSite() {
  let page = null;
  try {
    page = await newTrackedPage();
    await page.goto(MAIN_SITE, { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    return await page.evaluate(() => {
      const pageText = document.body.innerText;
      const anchors = Array.from(document.querySelectorAll('a'));
      for (const a of anchors) {
        const text = (a.innerText || '').toLowerCase().trim();
        const href = (a.href || '').toLowerCase();
        if (text.includes('ticket') || href.includes('ticket')) {
          return { found: true, href: a.href, linkText: a.innerText.trim(), pageText };
        }
      }
      return { found: false, pageText };
    });
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

// Check /tickets route directly — fires if it stops redirecting to merchandise
async function checkTicketRoute() {
  let page = null;
  try {
    page = await newTrackedPage();
    await page.goto(TICKET_ROUTE, { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    const finalUrl = page.url();
    // If it redirected away from the ticket route (e.g. to /merchandise), not available
    if (!finalUrl.includes('ticket')) {
      return { found: false };
    }

    // Still on a ticket URL — check for buy/book signals
    const { hasTicketContent, pageText } = await page.evaluate(() => {
      const text = document.body.innerText.toLowerCase();
      return {
        hasTicketContent: (
          text.includes('buy') ||
          text.includes('book') ||
          text.includes('add to cart') ||
          text.includes('select')
        ),
        pageText: document.body.innerText,
      };
    });

    return hasTicketContent
      ? { found: true, href: finalUrl, linkText: 'Tickets page is live', pageText }
      : { found: false, pageText };
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

/**
 * Runs both checks in parallel. Either one triggering counts as available.
 *
 * Returns:
 *   { available: true,  ticketUrl, linkText }
 *   { available: false, reason }
 *   { available: null,  error }
 */
async function checkTickets() {
  try {
    const [mainResult, routeResult] = await Promise.allSettled([
      checkMainSite(),
      checkTicketRoute(),
    ]);

    const main = mainResult.status === 'fulfilled' ? mainResult.value : { found: false };
    const route = routeResult.status === 'fulfilled' ? routeResult.value : { found: false };

    if (main.found) {
      return { available: true, ticketUrl: main.href, linkText: main.linkText, mainPageText: main.pageText, routePageText: route.pageText };
    }
    if (route.found) {
      return { available: true, ticketUrl: route.href, linkText: route.linkText, mainPageText: main.pageText, routePageText: route.pageText };
    }

    return { available: false, reason: 'No ticket link on main site and /tickets still redirecting', mainPageText: main.pageText, routePageText: route.pageText };
  } catch (err) {
    browser = null;
    return { available: null, error: err.message };
  }
}

async function closeBrowser() {
  if (browser) await browser.close().catch(() => {});
  browser = null;
}

module.exports = { checkTickets, closeBrowser };
