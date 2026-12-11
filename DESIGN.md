# Super Baterías Credix Payment UI

## Product context

Customers pay a POS-generated request from a phone or computer. Staff use the existing POS to create and check requests. The payment page must make the amount, merchant, security context, and current result clear.

## Visual direction

- Register: product.
- Mood: a clear, sober checkout with the recognizable Super Baterías identity.
- Strategy: restrained neutrals with the brand's blue and yellow used for primary action and confirmation.
- Typography: system sans-serif, compact hierarchy, high legibility.
- Motion: state feedback only; honor reduced-motion preferences.

## Color tokens

Use OKLCH values and preserve readable contrast. Every color has one meaning; never use a semantic color for decoration.

| Role | Token prefix | Use for | Never use for |
| --- | --- | --- | --- |
| Action (blue) | `--color-action*`, `--color-focus` | Buttons, links, focus rings, info/processing states | Results |
| Positive (green) | `--color-positive*` | Server-confirmed payment, valid fields, "Pago protegido" badge | Buttons or anything before Credix confirms |
| Negative (red) | `--color-negative*` | Field errors, rejected payments, invalid links | Warnings that need no fix |
| Warning (amber) | `--color-warning*` | In verification, expired, unavailable | Errors the customer can fix |
| Brand accent (yellow) | `--color-brand-accent` | Brand stripe only | Any state |

Each semantic role has a base, `-text`, `-soft` (background) and `-border` variant. The source of truth is `apps/web/src/styles.css`.

The "Pagar" button is blue (action), not green: green means "the payment went through", and the customer must only see it after the server confirms.

## Components

- Use the official Super Baterías logo with meaningful alternative text.
- Use one consistent field, button, alert, and status treatment.
- Keep labels persistent; placeholders are examples, not labels.
- Provide visible loading, disabled, error, expired, approved, and rejected states.
- Keep card input values only in component memory and clear them after submission.

## Accessibility

Target WCAG 2.2 AA. Provide keyboard navigation, semantic labels, announced errors and status changes, visible focus, and reduced motion.
