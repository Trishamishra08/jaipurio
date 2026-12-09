const test = require('node:test');
const assert = require('node:assert');
const { isStaticOtpMode } = require('../services/otpService');

// Staging shares the live database: a fixed OTP must never be the default for real numbers.
test('real numbers need a real OTP unless USE_DEFAULT_OTP is set on purpose', () => {
  delete process.env.USE_DEFAULT_OTP;
  delete process.env.SMS_OTP_ENABLED;
  assert.strictEqual(isStaticOtpMode('9876543210'), false);
  assert.strictEqual(isStaticOtpMode('9999988888'), true);
  process.env.USE_DEFAULT_OTP = 'true';
  assert.strictEqual(isStaticOtpMode('9876543210'), true);
  delete process.env.USE_DEFAULT_OTP;
});

// Live site: the fixed OTP only for the team's listed test numbers (owner's yes, 9 Dec 2026).
test('production: fixed OTP only for OTP_TEST_NUMBERS, never for other numbers or via USE_DEFAULT_OTP', () => {
  const saved = { ...process.env };
  try {
    process.env.NODE_ENV = 'production';
    process.env.USE_DEFAULT_OTP = 'true';
    delete process.env.OTP_TEST_NUMBERS;
    assert.strictEqual(isStaticOtpMode('8839044030'), false);
    assert.strictEqual(isStaticOtpMode('9999988888'), false);

    process.env.OTP_TEST_NUMBERS = '+91 88390 44030, 9000000001, abc, 12345';
    assert.strictEqual(isStaticOtpMode('8839044030'), true);
    assert.strictEqual(isStaticOtpMode('918839044030'), true);
    assert.strictEqual(isStaticOtpMode('9000000001'), true);
    assert.strictEqual(isStaticOtpMode('9876543210'), false); // any customer
    assert.strictEqual(isStaticOtpMode('12345'), false);
    assert.strictEqual(isStaticOtpMode(''), false);

    // At most 10 numbers are honoured.
    process.env.OTP_TEST_NUMBERS = Array.from({ length: 12 }, (_, i) => String(9000000010 + i)).join(',');
    assert.strictEqual(isStaticOtpMode('9000000019'), true);
    assert.strictEqual(isStaticOtpMode('9000000021'), false);
  } finally {
    for (const k of ['NODE_ENV', 'USE_DEFAULT_OTP', 'OTP_TEST_NUMBERS']) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
});

test('docker-compose passes OTP_TEST_NUMBERS to the API', () => {
  const compose = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', '..', 'docker-compose.yml'), 'utf8');
  assert.match(compose, /OTP_TEST_NUMBERS: \$\{OTP_TEST_NUMBERS:-\}/);
});
