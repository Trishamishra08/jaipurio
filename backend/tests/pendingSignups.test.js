// A number that asked for an OTP but never finished sign-up is saved as "New Customer".
// Admin customer lists and counts must not show those as customers.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'controllers', f), 'utf8');

test('admin ecommerce customer list and count skip pending sign-ups', () => {
  const src = read('ecommerceController.js');
  assert.match(src, /const filter = \{ role: \{ \$in: \['user', 'customer'\] \}, name: \{ \$ne: 'New Customer' \} \};/);
  assert.match(src, /User\.countDocuments\(\{ role: \{ \$in: \['user', 'customer'\] \}, name: \{ \$ne: 'New Customer' \} \}\)/);
});

test('admin active customers list skips pending sign-ups', () => {
  assert.match(read('userController.js'), /User\.find\(\{ role: 'user', isBlocked: \{ \$ne: true \}, name: \{ \$ne: 'New Customer' \} \}\)/);
});
