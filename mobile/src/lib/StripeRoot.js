import React from 'react';
import { StripeProvider } from '@stripe/stripe-react-native';

export const stripePublishableKey = process.env.EXPO_PUBLIC_STRIPE_PUBLISHABLE_KEY || '';

export default function StripeRoot({ children }) {
  return (
    <StripeProvider publishableKey={stripePublishableKey} merchantIdentifier="merchant.com.steelbarrelcreamery" urlScheme="steelbarrel">
      {children}
    </StripeProvider>
  );
}
