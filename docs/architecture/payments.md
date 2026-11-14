# Payments and platform commission

Status: draft 0.1

## Updated delivery decision — 2026-10-11

The current [Russian production roadmap](../production-roadmap.ru.md) takes
precedence over the historical disabled-placeholder phase below. Complete real
provider adapters and the financial lifecycle in sandbox before activation, while
keeping live money movement explicitly disabled. Merchant approval, supported
corridors, payout capabilities, contractual/fiscal duties and controlled live
acceptance remain external activation gates; credentials alone enable nothing.
Unconfirmed DonationAlerts payout mechanics must not be simulated as an integration.

## Delivery decision — 2026-10-03

Current work prepares disabled integration boundaries only; live payments and
payouts are deferred. YooKassa is the intended Russian payment rail, Yuno the
intended foreign payment routing layer. DonationAlerts is a proposed payout
destination only, not a donation/message ingestion source; its transfer mechanism
is unconfirmed. Older connected-account/split-payment suggestions below remain
design alternatives, not an approved contract or implemented capability.

Placeholders must fail explicitly without external money-moving requests,
successful financial records, balance credits or enabled provider capabilities.
Development combat tests are not payments. No live keys or additional services
are required for this phase.

The planned donor-cover option increases the charged gross amount to cover only
the donation commission. Damage is based on the requested donation, excluding
that surcharge. Streamer payout commission is charged separately. These rules
require server-authoritative previews and frozen snapshots before live activation.

### Commission preview calculation checkpoint

Migration `0033_donation_commission_twelve_percent` sets the new-account default to
1200 basis points and upgrades legacy 1000-basis-point revision-1 policies to 1200
with revision 2. Other rates and revised policies are preserved. Frozen quotes and
transactions retain their old policy snapshots. This is the agreed donation
commission, not a provider tariff or the separate payout commission.

`calculateDonationPreview` in the domain package now implements the pure estimate
in integer currency minor units. The existing persisted quote calculation is
unchanged. The public `POST /api/v1/public/streamers/{slug}/donation-quotes/preview`
route now exposes the estimate using the published page, active battle and saved
streamer commission policy. It does not require a payment account, create financial
records or contact providers. The donor form now offers cover, requests this
preview and displays gross/fee/net alongside damage. Changes to amount, currency
or cover clear the previous result; battle replacement/inactivity aborts it.
Results are labelled nonfinancial estimates and clear after 60 seconds, not frozen
payment quotes. The payment action stays disabled.

- Without cover: the payer pays the requested donation; the existing fee deduction
  rounds down and the streamer receives the remainder.
- With cover: `payer = ceil(donation * 10000 / (10000 - rateBasisPoints))`.
  The streamer receives exactly the requested donation. The fee is `payer -
donation`, including the upward-rounding remainder. A covered 100% fee is
  impossible and rejected.
- Damage and minimum/band matching use the requested donation, not the gross.
- Rates are supplied by the caller, not hardcoded provider tariffs. At the planned
  1200 basis points, 100/200/300/500 RUB produce gross amounts of
  113.64/227.28/340.91/568.19 RUB. There is no currency conversion, fixed provider
  fee, payout commission or tax calculation in this estimate.

Before activation, connect the donor form and freeze both requested and gross
amounts in the real checkout contract. Do
not reuse the legacy quote's single amount as both damage basis and gross payment.

This is a technical product design, not legal or tax advice. Provider approval,
contracts, KYC, fiscalization, and jurisdiction-specific obligations are launch
gates.

## Goals

- accept viewer donations in supported regional currencies;
- settle the streamer share through provider-supported platform mechanics;
- retain a transparent Boss Battle commission;
- calculate donation damage deterministically;
- support refunds, disputes, reconciliation, and audit;
- avoid coupling the battle engine to one provider.

## Provider model

Each provider adapter declares capabilities rather than pretending every
provider works identically:

