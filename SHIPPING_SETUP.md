# Shipping setup (Shiprocket + Delhivery)

BitnBolt runs **delivery as a first-class module** on platform-owned carrier accounts. Sellers manage warehouses and shipments in-portal; they do **not** bring their own API keys.

## Environment

### Shiprocket (required for primary rates / AWB)

```bash
SHIPROCKET_EMAIL=
SHIPROCKET_PASSWORD=
# Optional webhook shared secret
SHIPROCKET_WEBHOOK_SECRET=
```

Legacy optional pickup env (`SHIPROCKET_PICKUP_*`) is only for old single-warehouse helpers. Vendors now register pickups via the Warehouses API.

### Delhivery (optional second carrier)

```bash
DELHIVERY_API_TOKEN=
DELHIVERY_BASE_URL=https://track.delhivery.com
# Use staging while testing:
# DELHIVERY_BASE_URL=https://staging-express.delhivery.com
# DELHIVERY_SANDBOX=true
DELHIVERY_CLIENT_NAME=BitnBolt
DELHIVERY_WEBHOOK_SECRET=
```

### Cron fallback (recommended)

```bash
CRON_SECRET=
# GET /api/cron/shipping-poll with Authorization: Bearer $CRON_SECRET
```

## Webhooks

Configure in each carrier panel:

| Carrier | URL |
|---|---|
| Shiprocket (preferred) | `https://<your-domain>/api/shipping/webhooks/carrier-tracking` |
| Shiprocket (legacy alias) | `https://<your-domain>/api/shipping/webhooks/shiprocket` |
| Delhivery | `https://<your-domain>/api/shipping/webhooks/delhivery` |

**Shiprocket panel steps**
1. Settings → API → Webhooks → enable toggle
2. Paste: `https://bitnbolt.in/api/shipping/webhooks/carrier-tracking`
3. Auth token type: `x-api-key` (recommended). Use the same value as `SHIPROCKET_WEBHOOK_SECRET`, **or** append `?token=YOUR_SECRET` to the URL
4. Save

Use `carrier-tracking` (not a path containing `shiprocket` / `sr` / `kr`) — Shiprocket rejects those keywords in webhook URLs.

If `*_WEBHOOK_SECRET` is set, pass it as `x-api-key`, `Authorization: Bearer …`, or `?token=`.

## Seller warehouses

- Vendors can **add / edit / set default / deactivate** multiple warehouses.
- Each warehouse syncs to Shiprocket pickup (and Delhivery warehouse when configured).
- Soft-lock: cannot delete/deactivate a warehouse with open shipments.
- Admins can force-edit via `PATCH /api/admin/vendors/:id/warehouses`.

## Checkout quoting

Checkout quotes **both** providers (when configured), picks the best eligible rate per vendor, and stores `provider` + `courierId` on `deliveryCosts`. AWB prefers that courier unless the vendor overrides.

## Key APIs

- Vendor warehouses: `GET/POST/PATCH/DELETE /api/vendor/warehouses`
- Create shipment: `POST /api/vendor/orders/:orderId/ship`
- Couriers / AWB / documents: existing vendor order routes
- Cancel: `POST /api/shipping/cancel`
- Track: `GET /api/shiprocket/track?awbCode=` (public for known AWB; orderId requires owner session)
- Admin delivery hub: `GET/POST /api/admin/delivery`
- Poll fallback: `GET /api/cron/shipping-poll`

## Admin / Vendor UI

- Admin: `/delivery` — shipment list, track refresh, cancel, carrier health
- Vendor: `/delivery` — open shipments; `/warehouses` — multi pickup management
- Settings: carrier configured flags + webhook paths (secrets stay in env)
