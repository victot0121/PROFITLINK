# BuyMyProducts frontend

React, React Router, and Vite frontend for the BuyMyProducts marketplace logo
and Learn. Share. Earn. public landing design.

## Run locally

1. Copy `.env.example` to `.env` and set `VITE_API_URL` if the backend is not
   running at `http://localhost:5000/api`.
2. Set `VITE_SUPPORT_EMAIL` to the real support address.
3. Start the backend with its own local database, email, and Paystack
   configuration.
4. In this directory, run `npm install` once and then `npm run dev`.

Vite serves the app at `http://localhost:5173`. The backend must allow that
origin through its `CLIENT_URL` setting.

## Source structure

- `src/App.jsx` defines the route table and composes the site layout.
- `src/pages/` contains route-level screens.
- `src/components/` contains reusable interface and layout components.
- `src/auth/` contains session state; `src/lib/` contains API and shared utilities.
- `src/assets/` contains static frontend assets.

## Payment callback

Set the backend's `PAYSTACK_CALLBACK_URL` to
`http://localhost:5173/payment/complete` for local testing, and to the
equivalent HTTPS URL in deployment. The completion page verifies the returned
payment reference against the backend; the frontend never marks a payment
successful by itself.

## Included public routes

- Landing page and product marketplace with search and category filters
- Product details, preview, and Paystack checkout handoff
- Login, registration, email verification, and password recovery
- About, help, support, terms, and privacy pages
- Public vendor application and affiliate program registration entry

## Customer account routes

- `/customer` dashboard and recent purchase overview
- `/customer/purchases` purchase history, payment status, and download actions
- `/customer/notifications` purchase activity derived from the customer purchase
  records
- `/customer/affiliate` Main/Sub Affiliate application and approved referral link
- `/customer/settings` read-only profile details and password change

Customer routes require a signed-in account. Profile editing and saved
notifications are not available in the backend yet, so profile details are
read-only and the updates page reflects purchase activity rather than a
persistent notification inbox. Affiliate referral links resolve through the
backend and carry attribution into product checkout.

## Role workspaces

- `/admin/*` is restricted in the interface to admin-role accounts and includes
  moderation, financial, user, payout, recovery, and audit views.
- `/vendor/*` is restricted to vendor-role accounts and includes product
  management, a file-selection/drop upload preview, sales, settlements, and
  profile screens.
- `/affiliate/*` is restricted to affiliate, sub-affiliate, and
  third-party-affiliate accounts and includes referral, network, commission,
  withdrawal, and settings views.

These workspaces currently use illustrative frontend-only data. Searches,
filters, pagination, CSV export, dialogs, forms, and status changes run in the
browser and are not persisted or sent to the backend. The role checks are
navigation/UI guards only; they do not replace backend authorization.

The terms and privacy pages contain starter copy and need review and replacement
with the business's approved legal policies before launch. The support form
opens the visitor's email application; it does not transmit messages through
the backend. The BuyMyProducts logo is imported from `src/assets/logo.jpeg`.