```ts
type PaymentCapabilities = {
  countries: string[];
  presentmentCurrencies: string[];
  connectedAccounts: boolean;
  splitPayments: boolean;
  destinationCharges: boolean;
  refunds: 'none' | 'full' | 'partial';
  disputes: boolean;
  paymentMethods: string[];
};
```

Expected provider classes:

- CIS/Russia provider with approved platform/split-payment onboarding;
- global provider with connected accounts and platform commission;
- future regional adapters where neither covers legal entities or viewer payment
  methods sufficiently.

Provider selection is server-side and based on the streamer's onboarded payment
account and currency. “Worldwide” means a routed set of supported corridors, not
one universal provider.

## Streamer onboarding

Payment onboarding is a capability state machine:

```text
not_started
-> information_required
-> provider_review
-> charges_enabled
-> payouts_enabled

Any state may become restricted or disabled.
```

The dashboard must distinguish:

- account exists;
- viewer charges are enabled;
- platform fee can be collected;
- payouts/settlement are enabled;
- additional legal or tax information is required.

A streamer cannot publish donation checkout until all required capabilities are
active.

## Currency and damage

Money is represented in minor units plus ISO currency. Damage bands are defined
per presentment currency:

```text
RUB: 100–299 -> 100 damage
USD: 2–4.99 -> 100 damage
EUR: 2–4.99 -> 100 damage
```

The system does not silently convert a RUB band using a live exchange rate at
checkout. Streamers may configure bands per currency or copy suggested bands
through an explicit UI action. This prevents damage changing unpredictably with
FX movement.

Zero-decimal and non-two-decimal currencies must use provider/ISO currency
metadata rather than assuming 100 minor units per major unit.

## Donation quote

Before checkout, the API creates a short-lived signed server record containing:

- streamer and battle IDs;
- amount and currency;
- expected damage;
- damage profile and battle rule revision;
- selected payment account/provider;
- commission policy revision;
- expiry timestamp.

The quote is informational until payment succeeds. It prevents the client from
submitting calculated damage or platform fees.

Implementation status (2026-09-21): the quote foundation and payment-account
capability model are implemented. A quote freezes the active battle rules,
selected eligible payment account/provider, platform commission revision,
gross/platform/streamer minor-unit split, and supports idempotent retries. The
provider-independent transaction/operation ledger, checkout reservation,
provider-status transition state machine, financial balance checks, public
status polling, dashboard history, and durable conversion of a successful
payment into bound-battle damage are also implemented. Late success remains a
valid financial transaction and records zero damage if its original battle has
ended. Real provider adapters are still absent, so the public API cannot yet
create a hosted checkout.

## Payment lifecycle

Internal transaction states:

```text
created
-> pending_viewer_action
-> processing
-> succeeded

created/pending/processing -> cancelled
created/pending/processing -> failed
succeeded -> partially_refunded
succeeded/partially_refunded -> refunded
succeeded -> disputed
```

Provider states are retained separately so an adapter can map richer provider
behavior without changing the stable internal state machine.

Browser redirect success is never proof of payment. Only an authenticated
provider webhook or provider API reconciliation transitions money to succeeded.

## Successful payment flow

```text
verified provider webhook
-> inbox deduplication
-> lock transaction
-> validate legal state transition
-> store financial operation and final fee breakdown
-> mark transaction succeeded
-> write payment.succeeded.v1 to outbox
-> acknowledge provider
-> damage worker submits donation DamageEvent
-> battle applies hit idempotently using transaction identity
```

Payment success and damage are deliberately separated. A battle failure cannot
roll back or duplicate a completed financial transaction.

## Commission accounting

Every successful donation stores immutable snapshots of:

- gross viewer amount;
- provider fee when known;
- Boss Battle platform fee;
- streamer gross allocation;
- streamer settlement/net amount when known;
- tax/VAT components when supplied;
- commission policy ID, type, rate, and fixed component;
- provider operation and settlement identifiers.

Percentage calculations use integer-safe decimal arithmetic and a documented
rounding direction. The platform never derives historical fees from the current
commission setting.

