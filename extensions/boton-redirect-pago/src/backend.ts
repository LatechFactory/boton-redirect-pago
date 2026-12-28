// URL pública de la DigitalOcean Function `pisol/payment-method-checker`
// (cuenta de DigitalOcean de Sarkany). Ver backend/README.md.
export const BACKEND_URL =
  "https://faas-nyc1-2ef2e6cc.doserverless.co/api/v1/web/fn-2dc2c834-3aaa-42c9-ab09-29747a01709c/pisol/payment-method-checker";

export type PayDecision =
  | { status: "loading" }
  | { status: "redirect"; payUrl: string }
  | { status: "transfer" }
  | { status: "error" };

// Consulta al backend qué mostrar para el pedido. El backend verifica el session
// token y decide según el medio de pago real del pedido (Admin API).
export async function fetchPayDecision(
  orderGid: string,
  token: string
): Promise<PayDecision> {
  const resp = await fetch(BACKEND_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ orderId: orderGid }),
  });
  if (!resp.ok) throw new Error(`backend respondio ${resp.status}`);
  const result = await resp.json();

  if (result?.show && result?.mode === "redirect" && result?.payUrl) {
    return { status: "redirect", payUrl: result.payUrl };
  }
  if (result?.show && result?.mode === "transfer") {
    return { status: "transfer" };
  }
  return { status: "error" };
}
