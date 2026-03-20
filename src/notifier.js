const nodemailer = require('nodemailer');
const config = require('./config');

// Lazy-init Gmail transporter
let gmailTransport = null;
function getGmailTransport() {
  if (!gmailTransport) {
    const { user, appPassword } = config.gmail;
    if (!user || !appPassword) return null;
    gmailTransport = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass: appPassword },
    });
  }
  return gmailTransport;
}

async function sendGmail({ subject, body, ticketUrl }) {
  const transport = getGmailTransport();
  if (!transport) {
    console.warn('[Notifier] Gmail not configured — skipping email alert');
    return;
  }

  const html = `
    <h2 style="color:#c8102e;">🏏 RCB Tickets Available!</h2>
    <p>${body}</p>
    <p>
      <a href="${ticketUrl}" style="
        background:#c8102e; color:white; padding:12px 24px;
        text-decoration:none; border-radius:6px; font-weight:bold;
      ">Book Now →</a>
    </p>
    <p style="color:#888; font-size:12px;">Sent by rcb-ticket-watcher at ${new Date().toISOString()}</p>
  `;

  await transport.sendMail({
    from: `"RCB Watcher" <${config.gmail.user}>`,
    to: config.gmail.alertTo,
    subject,
    html,
  });

  console.log(`[Notifier] Email sent to ${config.gmail.alertTo}`);
}

async function alertTicketsAvailable({ ticketUrl, matchedKeyword }) {
  const subject = '🏏 RCB Tickets Are LIVE — Book Now!';
  const emailBody = `Tickets detected on the RCB page!<br>
    Trigger: <strong>"${matchedKeyword}"</strong> found on the page.<br>
    Act fast — they go in seconds!`;

  try {
    await sendGmail({ subject, body: emailBody, ticketUrl });
  } catch (err) {
    console.error('[Notifier] Gmail failed:', err.message);
  }
}

module.exports = { alertTicketsAvailable };