## Idempotency

Separate keys exist for:

- client checkout creation;
- provider create-payment call;
- each provider webhook event;
- capture, refund, and cancellation operation;
- conversion of successful payment into a damage event.

Retrying any layer returns or reconstructs the original result. It does not
create another charge, refund, platform fee, or hit.

## Late and concurrent completion

The quote binds the donation to one battle. If the payment succeeds after that
battle is no longer active:

- financial success remains valid;
- transaction history shows the donation;
- combat outcome is `ignored_battle_ended` and damage is zero;
- no automatic transfer to another battle occurs;
- the donor-facing page explains that damage is applied only if the displayed
  battle remains active when payment completes.

This behavior is deterministic and avoids surprising a different future boss.

## Refunds

- Full and partial refunds create append-only payment operations.
- A refund does not restore boss HP or rewrite a completed battle.
- The transaction and analytics expose refunded gross and fee amounts.
- Provider limitations determine whether the platform fee is returned and who
  funds it; the exact result is stored, not inferred.
- Manual refund actions require authorization, reason, idempotency key, and
  audit log entry.

## Disputes and chargebacks

Where supported, disputes are imported as provider events and linked to the
transaction. They affect financial reporting and risk controls but do not edit
historical damage.

Risk controls may include:

- amount and velocity limits;
- elevated review for newly onboarded streamers;
- country/currency restrictions;
- blocking compromised donors or payment methods through provider tools;
- configurable maximum damage-producing donation while allowing larger support
  donations with capped damage.

## Reconciliation

Webhook processing is primary but not sufficient. Scheduled reconciliation:

- queries non-terminal or recently changed provider payments;
- compares provider and internal status/amount/currency;
- records mismatches;
- repairs safe missed transitions idempotently;
- escalates financial discrepancies to operations;
- ingests provider reports/settlements when available.

Daily controls compare counts and sums by provider, currency, status, platform
fee, and streamer allocation.

## Privacy and security

- Boss Battle never stores raw card details.
- Hosted checkout or provider tokenization handles payment instruments.
- Webhook signatures use raw bodies and provider-specific replay protections.
- Return URLs are allowlisted.
- Provider secrets live in a secret store/encrypted credential boundary.
- Financial endpoints and operations have stricter audit and authorization.
- Donor messages are treated as untrusted text in dashboards and overlays.

## Product UI requirements

Streamer dashboard shows:

- onboarding capability state per provider;
- supported currencies and payment methods;
- gross donations, platform fee, provider fee, and streamer amount;
- transaction status, battle, donor, expected and applied damage;
- refunds/disputes and reconciliation warnings.

Viewer page shows before checkout:

- amount, currency, expected damage, and any cap;
- current boss and remaining HP;
- platform/streamer recipient disclosure required by provider or law;
- late-payment damage behavior;
- anonymous/public display choice;
- final provider-hosted confirmation path.

## Launch gates for each provider

- written confirmation that the platform/streamer/donation model is permitted;
- approved platform account and connected-recipient onboarding;
- successful test onboarding for a representative streamer legal type;
- successful payment, fee split, partial/full refund, and webhook retry tests;
- confirmed receipt/fiscalization responsibility;
- confirmed dispute and payout behavior;
- reconciliation procedure exercised with provider reports;
- privacy policy, terms, refund policy, and required disclosures reviewed.

## Known regional direction

For Russia/CIS, YooKassa split payments is a candidate but requires platform and
seller onboarding under provider rules. For other regions, a connected-account
provider must be selected based on the platform's actual legal entity and target
streamer countries. Provider names remain configuration/adapter choices rather
than domain types.

References:

- YooKassa split payments basics:
  https://yookassa.ru/developers/solutions-for-platforms/split-payments/basics
- YooKassa payment and platform fee fields:
  https://yookassa.ru/developers/solutions-for-platforms/split-payments/payments
- Stripe supported account countries:
  https://stripe.com/global
