# River City Order Kiosk

Tablet and large-screen Expo app for in-store ordering.

## What it does

- large touch-friendly category rail
- product builder modal for kiosk ordering
- persistent cart on the right
- checkout form that submits to the existing `/api/orders` backend

## Run

```bash
cd /Users/austincasey/Desktop/river-city-creamery-fullstack/kiosk
npm install
npx expo start
```

For a real tablet on the local network:

```bash
EXPO_PUBLIC_API_BASE_URL=http://YOUR-MAC-LAN-IP:5001
```

## Notes

- this uses the same backend order creation flow as the website and customer mobile app
- it is optimized for tablet and kiosk-style touch input with a landscape layout
