import "@shopify/ui-extensions/preact";
import { render } from "preact";
import { useEffect, useState } from "preact/hooks";
import { useApi, useSubscription } from "@shopify/ui-extensions/checkout/preact";
import { fetchPayDecision, type PayDecision } from "./backend";
import { PayDecisionView } from "./PayDecisionView";
import { TaloTransfer } from "./TaloTransfer";

export default async () => {
  render(<Extension />, document.body);
};

function Extension() {
  const api = useApi("purchase.thank-you.block.render");
  // Suscripción: si el id del pedido llega después del primer render, se vuelve a consultar.
  const orderGid = useSubscription(api.orderConfirmation)?.order?.id;
  const [decision, setDecision] = useState<PayDecision>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;

    async function decide() {
      try {
        if (!orderGid) return;
        const token = await api.sessionToken.get();
        const result = await fetchPayDecision(orderGid, token);
        if (!cancelled) setDecision(result);
      } catch (error) {
        console.error("[pisol] pay-decision error", error);
        if (!cancelled) setDecision({ status: "error" });
      }
    }

    decide();
    return () => {
      cancelled = true;
    };
  }, [orderGid]);

  return <PayDecisionView decision={decision} transfer={<TaloTransfer />} />;
}
