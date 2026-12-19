import { useStripe } from '@stripe/stripe-react-native';

// Card, Apple Pay and Google Pay through Stripe's payment sheet.
export const paymentsAvailable = true;

export function usePaymentSheet() {
  const { initPaymentSheet, presentPaymentSheet } = useStripe();

  // Shows the sheet for a PaymentIntent. Resolves 'paid' or 'cancelled'; throws on errors.
  return async function pay({ clientSecret, customer, testMode }) {
    const setup = await initPaymentSheet({
      merchantDisplayName: 'Steel Barrel Creamery',
      paymentIntentClientSecret: clientSecret,
      returnURL: 'steelbarrel://stripe-redirect',
      applePay: { merchantCountryCode: 'US' },
      googlePay: { merchantCountryCode: 'US', currencyCode: 'USD', testEnv: Boolean(testMode) },
      defaultBillingDetails: { name: customer.fullName, email: customer.email, phone: customer.phone },
      allowsDelayedPaymentMethods: false
    });
    if (setup.error) throw new Error(setup.error.message || 'The payment form could not open.');
    const result = await presentPaymentSheet();
    if (result.error) {
      if (result.error.code === 'Canceled') return 'cancelled';
      throw new Error(result.error.message || 'Payment could not be completed.');
    }
    return 'paid';
  };
}
