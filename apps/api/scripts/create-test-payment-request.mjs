import { config } from 'dotenv';
import { randomInt, randomUUID } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
config({ path: resolve(projectRoot, '.env') });

const apiKey = process.env.POS_API_KEY?.trim();
if (!apiKey || apiKey.length < 32) {
  throw new Error('POS_API_KEY is missing or shorter than 32 characters in the root .env file.');
}

const apiBaseUrl = (process.env.API_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');
function parseAmountMinor(args) {
  const amountOption = args.find((argument) => argument === '--amount' || argument.startsWith('--amount='));
  if (!amountOption) return undefined;

  const amountText = amountOption === '--amount'
    ? args[args.indexOf(amountOption) + 1]
    : amountOption.slice('--amount='.length);
  if (!amountText || !/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(amountText)) {
    throw new Error('Indica el monto como número positivo con hasta dos decimales. Ejemplo: --amount 3500.50');
  }
  const [whole, fraction = ''] = amountText.split('.');
  const amountMinor = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(amountMinor) || amountMinor < 1) {
    throw new Error('El monto debe ser mayor que cero y estar dentro del límite permitido.');
  }
  return amountMinor;
}

const amountMinor = parseAmountMinor(process.argv.slice(2)) ?? randomInt(100, 5_001) * 100;
// Both identifiers are new each run, so each test creates a distinct request.
const runId = randomUUID().replaceAll('-', '').slice(0, 18).toUpperCase();
const paymentRequest = {
  externalReference: `QA-${runId}`,
  amountMinor,
  currency: '188',
  customerEmail: process.env.TEST_PAYMENT_EMAIL ?? 'brian.vargas@superbaterias.com',
  cashUser: 'TEST',
};
const idempotencyKey = randomUUID();

async function postJson(path, body, extraHeaders = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
      ...extraHeaders,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    const message = Array.isArray(result?.message)
      ? result.message.join('; ')
      : result?.message ?? `HTTP ${response.status}`;
    throw new Error(`Payment API request failed: ${message}`);
  }
  return result;
}

let created = await postJson('/v1/payment-requests', paymentRequest, {
  'Idempotency-Key': idempotencyKey,
});

if (
  created.emailDeliveryStatus !== 'SENT' &&
  ['PENDING', 'FAILED'].includes(created.status)
) {
  console.log('El enlace aún no figura como enviado; reintentando correo en la misma solicitud…');
  created = await postJson(`/v1/payment-requests/${encodeURIComponent(created.id)}/resend`);
}

console.log('Solicitud de pago creada o recuperada:');
console.log(`  Destinatario: ${paymentRequest.customerEmail}`);
console.log(`  Monto: ₡${(paymentRequest.amountMinor / 100).toFixed(2)}`);
console.log(`  ID: ${created.id}`);
console.log(`  Referencia: ${created.externalReference}`);
console.log(`  Estado: ${created.status}`);
console.log(`  Correo: ${created.emailDeliveryStatus}`);
console.log(`  Vence: ${created.expiresAt}`);

if (created.emailDeliveryStatus === 'SENT') {
  console.log('Revisa tu correo para abrir el enlace de pago.');
} else {
  console.log('No se pudo enviar el correo. Revisa la configuración SMTP y vuelve a ejecutar el script.');
}

console.log('Este script solo crea la solicitud y envía el enlace; no procesa un cargo.');
