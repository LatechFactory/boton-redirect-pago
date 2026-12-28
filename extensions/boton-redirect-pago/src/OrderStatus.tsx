import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import {
  useOrder,
  useSessionToken,
  useShop,
  useTotalAmount,
} from "@shopify/ui-extensions/customer-account/preact";
import { fetchPayDecision, type PayDecision } from "./backend";
import { PayDecisionView } from "./PayDecisionView";
import { getApiBase } from "./taloShared";
import { TaloTransferView, useTaloPayment } from "./TaloTransferUI";

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const order = useOrder();
  const sessionToken = useSessionToken();
  const orderGid = order?.id;
  const [decision, setDecision] = useState<PayDecision>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;

    async function decide() {
      try {
        if (!orderGid) return;
        const token = await sessionToken.get();
        const result = await fetchPayDecision(orderGid, token);
        if (!cancelled) setDecision(result);
      } catch (error) {
        console.error("[pisol] order-status pay-decision error", error);
        if (!cancelled) setDecision({ status: "error" });
      }
    }

    decide();
    return () => {
      cancelled = true;
    };
  }, [orderGid]);

  return (
    <PayDecisionView decision={decision} transfer={<OrderStatusTaloTransfer />} />
  );
}

// Container de la UI de transferencia en la order-status page. A diferencia de la
// thank-you, el monto se lee de la Cost API y el order id del Order API.
function OrderStatusTaloTransfer() {
  const order = useOrder();
  const shop = useShop();
  const total = useTotalAmount();

  const state = useTaloPayment({
    shopId: shop?.id,
    orderId: order?.id,
    amount: total?.amount,
    currencyCode: total?.currencyCode,
    apiBase: getApiBase(),
    context: "order-status",
  });

  return <TaloTransferView {...state} idSuffix="-os" />;
}
