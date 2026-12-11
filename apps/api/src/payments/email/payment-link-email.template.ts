export interface PaymentLinkEmailData {
  externalReference: string;
  amountMinor: number;
  currency: string;
  expiresAt: Date;
  link: string;
  logoUrl?: string;
}

// Colors mirror the web checkout tokens (DESIGN.md); email clients need hex values.
const COLOR = {
  bg: '#f4f6fa',
  surface: '#ffffff',
  text: '#172235',
  muted: '#566175',
  border: '#e2e6ee',
  action: '#123c72',
  brandAccent: '#f6d13a',
  positiveSoft: '#eef8f1',
  positiveText: '#1f5a36',
};

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function formatEmailAmount(amountMinor: number, currency: string) {
  return new Intl.NumberFormat('es-CR', {
    style: 'currency',
    currency: currency === '840' ? 'USD' : 'CRC',
    minimumFractionDigits: 2,
  }).format(amountMinor / 100);
}

export function formatEmailExpiration(expiresAt: Date) {
  return new Intl.DateTimeFormat('es-CR', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Costa_Rica',
  }).format(expiresAt);
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const escapes: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return escapes[character];
  });
}

export function buildPaymentLinkEmail(data: PaymentLinkEmailData) {
  const amount = formatEmailAmount(data.amountMinor, data.currency);
  const expiration = formatEmailExpiration(data.expiresAt);
  const subject = `Tu enlace de pago por ${amount} · Super Baterías`;

  const text = [
    'Tu pago está listo',
    '',
    `Monto a pagar: ${amount}`,
    `Referencia: ${data.externalReference}`,
    `Enlace válido hasta: ${expiration}`,
    '',
    'Completa el pago de forma segura aquí:',
    data.link,
    '',
    'Puedes pagar en cuotas según las opciones disponibles con Credix.',
    'Super Baterías nunca te pedirá los datos de tu tarjeta por correo, teléfono o mensaje.',
    'Si no reconoces esta solicitud, puedes ignorar este correo.',
    '',
    'Super Baterías · Pago procesado por Credix',
  ].join('\n');

  const safe = {
    reference: escapeHtml(data.externalReference),
    link: escapeHtml(data.link),
    amount: escapeHtml(amount),
    expiration: escapeHtml(expiration),
    logoUrl: data.logoUrl ? escapeHtml(data.logoUrl) : undefined,
  };

  const brand = safe.logoUrl
    ? `<img src="${safe.logoUrl}" width="160" height="36" alt="Super Baterías" style="display:block;width:160px;max-width:160px;height:36px;border:0;outline:none;text-decoration:none">`
    : `<span style="font-family:${FONT};font-size:18px;font-weight:800;letter-spacing:-0.5px;color:${COLOR.action}">SUPER BATERÍAS</span>`;

  const detailRow = (label: string, value: string, last = false) => `
              <tr>
                <td style="padding:10px 0;${last ? '' : `border-bottom:1px solid ${COLOR.border};`}font-family:${FONT};font-size:14px;color:${COLOR.muted}">${label}</td>
                <td align="right" style="padding:10px 0;${last ? '' : `border-bottom:1px solid ${COLOR.border};`}font-family:${FONT};font-size:14px;font-weight:600;color:${COLOR.text}">${value}</td>
              </tr>`;

  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<meta name="supported-color-schemes" content="light">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:${COLOR.bg};-webkit-text-size-adjust:100%">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">Paga ${safe.amount} de forma segura. Referencia ${safe.reference}.&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;&#8199;&#847;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${COLOR.bg}">
    <tr>
      <td align="center" style="padding:32px 16px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px">
          <tr>
            <td style="padding:0 4px 20px">${brand}</td>
          </tr>
          <tr>
            <td style="background:${COLOR.surface};border:1px solid ${COLOR.border};border-radius:14px;overflow:hidden">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td width="72%" height="4" style="height:4px;line-height:4px;font-size:0;background:${COLOR.action}">&nbsp;</td>
                  <td width="28%" height="4" style="height:4px;line-height:4px;font-size:0;background:${COLOR.brandAccent}">&nbsp;</td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding:32px 32px 8px">
                    <p style="margin:0 0 6px;font-family:${FONT};font-size:12px;font-weight:700;letter-spacing:1px;text-transform:uppercase;color:${COLOR.action}">Pago con tarjeta</p>
                    <h1 style="margin:0;font-family:${FONT};font-size:24px;line-height:1.25;font-weight:700;color:${COLOR.text}">Tu pago está listo</h1>
                    <p style="margin:10px 0 0;font-family:${FONT};font-size:15px;line-height:1.6;color:${COLOR.muted}">Completa el pago de tu compra desde el celular o la computadora, cuando te quede cómodo.</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:20px 32px 4px">
                    <p style="margin:0;font-family:${FONT};font-size:13px;color:${COLOR.muted}">Monto a pagar</p>
                    <p style="margin:4px 0 0;font-family:${FONT};font-size:32px;line-height:1.15;font-weight:800;letter-spacing:-0.5px;color:${COLOR.text}">${safe.amount}</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:12px 32px 0">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">${detailRow('Referencia', safe.reference)}${detailRow('Válido hasta', safe.expiration, true)}
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:24px 32px 8px">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td align="center" bgcolor="${COLOR.action}" style="border-radius:10px">
                          <a href="${safe.link}" target="_blank" rel="noopener" style="display:block;padding:15px 24px;font-family:${FONT};font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:10px">Pagar ${safe.amount}</a>
                        </td>
                      </tr>
                    </table>
                    <p style="margin:12px 0 0;font-family:${FONT};font-size:13px;line-height:1.5;color:${COLOR.muted};text-align:center">Puedes pagar en cuotas según las opciones de Credix.</p>
                  </td>
                </tr>
                <tr>
                  <td style="padding:20px 32px 0">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                      <tr>
                        <td style="background:${COLOR.positiveSoft};border-radius:10px;padding:14px 16px;font-family:${FONT};font-size:13px;line-height:1.55;color:${COLOR.positiveText}">
                          <strong>Pago protegido.</strong> Tus datos de tarjeta solo se ingresan en la página de pago y no se guardan. Super Baterías nunca te los pedirá por correo, teléfono o mensaje.
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
                <tr>
                  <td style="padding:20px 32px 30px">
                    <p style="margin:0;font-family:${FONT};font-size:12px;line-height:1.6;color:${COLOR.muted}">¿El botón no funciona? Copia y pega este enlace en tu navegador:<br><a href="${safe.link}" target="_blank" rel="noopener" style="color:${COLOR.action};word-break:break-all">${safe.link}</a></p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:20px 8px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${COLOR.muted};text-align:center">
              Si no reconoces esta solicitud, puedes ignorar este correo.<br>
              Super Baterías · Pago procesado por Credix
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { subject, text, html };
}
