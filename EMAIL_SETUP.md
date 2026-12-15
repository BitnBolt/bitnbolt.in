# Transactional email setup (Brevo)

BitnBolt sends user-facing emails from the API hub (`bitnbolt.in`) via Brevo.

## Required env

```bash
BREVO_API_KEY=
EMAIL_FROM_NAME=BitnBolt
EMAIL_FROM_ADDRESS=noreply@bitnbolt.in

# Portal links used in CTAs
NEXT_PUBLIC_APP_URL=https://bitnbolt.in
NEXT_PUBLIC_VENDOR_URL=https://vendor.bitnbolt.in
NEXT_PUBLIC_ADMIN_URL=https://admin.bitnbolt.in
```

Without `BREVO_API_KEY`, mail helpers no-op (logged warning) and APIs still succeed.

## Checkout flags

```bash
# Force-disable Cash on Delivery (checkout UI + API). Unset or true = use admin Settings.
COD_ENABLED=false
```

## Who gets what

### Customer
- Welcome + email verification on signup
- Order placed (COD + online)
- Payment success / failed
- Shipment updates (AWB, in-transit, out for delivery, delivered, RTO, cancel)
- Order cancel / return status
- Support ticket created / reply / resolved

### Vendor
- Signup verification (existing)
- Approved / rejected
- Suspended / reactivated
- New order to fulfill (COD at checkout; online after payment)
- Payout recorded
- Support ticket created / customer reply / resolved

### Admin
- Invite with temporary password
- New support ticket alert (up to 10 active admins)
- Password reset (existing)

Ops Telegram notifications remain separate and unchanged.

## Code

- Templates/helpers: `src/lib/transactional-email.ts`
- Transport: `src/lib/email.ts` (`sendEmail` / OTP / verify / admin reset)
