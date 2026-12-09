# Jaipurio (jaipurio.in): notes for coding agents

Marketplace for Jaipur crafts: storefront, vendor panel and admin in one React app, one Express API.
Read this file before any change. Owner: Rajendra. Work goes to staging first; production is his call.

## Stack (as in this repo)

| Part | Where | What |
|---|---|---|
| Frontend | `frontend/` | React 19 + Vite 5, react-router 7, Tailwind 3. Storefront, vendor and admin screens in `frontend/src/components/{user,admin,...}`. Served by nginx (`frontend/nginx.conf`) |
| API | `backend/` | Node (>=18), Express 5, Mongoose 9 on MongoDB Atlas, Redis cache (ioredis), MinIO + imgproxy for images |
| Payments | `backend/services/paymentGateways/` | Razorpay, Cashfree, Stripe adapters; order flow in `backend/controllers/orderController.js` |
| MCP connector | `backend/mcp/` | The site's own connector (see `backend/mcp/README.md`) |
| Deploy | `docker-compose.yml`, `DEPLOY_COOLIFY.md` | Five services; only `jaipurio-web` is public and proxies `/api`, `/uploads`, `/robots.txt` to the API |

`node init` runs before dev/build/start (see root `package.json`). The frontend and API share one domain, so there is no CORS setup.

## Commands

```bash
npm run dev                      # root: frontend dev server (runs init first)
npm run dev --prefix backend     # API with nodemon
npm test --prefix backend        # node --test: everything in backend/tests, including tests/security
npm run build --prefix frontend  # production build (vite build)
```

Run `npm test --prefix backend` before every pull request. There is no frontend test runner yet.

## Branch and deploy rules (owner)

1. Never push to `main`. Open a pull request with the label `release-train`; the train takes it to staging.
2. Build and check on localhost first, then staging. Fix anything broken on staging without waiting.
3. Production merge and deploy are done by the owner only.
4. Deploys, migrations and scripts never change customer data, order data, or price / Rs values. They may only add new data.
5. Never change the slug or URL of an existing page or product. Ask the owner first.
6. Title, slug, redirect, new page and price changes need the owner's yes. Meta, alt text, H1, schema, internal links and accidental-noindex fixes are on his standing safe list.
7. Staging stays fully `noindex`.

## Security (top priority)

- Secrets only in server env (Coolify). Nothing secret in `VITE_*`: every `VITE_*` value is public in the browser bundle.
- `JWT_ACCESS_SECRET` also encrypts the payment-gateway keys saved in admin. Never rotate it casually (see `DEPLOY_COOLIFY.md`).
- `USE_DEFAULT_OTP` must be `false` anywhere real customers log in (`backend/tests/otpMode.test.js`). On production it is ignored; the fixed OTP `989898` works only for the team test numbers in `OTP_TEST_NUMBERS` (max 10, owner's yes 9 Dec 2026). Never add a customer's number there.
- No production source maps: keep `build.sourcemap` unset/false in `frontend/vite.config.js` (guarded by a test).
- Admin and vendor routes are checked on the server (`backend/middlewares/`), never by hiding a link.
- Public and API routes are rate limited (`express-rate-limit`); keep limits on any new public route.
- No paid third-party service, package or API without the owner's yes.

## Payments: the "Money" rule

An order becomes paid only when the server confirms it with the gateway and the amount matches:

- Razorpay: HMAC signature of `order_id|payment_id` checked in `verifySignature`.
- Cashfree: `verifyPayment` asks Cashfree for the order status; the browser is never trusted.
- Every gateway then goes through `completePaidOrder`: re-price, compare with the amount paid, claim the transaction once.
- Demo/mock branches work only when `NODE_ENV !== 'production'`.

`backend/tests/security/money.test.js` holds these checks. Re-run it after any change to a payment route, and add a case for any new gateway.

## Content and SEO

- Real data only: no invented facts, reviews, prices or schema values.
- Every blog post goes in its own proper category. The blog page (`frontend/src/components/user/BlogDetail.jsx`) shows the excerpt under the H1 and a "Quick Answer" box from the post's `quickAnswer` field: fill both with a direct answer.
- Every image carries alt text, title, caption, keywords, GPS and copyright in the file and in its database record.
- Do not change the footer during design work.

## Where things are recorded

- Work ledger and reports: Claude Project "Jaipurio New MCP" (`ops/laptop-kaam-ledger.md`). Check it before starting so nothing is done twice.
- Findings go to SEO Intelligence (seo.sakha.cloud, site id 7) as Galtiyan rows; owner-only items go to Owner's Work.
