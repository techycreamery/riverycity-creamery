# River City Staff Tablet

Expo tablet app for workers to:

- sign in with a staff PIN
- see the live order queue
- start an order
- mark an order ready
- mark an order completed and move to the next one

## Run

```bash
cd /Users/austincasey/Desktop/river-city-creamery-fullstack/tablet
npm install
npx expo start
```

For a real tablet device, set:

```bash
EXPO_PUBLIC_API_BASE_URL=http://YOUR-MAC-LAN-IP:5001
```

## Backend

The tablet app uses:

- `POST /api/staff/login`
- `GET /api/staff/orders`
- `PATCH /api/staff/orders/:id/status`

Default staff PIN:

```bash
2468
```

Override it in the server environment with:

```bash
STAFF_PIN=your-pin
STAFF_TOKEN_SECRET=your-secret
```
