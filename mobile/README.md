# River City Creamery Mobile

Cross-platform customer app starter for iPhone and Android using Expo and React Native.

## Scope

- Bottom tab navigation with stack screens for sign in and order lookup
- Device-persisted customer auth state
- In-app cart state and checkout payload builder
- Live order submission and order lookup against the existing backend
- One codebase for iOS and Android

## Run locally

1. `cd mobile`
2. `npm install`
3. `npm start`

Then open the Expo app on a device or run:

- `npm run ios`
- `npm run android`

## Current screens

- `Home`: app overview and entry point
- `Order`: mobile take-home scoops ordering flow
- `Cart`: cart editing and live checkout submission
- `Account`: sign in state and order lookup entry
- `Sign In`: stack screen with persisted local auth state
- `Find an Order`: live order lookup screen

## API config

Set `EXPO_PUBLIC_API_BASE_URL` if your backend is not running on `http://127.0.0.1:5001`.
