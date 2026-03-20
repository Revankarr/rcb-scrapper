require('dotenv').config();

function required(key) {
  const val = process.env[key];
  if (!val) throw new Error(`Missing required env var: ${key}`);
  return val;
}

module.exports = {
  ticketUrl: process.env.TICKET_URL || 'https://shop.royalchallengers.com',

  availableKeywords: (process.env.AVAILABLE_KEYWORDS || 'book tickets,buy tickets,match tickets,ipl tickets,get tickets,chinnaswamy,book now,add to cart')
    .split(',').map(k => k.trim().toLowerCase()),

  unavailableKeywords: (process.env.UNAVAILABLE_KEYWORDS || 'coming soon,sold out,notify me,check back')
    .split(',').map(k => k.trim().toLowerCase()),

  pollIntervalSeconds: parseInt(process.env.POLL_INTERVAL_SECONDS || '10', 10),

  gmail: {
    user: process.env.GMAIL_USER,
    appPassword: process.env.GMAIL_APP_PASSWORD,
    alertTo: process.env.ALERT_EMAIL_TO,
  },

  port: parseInt(process.env.PORT || '3000', 10),
};
