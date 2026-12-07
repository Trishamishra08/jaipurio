const test = require('node:test');
const assert = require('node:assert/strict');
const { execSync } = require('node:child_process');
const Settings = require('../models/settingsModel');
const { isOldDefault } = require('../utils/robotsDefaults');

const current = Settings.schema.path('robotsTxt').defaultValue;
// The default before 3 Dec 2026, as it may still be saved in the settings document.
const before = current.replace(/^# AGGRESSIVE SCRAPER.*\n/m,
  '# AI TRAINING BOTS — BLOCKED\nUser-agent: GPTBot\nDisallow: /\nUser-agent: ClaudeBot\nDisallow: /\nUser-agent: CCBot\nDisallow: /\nUser-agent: Google-Extended\nDisallow: /\n');

test('default allows AI training bots and blocks Bytespider', () => {
  assert.ok(!/GPTBot|ClaudeBot|CCBot|Google-Extended/.test(current));
  assert.match(current, /User-agent: Bytespider\nDisallow: \//);
});

test('a saved copy of the old default is replaced, admin edits are kept', () => {
  assert.equal(isOldDefault(before, current), true);
  assert.equal(isOldDefault(before.replace(/\n/g, '\r\n'), current), true);
  assert.equal(isOldDefault(current, current), false);
  assert.equal(isOldDefault('User-agent: *\nDisallow: /secret', current), false);
});
