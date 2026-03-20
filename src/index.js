require('dotenv').config();

const express = require('express');
const cron = require('node-cron');
const config = require('./config');
const { checkTickets, closeBrowser, runDiscovery, getDiscoveredUrl } = require('./scraper');
const { alertTicketsAvailable } = require('./notifier');

const app = express();

// ── State ─────────────────────────────────────────────────────────────────────
let state = {
  status: 'watching',       // 'watching' | 'available' | 'error'
  lastChecked: null,
  lastResult: null,
  alertsSent: 0,
  pollCount: 0,
  startedAt: new Date().toISOString(),
};

// Cooldown: don't spam alerts. Send at most 1 alert per N minutes.
const ALERT_COOLDOWN_MS = 5 * 60 * 1000; // 5 minutes
let lastAlertAt = null;

// ── Core poll logic ───────────────────────────────────────────────────────────
async function poll() {
  state.pollCount++;
  const result = await checkTickets();
  state.lastChecked = new Date().toISOString();
  state.lastResult = result;

  if (result.available === null) {
    // Scraper error
    state.status = 'error';
    console.error(`[Poll #${state.pollCount}] ERROR: ${result.error}`);
    return;
  }

  if (result.available) {
    state.status = 'available';
    console.log(`\n${'═'.repeat(60)}`);
    console.log(`🏏  TICKETS AVAILABLE! Keyword: "${result.matchedKeyword}"`);
    console.log(`    URL: ${result.url}`);
    console.log(`${'═'.repeat(60)}\n`);

    // Cooldown check — avoid spamming if tickets flicker
    const now = Date.now();
    const canAlert = !lastAlertAt || now - lastAlertAt > ALERT_COOLDOWN_MS;

    if (canAlert) {
      lastAlertAt = now;
      state.alertsSent++;
      await alertTicketsAvailable({ ticketUrl: result.url, matchedKeyword: result.matchedKeyword });
    } else {
      const cooldownLeft = Math.round((ALERT_COOLDOWN_MS - (now - lastAlertAt)) / 1000);
      console.log(`[Poll] Alert cooldown active — ${cooldownLeft}s remaining`);
    }
  } else {
    state.status = 'watching';
    console.log(`[Poll #${state.pollCount}] No tickets yet. Reason: ${result.reason || 'unavailable keywords found'}`);
  }
}

// ── Cron schedule ─────────────────────────────────────────────────────────────
// node-cron minimum is every second. We simulate N-second polling via setInterval.
let pollTimer = null;

async function startPolling() {
  // Step 1: discover the real ticket URL from the nav
  const discovered = await runDiscovery();
  const watchUrl = discovered || config.ticketUrl;

  const intervalMs = config.pollIntervalSeconds * 1000;
  console.log(`[Watcher] Polling every ${config.pollIntervalSeconds}s → ${watchUrl}`);

  // Run once immediately, then on interval
  poll();
  pollTimer = setInterval(poll, intervalMs);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
}

// ── Health / Status API ───────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({
    service: 'rcb-ticket-watcher',
    ...state,
    config: {
      watchingUrl: getDiscoveredUrl() || config.ticketUrl,
      discoveredFromNav: !!getDiscoveredUrl(),
      pollIntervalSeconds: config.pollIntervalSeconds,
      availableKeywords: config.availableKeywords,
      unavailableKeywords: config.unavailableKeywords,
    },
  });
});

// Manual trigger for testing
app.get('/check-now', async (req, res) => {
  const result = await checkTickets();
  res.json(result);
});

// Dump last page text for debugging / keyword calibration
app.get('/page-text', (req, res) => {
  if (!state.lastResult?.pageText) {
    return res.json({ error: 'No poll result yet' });
  }
  res.type('text/plain').send(state.lastResult.pageText);
});

// ── Boot ──────────────────────────────────────────────────────────────────────
app.listen(config.port, () => {
  console.log(`\n${'─'.repeat(60)}`);
  console.log(`  RCB Ticket Watcher`);
  console.log(`  Health: http://localhost:${config.port}/`);
  console.log(`  Manual check: http://localhost:${config.port}/check-now`);
  console.log(`  Page text: http://localhost:${config.port}/page-text`);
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
