# 🍦 Steel Barrel Creamery

A full-stack ice cream delivery app built with React and Node.js. Customers can browse flavors, place orders, and track delivery status.

---

## 🚀 Quick Start

### Frontend (React)
```bash
cd client
npm install
npm start

### Backend (Express + MongoDB)
```bash
cd server
npm install
npm start

### Mobile (Expo + React Native)
```bash
cd mobile
npm install
npm start
```

### Staff Tablet (Expo + React Native)
```bash
cd tablet
npm install
npx expo start
```

### Order Kiosk (Expo + React Native)
```bash
cd kiosk
npm install
npx expo start
```

---

## 🌐 Environment Variables

### `client/.env`

VITE_STRIPE_PUBLISHABLE_KEY=your-stripe-publishable-key


Used by the React app to render the inline Stripe payment element. In local development, the frontend reaches the backend through the Vite proxy.

---

### `mobile/.env`

EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:5001
EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY=your-stripe-publishable-key


Used by the Expo app to reach the backend API and open the in-app Stripe payment sheet.

---

### `server/.env`

MONGODB_URI=your-mongodb-uri
STRIPE_SECRET_KEY=your-stripe-secret-key
OPENAI_API_KEY=your-openai-api-key
OPENAI_ORDER_SUPPORT_MODEL=gpt-5-mini
STAFF_PIN=your-staff-pin
STAFF_TOKEN_SECRET=your-staff-token-secret

`MONGODB_URI` and `STRIPE_SECRET_KEY` support database and payments on the backend.
`OPENAI_API_KEY` enables the AI order support chat. If it is omitted, the chat falls back to deterministic lookup responses.
`STAFF_PIN` and `STAFF_TOKEN_SECRET` secure the staff tablet order queue.

Text messages (Twilio) and email (SendGrid) also need these. Every one is listed in `server/.env.example`, and nothing sends until `NOTIFICATIONS_ENABLED=true` and MongoDB is connected:

    NOTIFICATIONS_ENABLED=false            # true only after the Twilio steps below are approved
    NOTIFICATIONS_ALLOW_TEST=false         # true lets Stripe test-mode orders text your own phone
    PUBLIC_SITE_URL=https://steelbarrelcreamery.com
    COMMUNICATION_TOKEN_SECRET=            # 32+ random characters
    TWILIO_ACCOUNT_SID=
    TWILIO_AUTH_TOKEN=                     # also verifies the inbound webhook signature
    TWILIO_API_KEY_SID=
    TWILIO_API_KEY_SECRET=
    TWILIO_MESSAGING_SERVICE_SID=
    TWILIO_MARKETING_MESSAGING_SERVICE_SID= # optional, only with a separate Marketing campaign
    TWILIO_FROM_NUMBER=                    # Twilio test credentials only (+15005550006)
    TWILIO_INBOUND_WEBHOOK_URL=https://steelbarrelcreamery.com/api/communications/twilio
    BUSINESS_TIMEZONE=America/Denver
    SMS_QUIET_HOURS_START=21
    SMS_QUIET_HOURS_END=8
    SMS_DELIVERY_REMINDER_MINUTES=120
    SMS_PICKUP_REMINDER_MINUTES=60
    SMS_MARKETING_MAX_PER_MONTH=4
    SMS_HELP_CONTACT=steelbarrelcreamery.com # phone or URL for the HELP reply
    SENDGRID_API_KEY=
    SENDGRID_FROM_EMAIL_ORDERS=
    SENDGRID_FROM_EMAIL_MARKETING=
    SENDGRID_FROM_EMAIL_SUPPORT=
    SENDGRID_FROM_EMAIL=                   # optional shared fallback
    SENDGRID_MARKETING_GROUP_ID=
    SENDGRID_WEBHOOK_PUBLIC_KEY=
    BUSINESS_POSTAL_ADDRESS=

---

## 🏁 Deployment Notes

This project is designed for modern cloud deployment using [Vercel](https://vercel.com) and [Render](https://render.com).

---

### 🔷 Frontend (React via Vercel)

- **Framework Preset:** Vite
- **Root Directory:** `client`
- **Install Command:** `npm install`
- **Build Command:** `npm run build`
- **Output Directory:** `dist`
- **Environment Variable (Optional):**

VITE_STRIPE_PUBLISHABLE_KEY=your-stripe-publishable-key


---

### 🔶 Backend (Express via Render)

- **Service Type:** Web Service
- **Root Directory:** `server`
- **Build Command:** `npm install`
- **Start Command:** `npm start`
- **Environment Variables:**

MONGODB_URI=your-mongodb-uri
STRIPE_SECRET_KEY=your-stripe-secret-key
OPENAI_API_KEY=your-openai-api-key
OPENAI_ORDER_SUPPORT_MODEL=gpt-5-mini


Make sure to set these in the **Render Dashboard > Environment** tab.

---

### 🌐 Connect Frontend to Backend

1. In your deployed frontend, set the Stripe publishable key:
VITE_STRIPE_PUBLISHABLE_KEY=your-stripe-publishable-key


2. Rebuild and redeploy on Vercel (automatic on GitHub push if linked).

---

### ✅ Done!

Once deployed:
- React will serve your frontend on Vercel (e.g. `https://river-city-creamery.vercel.app`)
- Express will serve your API on Render (e.g. `https://river-city-creamery-api.onrender.com`)
- Your full stack is now live!

## Order messages and marketing preferences

Twilio SMS and SendGrid email integration, consent records, webhook setup, and campaign instructions are in [server/COMMUNICATIONS.md](server/COMMUNICATIONS.md). Outbound delivery is disabled until explicitly configured.

Texts cover order confirmations, pickup and delivery reminders, and opt-in marketing sent from **Admin → Texts**. Before any text can go out, you must do these steps in the Twilio console yourself (details in [server/COMMUNICATIONS.md](server/COMMUNICATIONS.md#twilio-console-steps-you-must-do-these-yourself)):

1. Upgrade from trial, then create the Trust Hub business profile with your EIN.
2. Register an A2P 10DLC **Low-Volume Standard** brand.
3. Buy a local 406 number and put it in a Messaging Service. Point its incoming-message webhook at `/api/communications/twilio`.
4. Register a **Low Volume Mixed** campaign and wait for approval (up to about 5 business days).
5. Enable Advanced Opt-Out, and create an API key.
6. Set the variables above, test with your own phone, then set `NOTIFICATIONS_ENABLED=true`.

Preview the texts without sending anything: `node server/scripts/sms-dry-run.cjs`.
