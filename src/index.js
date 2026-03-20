require('dotenv').config();

const express = require('express');
const config = require('./config');
const { checkTickets, closeBrowser } = require('./scraper');
const { alertTicketsAvailable } = require('./notifier');

const app = express();

// ── State ─────────────────────────────────────────────────────────────────────
let state = {
  status: 'watching',
  lastChecked: null,
  lastResult: null,
  alertsSent: 0,
  pollCount: 0,
  startedAt: new Date().toISOString(),
};

const ALERT_COOLDOWN_MS = 5 * 60 * 1000;
let lastAlertAt = null;

// ── Poll ──────────────────────────────────────────────────────────────────────
async function poll() {
  state.pollCount++;
  const result = await checkTickets();
  state.lastChecked = new Date().toISOString();
  state.lastResult = result;

  if (result.available === null) {
    state.status = 'error';
    console.error(`[Poll #${state.pollCount}] ERROR: ${result.error}`);
    return;
  }

  if (result.available) {
    state.status = 'available';
    console.log(`\n${'═'.repeat(60)}`);
    console.log(`🏏  TICKETS LIVE! "${result.linkText}" → ${result.ticketUrl}`);
    console.log(`${'═'.repeat(60)}\n`);

    const now = Date.now();
    const canAlert = !lastAlertAt || now - lastAlertAt > ALERT_COOLDOWN_MS;
    if (canAlert) {
      lastAlertAt = now;
      state.alertsSent++;
      await alertTicketsAvailable({ ticketUrl: result.ticketUrl, matchedKeyword: result.linkText });
    } else {
      const cooldownLeft = Math.round((ALERT_COOLDOWN_MS - (now - lastAlertAt)) / 1000);
      console.log(`[Poll] Cooldown active — ${cooldownLeft}s remaining`);
    }
  } else {
    state.status = 'watching';
    console.log(`[Poll #${state.pollCount}] ${result.reason}`);
  }
}

// ── Polling ───────────────────────────────────────────────────────────────────
let pollTimer = null;

function startPolling() {
  const intervalMs = config.pollIntervalSeconds * 1000;
  console.log(`[Watcher] Scanning https://www.royalchallengers.com every ${config.pollIntervalSeconds}s`);
  poll();
  pollTimer = setInterval(poll, intervalMs);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
}

// ── API ───────────────────────────────────────────────────────────────────────
app.get('/', (_req, res) => {
  res.json({
    service: 'rcb-ticket-watcher',
    ...state,
    pollIntervalSeconds: config.pollIntervalSeconds,
  });
});

app.get('/check-now', async (_req, res) => {
  const result = await checkTickets();
  res.json(result);
});

// Show scraped page text from last poll (both sources)
app.get('/page-text', (_req, res) => {
  const r = state.lastResult;
  if (!r) return res.json({ error: 'No poll result yet' });

  const out = [
    '=== MAIN SITE (www.royalchallengers.com) ===',
    r.mainPageText || '(no text captured)',
    '',
    '=== TICKETS ROUTE (/tickets) ===',
    r.routePageText || '(no text captured)',
  ].join('\n');

  res.type('text/plain').send(out);
});

// ── Boot ──────────────────────────────────────────────────────────────────────
app.listen(config.port, () => {
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`  RCB Ticket Watcher`);
  console.log(`  Status:       http://localhost:${config.port}/`);
  console.log(`  Manual check: http://localhost:${config.port}/check-now`);
  console.log(`${'─'.repeat(60)}\n`);
  startPolling();
});

// ── Graceful shutdown ─────────────────────────────────────────────────────────
async function shutdown() {
  console.log('\n[Watcher] Shutting down...');
  stopPolling();
  await closeBrowser();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
