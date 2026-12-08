// GSTIN validation (same rules as frontend/src/utils/gstin.js): format and state code (check digit not enforced).
// Format: 2-digit state code + 10-char PAN + entity no. + 'Z' + check character.

const GST_STATE_CODES = {
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh',
  '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur',
  '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat',
  '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
  '97': 'Other Territory',
};

// 2-digit state code + PAN (5 letters, 4 digits, 1 letter) + 3 letters/digits. The last three
// (entity no., usually 'Z', check character) are not checked strictly: the admin verifies on approval.
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]{3}$/;
const CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Official GSTIN check character (mod-36 weighted sum over the first 14 chars). Not enforced at sign-up. */
// eslint-disable-next-line no-unused-vars
const checkChar = (first14) => {
  let sum = 0;
  for (let i = 0; i < 14; i += 1) {
    const value = CHARS.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(value / 36) + (value % 36);
  }
  return CHARS[(36 - (sum % 36)) % 36];
};

const norm = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '');

// Other common spellings of a state name, so "Orissa" or "New Delhi" matches its GST state.
const STATE_ALIASES = {
  orissa: 'odisha', pondicherry: 'puducherry', newdelhi: 'delhi', nctofdelhi: 'delhi', delhincr: 'delhi',
  jandk: 'jammuandkashmir', jammukashmir: 'jammuandkashmir', uttaranchal: 'uttarakhand',
  andamannicobar: 'andamanandnicobarislands', andamanandnicobar: 'andamanandnicobarislands',
  dadraandnagarhaveli: 'dadraandnagarhavelianddamananddiu', damananddiu: 'dadraandnagarhavelianddamananddiu',
};
const stateKey = (s) => { const k = norm(s); return STATE_ALIASES[k] || k; };

/** Which part of a 15-character GST number is wrong, in plain words. */
const formatProblem = (g) => {
  if (!/^[0-9]{2}/.test(g)) return 'GST number must start with the 2-digit state code (e.g. 08 for Rajasthan).';
  if (!/^.{2}[A-Z]{5}/.test(g)) return 'Characters 3 to 7 of the GST number must be letters (the start of your PAN).';
  if (!/^.{7}[0-9]{4}/.test(g)) return 'Characters 8 to 11 of the GST number must be digits (from your PAN).';
  if (!/^.{11}[A-Z]/.test(g)) return 'Character 12 of the GST number must be a letter (the last letter of your PAN).';
  return 'The last 3 characters of the GST number must be letters or digits.';
};

/** The state a GST number is registered in ('' when the code is unknown). */
const stateFromGstin = (gstin) => GST_STATE_CODES[String(gstin || '').trim().slice(0, 2)] || '';

/** Returns '' when valid, otherwise a customer-friendly error message. */
function validateGstin(gstin, stateName = '') {
  const g = String(gstin || '').trim().toUpperCase();
  if (g.length !== 15) return 'GST number must be exactly 15 characters.';
  if (!GSTIN_RE.test(g)) return formatProblem(g);
  const code = g.slice(0, 2);
  const codeState = GST_STATE_CODES[code];
  if (!codeState) return `GST number starts with an unknown state code (${code}).`;
  // The check-digit test is off (owner's call, 2026-12-07): format and state code are enough here;
  // the admin verifies the GST number when approving the seller.
  if (stateName && norm(stateName) && stateKey(codeState) !== stateKey(stateName)) {
    return `This GST number is registered in ${codeState} (code ${code}), but the business state is "${stateName}". They must match.`;
  }
  return '';
}

module.exports = { GST_STATE_CODES, validateGstin, stateFromGstin };
