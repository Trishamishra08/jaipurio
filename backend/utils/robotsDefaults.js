// Until 3 Dec 2026 the built-in robots.txt also blocked AI training bots (GPTBot, ClaudeBot, CCBot,
// Google-Extended). A saved copy of that default is treated as "not edited", so today's default is served.
const squash = (s) => String(s || '').replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim();
const OLD_TRAINING_BLOCK = '# AI TRAINING BOTS — BLOCKED\nUser-agent: GPTBot\nDisallow: /\nUser-agent: ClaudeBot\nDisallow: /\nUser-agent: CCBot\nDisallow: /\nUser-agent: Google-Extended\nDisallow: /\n';
const NEW_SCRAPER_LINE = /^# AGGRESSIVE SCRAPER.*\n/m;

const isOldDefault = (text, currentDefault) =>
  squash(text).replace(OLD_TRAINING_BLOCK, '') === squash(currentDefault).replace(NEW_SCRAPER_LINE, '');

module.exports = { isOldDefault };
