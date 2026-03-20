const puppeteer = require('puppeteer');
const config = require('./config');

const MAIN_SITE = 'https://www.royalchallengers.com';

let browser = null;
// Discovered ticket URL — starts null, gets populated by discoverTicketUrl()
let discoveredTicketUrl = null;

async function getBrowser() {
  if (!browser || !browser.connected) {
    browser = await puppeteer.launch({
      headless: 'new',
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage', // required on Railway/Linux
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
 * Scrapes the RCB main nav to find a "Tickets" menu link.
 * Returns the href if found, null otherwise.
 */
async function discoverTicketUrl() {
  let page = null;
  try {
    page = await newTrackedPage();
    await page.goto(MAIN_SITE, { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    // Find all <a> tags whose text or href contains "ticket"
    const found = await page.evaluate(() => {
      const anchors = Array.from(document.querySelectorAll('a'));
      for (const a of anchors) {
        const text = (a.innerText || '').toLowerCase();
        const href = (a.href || '').toLowerCase();
        if (text.includes('ticket') || href.includes('ticket')) {
          return a.href; // absolute URL from the browser
        }
      }
      return null;
    });

    if (found) {
      console.log(`[Discovery] Found ticket link in nav: ${found}`);
    } else {
      console.log(`[Discovery] No "ticket" link found in nav on ${MAIN_SITE}`);
    }

    return found;
  } catch (err) {
    console.error('[Discovery] Error scraping nav:', err.message);
    return null;
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

/**
 * Returns:
 *   { available: true,  url, matchedKeyword, pageText }  — tickets found
 *   { available: false, url, reason, pageText }           — not yet
 *   { available: null,  url, error }                      — page error
 */
async function checkTickets() {
  // Use discovered URL > env config URL
  const url = discoveredTicketUrl || config.ticketUrl;
  let page = null;

  try {
    page = await newTrackedPage();
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 });
    await new Promise(r => setTimeout(r, 2000));

    const finalUrl = page.url();
    const pageText = await page.evaluate(() => document.body.innerText.toLowerCase());

    // 1. Check for any unavailable keyword first — strong negative signal
    for (const keyword of config.unavailableKeywords) {
      if (pageText.includes(keyword)) {
        return { available: false, url: finalUrl, reason: `Found "${keyword}" on page`, pageText };
      }
    }

    // 2. Check for positive availability keywords
    for (const keyword of config.availableKeywords) {
      if (pageText.includes(keyword)) {
        return { available: true, url: finalUrl, matchedKeyword: keyword, pageText };
      }
    }

    // 3. Neither — do NOT alert, stay quiet
    return {
      available: false,
      url: finalUrl,
      reason: 'No known keywords found — check /page-text to calibrate',
      pageText,
    };
  } catch (err) {
    browser = null;
    return { available: null, url, error: err.message };
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

async function closeBrowser() {
  if (browser) await browser.close().catch(() => {});
  browser = null;
}

function getDiscoveredUrl() {
  return discoveredTicketUrl;
}

async function runDiscovery() {
  discoveredTicketUrl = await discoverTicketUrl();
  return discoveredTicketUrl;
}

module.exports = { checkTickets, closeBrowser, runDiscovery, getDiscoveredUrl };
