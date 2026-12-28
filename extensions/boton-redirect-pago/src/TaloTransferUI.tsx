import { useEffect, useState } from "preact/hooks";
import {
  COUNTDOWN_VISIBLE_MS,
  POLL_INTERVAL_MS,
  formatExpirationTimestamp,
  formatMoney,
  getOrCreatePayment,
  getPaymentPublic,
  isExpired,
  isPaid,
  isTerminal,
  mergePaymentUpdate,
  titleCase,
} from "./taloShared";

// Interfaz de la transferencia Talo, compartida entre la thank-you page (checkout)
// y el estado del pedido (customer-account). Los web components son los mismos en
// las dos superficies; lo único que cambia es de dónde sale cada dato.

// Crea/recupera el pago en Talo y hace polling del estado hasta un estado terminal.
// `examplePayment` se usa en el editor de checkout, donde no hay un pedido real.
export function useTaloPayment({
  shopId,
  orderId,
  amount,
  currencyCode,
  apiBase,
  examplePayment,
  context,
}: {
  shopId?: string;
  orderId?: string;
  amount?: number;
  currencyCode?: string;
  apiBase: string;
  examplePayment?: any;
  context: string;
}) {
  const [payment, setPayment] = useState<any>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!shopId || !orderId || !amount || !currencyCode || payment) return;

    if (examplePayment) {
      setPayment(examplePayment);
      setLoading(false);
      return;
    }

    const shopIdNumbers = shopId.split("/")[4];
    // El order id viene como gid://shopify/OrderIdentity/5787230732369
    const orderIdNumbers = orderId.split("/")[4];
    // La funcion async se maneja con try/catch adentro: si se llamara sin
    // await, los errores de la promesa quedarian sin capturar y el bloque
    // se quedaria en skeleton para siempre.
    const createPayment = async () => {
      try {
        const created = await getOrCreatePayment(
          amount,
          currencyCode,
          shopIdNumbers,
          orderIdNumbers,
          apiBase
        );
        if (created?.id) {
          setPayment(created);
        } else {
          console.error(
            `[pisol] Talo no devolvio data de pago (${context})`,
            created
          );
          setError(true);
        }
      } catch (e) {
        console.error(`[pisol] error creando pago en Talo (${context})`, e);
        setError(true);
      } finally {
        setLoading(false);
      }
    };
    createPayment();
  }, [shopId, orderId, amount, currencyCode, payment, apiBase, examplePayment]);

  useEffect(() => {
    if (!payment?.id) return;
    if (isTerminal(payment.payment_status)) return;

    const interval = setInterval(async () => {
      try {
        const updated = await getPaymentPublic(payment.id, apiBase);
        if (updated) {
          setPayment((previous) => mergePaymentUpdate(previous, updated));
        }
      } catch (error) {
        // Se reintenta en el próximo tick del poll.
      }
    }, POLL_INTERVAL_MS);

    return () => clearInterval(interval);
  }, [payment?.id, payment?.payment_status, apiBase]);

  return { payment, loading, error };
}

// `idSuffix` mantiene únicos los ids de los elementos de copiado.
export function TaloTransferView({
  payment,
  loading,
  error,
  idSuffix = "",
}: {
  payment: any;
  loading: boolean;
  error: boolean;
  idSuffix?: string;
}) {
  if (error) {
    return (
      <s-box background="base">
        <s-banner
          tone="critical"
          heading="No es posible cargar el método de pago."
        />
      </s-box>
    );
  }

  if (!payment || loading) {
    return <TransferenciasSkeleton />;
  }

  return (
    <TransferData
      paymentStatus={payment.payment_status}
      amount={payment.price?.amount}
      amountPaid={Number(payment?.transaction_fields?.total_paid?.amount)}
      alias={payment?.quotes?.[0]?.alias || payment?.quotes?.[0]?.address}
      titular={payment?.user_info?.full_name}
      bank={titleCase(payment?.quotes?.[0]?.network)}
      expirationTimestamp={payment.expiration_timestamp}
      idSuffix={idSuffix}
    />
  );
}

function TransferData({
  paymentStatus,
  alias,
  titular,
  bank,
  amount,
  amountPaid,
  expirationTimestamp,
  idSuffix,
}) {
  if (isPaid(paymentStatus)) {
    return (
      <s-box background="base">
        <s-banner
          tone="success"
          heading="Ya recibimos tu pago y estamos preparando tu pedido."
        />
      </s-box>
    );
  }
  if (isExpired(paymentStatus)) {
    return (
      <s-box background="base">
        <s-banner
          tone="critical"
          heading="El plazo para el pago expiró. Tu orden será cancelada."
        />
      </s-box>
    );
  }
  return (
    <s-box background="base">
      <s-stack gap="base">
        <s-heading>Datos de transferencia exclusivos para esta compra</s-heading>
        <PaymentStatusBlock
          paymentStatus={paymentStatus}
          amount={amount}
          amountPaid={amountPaid}
        />
        <PaymentDetails
          alias={alias}
          titular={titular}
          bank={bank}
          amount={amount}
          expirationTimestamp={expirationTimestamp}
          idSuffix={idSuffix}
        />
      </s-stack>
    </s-box>
  );
}

