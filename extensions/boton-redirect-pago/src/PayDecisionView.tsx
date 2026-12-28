import type { ComponentChildren } from "preact";
import type { PayDecision } from "./backend";

// Vista común a la thank-you page y al estado del pedido: cargando, botón de
// tarjeta, datos de transferencia o error.
export function PayDecisionView({
  decision,
  transfer,
}: {
  decision: PayDecision;
  transfer: ComponentChildren;
}) {
  if (decision.status === "loading") {
    return (
      <s-stack direction="inline" gap="base" alignItems="center">
        <s-spinner size="small" accessibilityLabel="Cargando método de pago" />
        <s-text color="subdued" type="small">
          Cargando método de pago…
        </s-text>
      </s-stack>
    );
  }

  // Gateway "Tarjeta de crédito/débito": boton que redirige a la pasarela.
  if (decision.status === "redirect") {
    return (
      <s-stack gap="small-200">
        <s-button variant="primary" href={decision.payUrl} inlineSize="fill">
          IR A PAGAR
        </s-button>
      </s-stack>
    );
  }

  // Gateway "Transferencia Bancaria": UI de transferencia Talo embebida.
  if (decision.status === "transfer") {
    return <>{transfer}</>;
  }

  // Falla del backend o modo no reconocido.
  return (
    <s-stack gap="small-200">
      <s-text tone="critical" type="small">
        No es posible cargar el método de pago.
      </s-text>
    </s-stack>
  );
}
