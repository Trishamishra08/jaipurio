// One place for the JWT secret. Production must set JWT_ACCESS_SECRET: a known
// fallback would let anyone sign an admin token. The dev fallback keeps local
// runs and tests working without an .env.
const DEV_FALLBACK = 'secret123';

const jwtSecret = () => {
  const s = process.env.JWT_ACCESS_SECRET;
  if (s) return s;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_ACCESS_SECRET must be set in production');
  }
  return DEV_FALLBACK;
};

module.exports = { jwtSecret };