const PaymentStatusBlock = ({ paymentStatus, amount, amountPaid }) => {
  if (paymentStatus === "PENDING") {
    // tone="warning" (no "info") para que el icono se vea en amarillo.
    // PENDING y UNDERPAID nunca se muestran juntos, así que comparten color
    // sin ambigüedad visual.
    return (
      <s-banner
        tone="warning"
        heading="Tu orden permanecera pendiente hasta que recibamos tu pago."
      />
    );
  }
  if (paymentStatus === "UNDERPAID") {
    // tone="info" (no "warning"/"critical") para diferenciarse visualmente
    // del banner de PENDING sin usar rojo (genera alarma innecesaria).
    const paid = Math.max(0, Math.min(Number(amountPaid) || 0, amount || 0));
    const missing = Math.max(0, (amount || 0) - paid);
    return (
      <s-banner tone="info" heading="Pago incompleto">
        <s-stack gap="small-200">
          <s-text>
            El pago recibido es inferior al de la orden de compra. Enviá el
            restante para completar la compra.
          </s-text>
          <s-text type="strong">
            Transferiste {formatMoney(paid)} de {formatMoney(amount)} — Falta{" "}
            {formatMoney(missing)}
          </s-text>
        </s-stack>
      </s-banner>
    );
  }
  return null;
};

const PaymentDetails = ({
  alias,
  titular,
  bank,
  amount,
  expirationTimestamp,
  idSuffix,
}) => {
  const formattedExpiration = formatExpirationTimestamp(expirationTimestamp);

  return (
    <s-stack gap="base" border="base" borderRadius="base" padding="base">
      <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="center">
        {formattedExpiration ? (
          <s-heading>Realiza el pago hasta el dia {formattedExpiration}</s-heading>
        ) : (
          <s-heading>Realizá el pago para completar tu compra</s-heading>
        )}
        <ExpirationCountdown expirationTimestamp={expirationTimestamp} />
      </s-grid>
      <s-text>
        Después de este plazo, los datos bancarios expirarán y tu pedido será
        cancelado. El estado de la orden se actualizara una vez recibido el
        pago. ¡No hace falta enviar comprobante!
      </s-text>
      {titular && bank ? (
        <s-stack gap="small-400">
          <s-text>Titular: {titular}</s-text>
          <s-text>Banco: {bank}</s-text>
        </s-stack>
      ) : null}

      <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="end">
        <s-text-field
          label="Alias exclusivo para esta compra"
          value={alias ?? ""}
          readOnly
        />
        <CopyButton
          id={`talo-alias-clipboard${idSuffix}`}
          text={alias ?? ""}
          accessibilityLabel="Copiar alias"
        />
      </s-grid>

      <s-grid gridTemplateColumns="1fr auto" gap="base" alignItems="end">
        <s-number-field
          label="Monto exacto"
          prefix="$"
          value={String(amount ?? "")}
          readOnly
        />
        <CopyButton
          id={`talo-amount-clipboard${idSuffix}`}
          text={String(amount ?? "")}
          accessibilityLabel="Copiar monto"
        />
      </s-grid>
    </s-stack>
  );
};

// Botón que copia `text` al portapapeles. Antes mostraba un tooltip "¡Copiado!" al
// presionar; los tooltips nuevos se abren al pasar el mouse, así que la confirmación
// ahora se muestra en el texto del botón durante dos segundos.
function CopyButton({ id, text, accessibilityLabel }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timeout = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timeout);
  }, [copied]);

  return (
    <s-box>
      <s-clipboard-item id={id} text={text} onCopy={() => setCopied(true)} />
      <s-button
        variant="secondary"
        accessibilityLabel={accessibilityLabel}
        command="--copy"
        commandFor={id}
      >
        {copied ? "¡Copiado!" : "Copiar"}
      </s-button>
    </s-box>
  );
}

// Countdown a la derecha del heading. Solo se activa si faltan menos de 24hs
// para no competir con el texto fijo durante el resto del plazo.
function ExpirationCountdown({ expirationTimestamp }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  if (!expirationTimestamp) return null;

  const remainingMs = new Date(expirationTimestamp).getTime() - now;
  if (
    Number.isNaN(remainingMs) ||
    remainingMs <= 0 ||
    remainingMs > COUNTDOWN_VISIBLE_MS
  )
    return null;

  const totalSeconds = Math.floor(remainingMs / 1000);
  const pad = (n) => String(n).padStart(2, "0");
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return (
    <s-text type="strong" tone="critical">
      {pad(hours)}:{pad(minutes)}:{pad(seconds)}
    </s-text>
  );
}

const TransferenciasSkeleton = () => {
  return (
    <s-stack gap="base" border="base" padding="base">
      <s-heading>Datos de transferencia exclusivos para esta compra</s-heading>
      <s-skeleton-paragraph />
      <s-stack gap="base" border="base" padding="base">
        <s-stack direction="inline" gap="base">
          <s-heading>Alias:</s-heading>
          <s-skeleton-paragraph />
        </s-stack>
        <s-stack direction="inline" gap="base">
          <s-heading>Monto</s-heading>
          <s-skeleton-paragraph />
        </s-stack>
      </s-stack>
    </s-stack>
  );
};
