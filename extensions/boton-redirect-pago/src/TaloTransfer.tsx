import {
  useApi,
  useShop,
  useSubscription,
  useTotalAmount,
} from "@shopify/ui-extensions/checkout/preact";
import { examplePayment, getApiBase } from "./taloShared";
import { TaloTransferView, useTaloPayment } from "./TaloTransferUI";

// UI de transferencia Talo para la thank-you page (checkout). Se renderiza cuando el
// backend decide mode === "transfer" (gateway === TRANSFER_GATEWAY).
export function TaloTransfer() {
  const shop = useShop();
  const { amount, currencyCode } = useTotalAmount();
  const api = useApi("purchase.thank-you.block.render");
  const orderConfirmation = useSubscription(api.orderConfirmation);

  const state = useTaloPayment({
    shopId: shop?.id,
    orderId: orderConfirmation?.order?.id,
    amount,
    currencyCode,
    apiBase: getApiBase(),
    // Pedido de ejemplo del editor de checkout: no se crea un pago real en Talo.
    examplePayment:
      orderConfirmation?.number === "ABC123EXAMPLE" ? examplePayment : undefined,
    context: "thank-you",
  });

  return <TaloTransferView {...state} />;
}
