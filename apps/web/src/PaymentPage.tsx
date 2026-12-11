import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import type { PaymentInfo } from './types/payment-info.type';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

type FieldName = 'cardNumber' | 'expiration' | 'cvv';
type FieldErrors = Partial<Record<FieldName, string>>;

function formatAmount(amountMinor: number, currency: '188' | '840') {
  return new Intl.NumberFormat('es-CR', {
    style: 'currency',
    currency: currency === '188' ? 'CRC' : 'USD',
    minimumFractionDigits: 2,
  }).format(amountMinor / 100);
}

function formatExpiresAt(expiresAt: string) {
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-CR', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatCardNumber(value: string) {
  return value.replace(/\D/g, '').slice(0, 16).replace(/(\d{4})(?=\d)/g, '$1 ');
}

function passesLuhn(digits: string) {
  let sum = 0;
  let double = false;
  for (let index = digits.length - 1; index >= 0; index -= 1) {
    let digit = Number(digits[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    double = !double;
  }
  return sum % 10 === 0;
}

// Mirrors the API rules so customers get feedback before the card data leaves the browser.
function validateField(field: FieldName, values: { cardNumber: string; month: string; year: string; cvv: string }) {
  if (field === 'cardNumber') {
    const digits = values.cardNumber.replace(/\D/g, '');
    if (!digits) return 'Ingresa el número de tarjeta.';
    if (digits.length < 16) return 'El número de tarjeta debe tener 16 dígitos.';
    if (!passesLuhn(digits)) return 'Revisa el número de tarjeta; parece tener un error.';
    return undefined;
  }
  if (field === 'expiration') {
    if (!values.month || !values.year) return 'Selecciona el mes y el año de vencimiento.';
    const now = new Date();
    const year = Number(values.year);
    const month = Number(values.month);
    if (year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1)) {
      return 'La tarjeta está vencida.';
    }
    return undefined;
  }
  if (!values.cvv) return 'Ingresa el código de seguridad.';
  if (values.cvv.length !== 3) return 'El código de seguridad tiene 3 dígitos.';
  return undefined;
}

const FIELD_ORDER: FieldName[] = ['cardNumber', 'expiration', 'cvv'];
const FIELD_INPUT_ID: Record<FieldName, string> = { cardNumber: 'card-number', expiration: 'expiry-month', cvv: 'cvv' };

export default function PaymentPage() {
  const { token = '' } = useParams();
  const [payment, setPayment] = useState<PaymentInfo | null>(null);
  const [logoError, setLogoError] = useState(false);
  const [pageState, setPageState] = useState<'loading' | 'ready' | 'load-error'>('loading');
  const [cardNumber, setCardNumber] = useState('');
  const [expirationMonth, setExpirationMonth] = useState('');
  const [expirationYear, setExpirationYear] = useState('');
  const [cvv, setCvv] = useState('');
  const [quota, setQuota] = useState(1);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [outcomeMessage, setOutcomeMessage] = useState('');
  const [touched, setTouched] = useState<Partial<Record<FieldName, boolean>>>({});
  const [shakeKey, setShakeKey] = useState(0);
  const [buttonShake, setButtonShake] = useState(false);
  const cvvRef = useRef<HTMLInputElement>(null);
  const monthRef = useRef<HTMLSelectElement>(null);

  const loadPayment = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch(`${API_BASE}/v1/public/payment/${encodeURIComponent(token)}`, {
      headers: { accept: 'application/json' },
      signal,
    });
    if (!response.ok) throw new Error('payment-unavailable');
    return (await response.json()) as PaymentInfo;
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    setPageState('loading');
    loadPayment(controller.signal)
      .then((result) => {
        setPayment(result);
        setQuota(result.allowedInstallments[0] ?? 1);
        setPageState('ready');
        if (result.status === 'PROCESSING') void refreshOutcome();
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setPageState('load-error');
      });
    return () => controller.abort();
  }, [loadPayment]);

  const amount = useMemo(
    () => (payment ? formatAmount(payment.amountMinor, payment.currency) : ''),
    [payment],
  );
  const expiresAtLabel = useMemo(() => (payment ? formatExpiresAt(payment.expiresAt) : ''), [payment]);

  const values = { cardNumber, month: expirationMonth, year: expirationYear, cvv };
  const errors: FieldErrors = {};
  for (const field of FIELD_ORDER) errors[field] = validateField(field, values);
  const visibleError = (field: FieldName) => (touched[field] ? errors[field] : undefined);
  const isValid = (field: FieldName) => touched[field] && !errors[field];
  const formComplete = FIELD_ORDER.every((field) => !errors[field]);

  const currentYear = new Date().getFullYear();
  const currentMonth = new Date().getMonth() + 1;

  function touch(field: FieldName) {
    setTouched((current) => (current[field] ? current : { ...current, [field]: true }));
  }

  function resetCardFields() {
    setCardNumber('');
    setExpirationMonth('');
    setExpirationYear('');
    setCvv('');
    setTouched({});
  }

  async function refreshOutcome() {
    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const updated = await loadPayment();
        setPayment(updated);
        if (updated.status === 'PAID') {
          setBusy(false);
          setOutcomeMessage('El pago fue aprobado.');
          return;
        }
        if (updated.status === 'PENDING' || updated.status === 'FAILED') {
          setBusy(false);
          setOutcomeMessage('');
          setFormError('No se registró este intento. Puedes revisar los datos e intentar de nuevo.');
          return;
        }
        if (updated.status === 'EXPIRED' || updated.status === 'CANCELLED' || updated.status === 'REVERSED') {
          setBusy(false);
          setOutcomeMessage('Esta solicitud ya no acepta pagos. Comunícate con el comercio.');
          return;
        }
        if (updated.status === 'REVIEW') {
          setBusy(false);
          setOutcomeMessage('El comercio está verificando el resultado. No vuelvas a enviar los datos de tu tarjeta.');
          return;
        }
      } catch {
        // Keep checking without exposing transport details to the customer.
      }
      await new Promise((resolve) => window.setTimeout(resolve, 1500));
    }
    setBusy(false);
    setOutcomeMessage('El pago continúa en verificación. No vuelvas a intentarlo; el comercio confirmará el resultado.');
    setPayment((current) => current ? { ...current, status: 'REVIEW' } : current);
  }

  async function submitPayment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setFormError('');
    setOutcomeMessage('');

    if (!formComplete) {
      setTouched({ cardNumber: true, expiration: true, cvv: true });
      setButtonShake(false);
      window.requestAnimationFrame(() => setButtonShake(true));
      const firstInvalid = FIELD_ORDER.find((field) => errors[field]);
      if (firstInvalid) document.getElementById(FIELD_INPUT_ID[firstInvalid])?.focus();
      return;
    }

    setBusy(true);
    const normalizedCard = cardNumber.replace(/\D/g, '');
    const expiration = `${expirationMonth}/${expirationYear}`;
    try {
      const response = await fetch(
        `${API_BASE}/v1/public/payment/${encodeURIComponent(token)}/charge`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ cardNumber: normalizedCard, expiration, cvv, quota }),
        },
      );
      const result = (await response.json()) as { status?: string; message?: string | string[] };
      const responseMessage = typeof result.message === 'string' ? result.message : undefined;
      resetCardFields();
      if (!response.ok) {
        if (response.status === 409 || response.status === 410 || response.status === 429 || response.status >= 500) {
          setOutcomeMessage('Consultando el estado del pago…');
          await refreshOutcome();
          return;
        }
        setFormError('Revisa el número de tarjeta, fecha de vencimiento, código de seguridad y cuotas.');
        setShakeKey((key) => key + 1);
        setBusy(false);
        return;
      }
      if (result.status === 'PAID') {
        setPayment((current) => current ? { ...current, status: 'PAID' } : current);
        setOutcomeMessage(responseMessage ?? 'El pago fue aprobado.');
      } else if (result.status === 'FAILED') {
        setPayment((current) => current ? { ...current, status: 'FAILED' } : current);
        setFormError(responseMessage ?? 'Credix no aprobó el pago. Verifica los datos o intenta con otro medio.');
        setShakeKey((key) => key + 1);
      } else {
        setPayment((current) => current ? { ...current, status: 'REVIEW' } : current);
        setOutcomeMessage(responseMessage ?? 'El comercio verificará el resultado.');
      }
      setBusy(false);
    } catch {
      resetCardFields();
      await refreshOutcome();
    }
  }

  function handleCardChange(event: React.ChangeEvent<HTMLInputElement>) {
    const formatted = formatCardNumber(event.target.value);
    setCardNumber(formatted);
    if (formatted.replace(/\D/g, '').length === 16) {
      touch('cardNumber');
      if (!validateField('cardNumber', { ...values, cardNumber: formatted })) monthRef.current?.focus();
    }
  }

  function handleYearChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const year = event.target.value;
    setExpirationYear(year);
    if (expirationMonth && year) {
      touch('expiration');
      if (!validateField('expiration', { ...values, year })) cvvRef.current?.focus();
    }
  }

  const usable = payment?.status === 'PENDING' || payment?.status === 'FAILED';
  const showForm = pageState === 'ready' && payment && usable && !outcomeMessage;
  const showProcessing = busy && Boolean(outcomeMessage) && !['PAID', 'REVIEW', 'EXPIRED', 'CANCELLED', 'REVERSED'].includes(payment?.status ?? '');
  const filledSteps = FIELD_ORDER.filter((field) => !errors[field]).length;
  const pageStatus = payment?.status;
  const heading = pageStatus === 'PAID'
    ? 'Pago confirmado'
    : pageStatus === 'PROCESSING' || showProcessing
      ? 'Procesando pago'
      : pageStatus === 'REVIEW'
        ? 'Pago en verificación'
        : ['EXPIRED', 'CANCELLED', 'REVERSED'].includes(pageStatus ?? '')
          ? 'Pago no disponible'
          : 'Completa tu pago';
  const introduction = pageStatus === 'PAID'
    ? 'El pago de esta solicitud fue aprobado. No necesitas volver a ingresar tus datos.'
    : pageStatus === 'PROCESSING' || showProcessing
      ? 'Estamos esperando la confirmación de Credix. No vuelvas a enviar los datos de tu tarjeta.'
      : pageStatus === 'REVIEW'
        ? 'El comercio está verificando el resultado. No vuelvas a ingresar los datos de tu tarjeta.'
        : ['EXPIRED', 'CANCELLED', 'REVERSED'].includes(pageStatus ?? '')
          ? 'Esta solicitud ya no acepta pagos. Comunícate con el comercio si necesitas ayuda.'
          : 'Ingresa los datos de tu tarjeta para procesar el pago con Credix.';

  return (
    <main className="page-shell min-h-screen px-4 py-8 text-ink sm:py-12">
      <div className="mx-auto flex w-full max-w-[460px] flex-col">
        <header className="page-header reveal">
          {logoError ? (
            <span className="brand-wordmark">SUPER BATERÍAS</span>
          ) : (
            <img className="brand-logo" src="/super-baterias-logo.png" alt="Super Baterías" onError={() => setLogoError(true)} />
          )}
          <span className="secure-indicator" aria-label="Conexión protegida">
            <LockIcon />
            <span>Pago protegido</span>
          </span>
        </header>

        <section className="payment-panel reveal" style={{ animationDelay: '60ms' }} aria-labelledby="page-title" aria-busy={pageState === 'loading' || busy}>
          <div className="panel-heading">
            <p className="merchant-label">{pageStatus === 'PAID' ? 'Transacción confirmada' : 'Pago con tarjeta'}</p>
            <h1 id="page-title">{heading}</h1>
            <p className="intro-copy">{introduction}</p>
          </div>

          {pageState === 'loading' && <LoadingSkeleton />}
          {pageState === 'load-error' && (
            <StatusPanel
              kind="error"
              title="No encontramos este enlace"
              body="Revisa que hayas abierto el enlace completo o solicita uno nuevo al comercio."
            />
          )}
          {payment?.status === 'EXPIRED' && (
            <StatusPanel kind="warning" title="El enlace venció" body="Solicita un nuevo enlace de pago al comercio." />
          )}
          {payment?.status === 'PAID' && (
            <StatusPanel kind="success" title="Pago aprobado" body="Tu pago fue confirmado. Ya puedes cerrar esta página." amount={amount} reference={payment.externalReference} />
          )}
          {payment?.status === 'REVIEW' && (
            <StatusPanel kind="warning" title="Pago en verificación" body={outcomeMessage || 'El comercio está verificando el resultado. No vuelvas a ingresar los datos de tu tarjeta.'} />
          )}
          {(payment?.status === 'PROCESSING' || showProcessing) && (
            <StatusPanel kind="info" title="Procesando pago" body="Estamos esperando la respuesta de Credix. No cierres esta página." pending />
          )}
          {(payment?.status === 'CANCELLED' || payment?.status === 'REVERSED') && (
            <StatusPanel kind="warning" title="Pago no disponible" body="Esta solicitud ya no acepta pagos. Comunícate con el comercio." />
          )}

          {showForm && payment && (
            <div className="reveal">
              <div className="order-summary" aria-label="Resumen del cobro">
                <div className="amount-block">
                  <span className="summary-caption">Monto a pagar</span>
                  <span className="amount-value">{amount}</span>
                </div>
                <dl className="summary-meta">
                  <div>
                    <dt>Referencia</dt>
                    <dd>{payment.externalReference}</dd>
                  </div>
                  {expiresAtLabel && (
                    <div>
                      <dt>Enlace válido hasta</dt>
                      <dd>{expiresAtLabel}</dd>
                    </div>
                  )}
                </dl>
              </div>

              <form onSubmit={submitPayment} className="payment-form" noValidate>
                <Field
                  id="card-number"
                  label="Número de tarjeta"
                  error={visibleError('cardNumber')}
                  valid={isValid('cardNumber')}
                >
                  <div className="input-with-icon">
                    <input
                      id="card-number"
                      name="cardnumber"
                      type="text"
                      inputMode="numeric"
                      autoComplete="cc-number"
                      placeholder="0000 0000 0000 0000"
                      maxLength={19}
                      value={cardNumber}
                      onChange={handleCardChange}
                      onBlur={() => cardNumber && touch('cardNumber')}
                      aria-invalid={Boolean(visibleError('cardNumber'))}
                      aria-describedby={visibleError('cardNumber') ? 'card-number-error' : undefined}
                      disabled={busy}
                      required
                    />
                    <span className="field-adornment" aria-hidden="true">
                      {isValid('cardNumber') ? <CheckIcon /> : <CardIcon />}
                    </span>
                  </div>
                </Field>

                <div className="form-row">
                  <Field id="expiry-month" label="Vencimiento" error={visibleError('expiration')} valid={isValid('expiration')}>
                    <div className="expiry-selects">
                      <select
                        ref={monthRef}
                        id="expiry-month"
                        name="cc-exp-month"
                        autoComplete="cc-exp-month"
                        value={expirationMonth}
                        onChange={(event) => setExpirationMonth(event.target.value)}
                        onBlur={() => expirationYear && touch('expiration')}
                        aria-invalid={Boolean(visibleError('expiration'))}
                        aria-describedby={visibleError('expiration') ? 'expiry-month-error' : undefined}
                        disabled={busy}
                        required
                      >
                        <option value="">Mes</option>
                        {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map((month) => (
                          <option key={month} value={month} disabled={expirationYear === String(currentYear) && Number(month) < currentMonth}>{month}</option>
                        ))}
                      </select>
                      <select
                        aria-label="Año de vencimiento"
                        name="cc-exp-year"
                        autoComplete="cc-exp-year"
                        value={expirationYear}
                        onChange={handleYearChange}
                        onBlur={() => touch('expiration')}
                        aria-invalid={Boolean(visibleError('expiration'))}
                        aria-describedby={visibleError('expiration') ? 'expiry-month-error' : undefined}
                        disabled={busy}
                        required
                      >
                        <option value="">Año</option>
                        {Array.from({ length: 15 }, (_, index) => String(currentYear + index)).map((year) => <option key={year} value={year}>{year}</option>)}
                      </select>
                    </div>
                  </Field>
                  <Field id="cvv" label="Código de seguridad" error={visibleError('cvv')} valid={isValid('cvv')}>
                    <div className="input-with-icon">
                      <input
                        ref={cvvRef}
                        id="cvv"
                        name="cc-csc"
                        type="password"
                        inputMode="numeric"
                        autoComplete="cc-csc"
                        placeholder="CVV"
                        maxLength={3}
                        value={cvv}
                        onChange={(event) => {
                          const next = event.target.value.replace(/\D/g, '').slice(0, 3);
                          setCvv(next);
                          if (next.length === 3) touch('cvv');
                        }}
                        onBlur={() => cvv && touch('cvv')}
                        aria-invalid={Boolean(visibleError('cvv'))}
                        aria-describedby={visibleError('cvv') ? 'cvv-error' : 'cvv-hint'}
                        disabled={busy}
                        required
                      />
                      <span className="field-adornment" aria-hidden="true">
                        {isValid('cvv') ? <CheckIcon /> : <ShieldIcon />}
                      </span>
                    </div>
                    {!visibleError('cvv') && <span className="field-hint" id="cvv-hint">3 dígitos al reverso de la tarjeta.</span>}
                  </Field>
                </div>

                <div className="form-row lower-row">
                  <div className="field-group">
                    <label htmlFor="installments">Plazo de cuotas</label>
                    <div className="select-wrap">
                      <select id="installments" name="installments" value={quota} onChange={(event) => setQuota(Number(event.target.value))} disabled={busy}>
                        {payment.allowedInstallments.map((value) => (
                          <option key={value} value={value}>{value === 1 ? '1 cuota' : `${value} cuotas`}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <p className="installment-note">Las opciones de cuotas dependen de Credix.</p>
                </div>

                {formError && (
                  <p key={shakeKey} className="form-error shake" id="form-error" role="alert">
                    <AlertIcon />
                    <span>{formError}</span>
                  </p>
                )}

                <div className="progress-track" aria-hidden="true">
                  <span style={{ transform: `scaleX(${filledSteps / FIELD_ORDER.length})` }} />
                </div>

                <button
                  className={`pay-button${formComplete ? ' is-ready' : ''}${buttonShake ? ' shake' : ''}`}
                  type="submit"
                  disabled={busy}
                  onAnimationEnd={() => setButtonShake(false)}
                >
                  {busy ? (
                    <><span className="button-spinner" aria-hidden="true" /> Procesando pago…</>
                  ) : (
                    <><LockIcon /> Pagar {amount}</>
                  )}
                </button>
                <p className="privacy-note"><LockIcon /> Tus datos de tarjeta se envían de forma segura y no se guardan en este sitio.</p>
              </form>
            </div>
          )}
        </section>

        <footer className="page-footer reveal" style={{ animationDelay: '120ms' }}>
          <span>Super Baterías</span>
          <span aria-hidden="true">·</span>
          <span>Procesado por Credix</span>
        </footer>
      </div>
    </main>
  );
}

function Field({ id, label, error, valid, children }: { id: string; label: string; error?: string; valid?: boolean; children: React.ReactNode }) {
  return (
    <div className={`field-group${error ? ' has-error' : ''}${valid ? ' is-valid' : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children}
      <span className={`field-error${error ? ' visible' : ''}`} id={`${id}-error`} aria-live="polite">
        {error && <><AlertIcon />{error}</>}
      </span>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="sr-only">Cargando los detalles del pago…</span>
      <div className="skeleton-block skeleton-amount" />
      <div className="skeleton-line" style={{ width: '60%' }} />
      <div className="skeleton-field" />
      <div className="skeleton-row"><div className="skeleton-field" /><div className="skeleton-field" /></div>
      <div className="skeleton-button" />
    </div>
  );
}

function StatusPanel({ kind, title, body, pending, amount, reference }: {
  kind: 'success' | 'error' | 'warning' | 'info';
  title: string;
  body: string;
  pending?: boolean;
  amount?: string;
  reference?: string;
}) {
  const icon = kind === 'success' ? <CheckIcon /> : kind === 'error' ? <AlertIcon /> : kind === 'warning' ? <ClockIcon /> : <LockIcon />;
  return (
    <div className={`status-panel status-${kind} reveal`} role={kind === 'error' ? 'alert' : 'status'} aria-live="polite">
      <span className={`status-icon${pending ? ' is-pending' : ''}`} aria-hidden="true">{icon}</span>
      <div>
        <h2>{title}</h2>
        <p>{body}</p>
        {amount && (
          <dl className="status-receipt">
            <div><dt>Monto</dt><dd>{amount}</dd></div>
            {reference && <div><dt>Referencia</dt><dd>{reference}</dd></div>}
          </dl>
        )}
      </div>
    </div>
  );
}

function LockIcon() { return <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="8" width="12" height="9" rx="2" /><path d="M6.5 8V6a3.5 3.5 0 0 1 7 0v2" /><path d="M10 11v3" /></svg>; }
function CardIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="15" rx="2.5" /><path d="M3 9h18M6.5 15h4" /></svg>; }
function ShieldIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" /></svg>; }
function CheckIcon() { return <svg className="check-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.5 4.5L19 7" /></svg>; }
function AlertIcon() { return <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7.5v5.5m0 3.2h.01" /></svg>; }
function ClockIcon() { return <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7" /><path d="M10 6v4l2.5 1.5" /></svg>; }
