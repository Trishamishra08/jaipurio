// Customers sign in with a mobile OTP only. Accounts created in Admin → Customers used to get
// one shared default password ("ChangeMe123!") that also worked on the email/password login.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'controllers', f), 'utf8');

test('admin-created customers get no password and need a valid mobile', () => {
  const src = read('ecommerceController.js');
  const create = src.slice(src.indexOf('const createCustomer'), src.indexOf('const updateCustomer'));
  assert.doesNotMatch(create, /password\s*:/i);
  assert.doesNotMatch(create, /req\.body\.password/);
  assert.match(create, /const \{ name, email, status \} = req\.body;/);
  assert.doesNotMatch(src, /ChangeMe123/);
  assert.match(create, /if \(!\/\^\[6-9\]\\d\{9\}\$\/\.test\(mobile\)\)/);
  assert.match(create, /User\.findOne\(\{ mobile \}\)/);
});

test('email/password login opens a session only for admin and vendor accounts', () => {
  const src = read('userController.js');
  const login = src.slice(src.indexOf('const login = async'), src.indexOf('const sendRegisterOtp'));
  const roleGate = login.indexOf("if (!['admin', 'vendor'].includes(user.role))");
  assert.ok(roleGate > 0, 'role check present');
  assert.ok(roleGate < login.indexOf('bcrypt.compare'), 'role is checked before the password');
});
