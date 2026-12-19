// The app in a web browser (for quick testing) has no Stripe payment sheet.
export const paymentsAvailable = false;

export function usePaymentSheet() {
  return async function pay() {
    throw new Error('Card payment works in the iPhone and Android app, not in the browser preview.');
  };
}
