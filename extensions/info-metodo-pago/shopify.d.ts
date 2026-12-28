import '@shopify/ui-extensions';

//@ts-ignore
declare module './src/PaymentInfo.tsx' {
  const shopify: import('@shopify/ui-extensions/purchase.checkout.payment-method-list.render-after').Api;
  const globalThis: { shopify: typeof shopify };
}
