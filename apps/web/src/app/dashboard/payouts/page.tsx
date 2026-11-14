import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import {
  DashboardSidebar,
  type DashboardSession,
} from '../dashboard-control-room';
import {
  type FinanceTransaction,
  summarizeTransactions,
} from './payout-summary';
import styles from './payouts.module.css';

const apiOrigin = (
  process.env.NEXT_PUBLIC_API_ORIGIN ?? 'http://localhost:3001'
).replace(/\/$/, '');

type PaymentAccount = Readonly<{
  id: string;
  provider: string;
  country: string;
  settlementCurrency: string;
  supportedCurrencies: readonly string[];
  status: string;
  capabilities: Readonly<{
    charges: boolean;
    payouts: boolean;
    platformFees: boolean;
  }>;
  version: string;
  updatedAt: string;
}>;

type PaymentOperation = Readonly<{
  id: string;
  provider: string;
  operationType: string;
  status: string;
  amount: Readonly<{ amountMinor: string; currency: string }>;
  occurredAt: string;
}>;

type TransactionWithOperations = FinanceTransaction &
  Readonly<{ operations: readonly PaymentOperation[] }>;

export default async function PayoutsPage() {
  const cookieHeader = (await cookies())
    .getAll()
    .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
    .join('; ');
  const headers = cookieHeader === '' ? undefined : { cookie: cookieHeader };
  const [sessionResponse, accountsResponse, transactionsResponse] =
    await Promise.all([
      fetch(`${apiOrigin}/api/v1/session`, { cache: 'no-store', headers }),
      fetch(`${apiOrigin}/api/v1/payment-accounts`, {
        cache: 'no-store',
        headers,
      }),
      fetch(`${apiOrigin}/api/v1/transactions?limit=100`, {
        cache: 'no-store',
        headers,
      }),
    ]);

  if (sessionResponse.status === 401) redirect('/');
  if (!sessionResponse.ok) redirect('/dashboard');

  const session = (await sessionResponse.json()) as DashboardSession;
  const accounts = accountsResponse.ok
    ? ((await accountsResponse.json()) as { items: PaymentAccount[] }).items
    : [];
  const transactions = transactionsResponse.ok
    ? ((await transactionsResponse.json()) as { items: FinanceTransaction[] })
        .items
    : [];
  const transactionsWithOperations = await loadOperations(
    transactions.slice(0, 25),
    headers,
  );
  const summary = summarizeTransactions(transactions);
  const operations = transactionsWithOperations
    .flatMap((transaction) =>
      transaction.operations.map((operation) => ({
        ...operation,
        transactionId: transaction.id,
      })),
    )
    .sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
  // Saved capability records are not proof of an active money-moving adapter.
  const payoutReady = false;

  return (
    <main className={styles.shell}>
      <DashboardSidebar active="payouts" session={session} />
      <section className={styles.workspace}>
        <header className={styles.pageHeader}>
          <div>
            <span>FINANCE / SETTLEMENTS</span>
            <h1>Вывод средств</h1>
            <p>
              Платёжные интеграции готовятся. Приём денег и выплаты отключены.
              Суммы внутреннего журнала не являются доступным балансом
              провайдера.
            </p>
          </div>
          <div className={styles.financeState} data-ready={payoutReady}>
            <i />
            <span>
              <small>ВЫПЛАТЫ</small>
              <b>{payoutReady ? 'ДОСТУПНЫ' : 'НЕ ПОДКЛЮЧЕНЫ'}</b>
            </span>
          </div>
        </header>

        <section
          className={styles.pixelPanel}
          aria-label="План платёжных интеграций"
        >
          <header className={styles.panelHeader}>
            <div>
              <span>INTEGRATION PLAN / DISABLED</span>
              <h2>Платёжные заготовки</h2>
            </div>
            <b>БЕЗ РЕАЛЬНЫХ ДЕНЕГ</b>
          </header>
          <div className={styles.providerChoices}>
            <ProviderChoice
              name="ЮKassa"
              icon="hn-credit-card-solid"
              description="Планируем российские карты и СБП. Приём, возвраты и отдельно согласованные выплаты пока отключены."
            />
            <ProviderChoice
              name="Yuno"
              icon="hn-globe-solid"
              description="Планируем зарубежные платежи. Доступность для нашего бизнеса и платёжных партнёров ещё нужно подтвердить."
            />
            <ProviderChoice
              name="DonationAlerts"
              icon="hn-bolt-solid"
              description="Только предполагаемый способ вывода. Механизм перевода не подтверждён. Донаты и сообщения из DA не читаем."
            />
          </div>
        </section>

        <section className={styles.summaryGrid}>
          {summary.currencies.length === 0 ? (
            <article className={styles.summaryCard}>
              <span>РАСЧЁТНОЕ НАЧИСЛЕНИЕ</span>
              <strong>0</strong>
              <small>Успешных платежей пока нет</small>
            </article>
          ) : (
            summary.currencies.map((currency) => (
              <article className={styles.summaryCard} key={currency.currency}>
                <span>К ЗАЧИСЛЕНИЮ / {currency.currency}</span>
                <strong>
                  {formatMoney(currency.netMinor, currency.currency)}
                </strong>
                <small>
                  {currency.successfulCount} успешных платежей · после комиссий
                </small>
              </article>
            ))
          )}
          <article className={styles.summaryCard}>
            <span>В ОБРАБОТКЕ</span>
            <strong>{summary.pendingCount}</strong>
            <small>Созданные и обрабатываемые платежи</small>
          </article>
          <article className={styles.summaryCard} data-warning>
            <span>ВОЗВРАТЫ / СПОРЫ</span>
            <strong>{summary.reversedCount}</strong>
            <small>Операции, требующие сверки</small>
          </article>
        </section>

        <div className={styles.mainGrid}>
          <section className={styles.pixelPanel}>
            <header className={styles.panelHeader}>
              <div>
                <span>01 / PAYMENT DESTINATIONS</span>
                <h2>Куда получать деньги</h2>
              </div>
              <b>{accounts.length} ПОДКЛЮЧЕНО</b>
            </header>

            {accounts.length === 0 ? (
              <div className={styles.providerChoices}>
                <ProviderChoice
                  description="Выплаты на карту или расчётный счёт через split-провайдера. Требуется реальный KYC и договор с провайдером."
                  icon="hn-credit-card-solid"
                  name="Банковская карта"
                />
                <ProviderChoice
                  description="Предполагаемый вывод в DonationAlerts. Способ перевода ещё не подтверждён; подключение и выплаты отключены."
                  icon="hn-bolt-solid"
                  name="DonationAlerts"
                />
              </div>
            ) : (
              <div className={styles.accountList}>
                {accounts.map((account) => (
                  <article className={styles.accountCard} key={account.id}>
                    <div className={styles.providerIcon}>
                      <i className={`hn ${providerIcon(account.provider)}`} />
                    </div>
                    <div className={styles.accountIdentity}>
                      <span>{providerLabel(account.provider)}</span>
                      <b>
                        {account.country} · {account.settlementCurrency}
                      </b>
                      <small>
                        Обновлено {formatDate(account.updatedAt)} · версия{' '}
                        {account.version}
                      </small>
                    </div>
                    <span
                      className={styles.accountStatus}
                      data-ready={account.capabilities.payouts}
                    >
                      {accountStatusLabel(account.status)}
                    </span>
                    <div className={styles.capabilities}>
                      <Capability
                        enabled={account.capabilities.charges}
                        label="ПРИЁМ"
                      />
                      <Capability
                        enabled={account.capabilities.platformFees}
                        label="КОМИССИЯ"
                      />
                      <Capability
                        enabled={account.capabilities.payouts}
                        label="ВЫПЛАТЫ"
                      />
                    </div>
                    <div className={styles.currencyList}>
                      {account.supportedCurrencies.map((currency) => (
                        <span key={currency}>{currency}</span>
                      ))}
                    </div>
                    <button
                      disabled
                      title={
                        account.capabilities.payouts
                          ? 'Запрос выплаты появится после подключения API провайдера'
                          : 'Провайдер не разрешил выплаты'
                      }
                      type="button"
                    >
                      {account.capabilities.payouts
                        ? 'API ВЫПЛАТЫ ЕЩЁ НЕ ПОДКЛЮЧЁН'
                        : 'ВЫПЛАТЫ НЕДОСТУПНЫ'}
                    </button>
                  </article>
                ))}
              </div>
            )}
          </section>

          <aside className={styles.pixelPanel}>
            <header className={styles.panelHeader}>
              <div>
                <span>02 / FEE LEDGER</span>
                <h2>Комиссии</h2>
              </div>
            </header>
            {summary.currencies.length === 0 ? (
              <div className={styles.emptyLedger}>
                Комиссии появятся после первого успешного платежа.
              </div>
            ) : (
              <div className={styles.feeLedger}>
                {summary.currencies.map((currency) => (
                  <section key={currency.currency}>
                    <h3>{currency.currency}</h3>
                    <FeeRow
                      label="Принято"
                      value={formatMoney(
                        currency.grossMinor,
                        currency.currency,
                      )}
                    />
                    <FeeRow
                      label="Комиссия Boss Battle"
                      value={`−${formatMoney(currency.platformFeeMinor, currency.currency)}`}
                    />
                    <FeeRow
                      label="Комиссия провайдера"
                      value={`−${formatMoney(currency.providerFeeMinor, currency.currency)}`}
                    />
                    <FeeRow
                      emphasis
                      label="Расчётный итог"
                      value={formatMoney(currency.netMinor, currency.currency)}
                    />
                  </section>
                ))}
              </div>
            )}
            <p className={styles.balanceWarning}>
              <i className="hn hn-info-circle-solid" /> Баланс и дата
              фактической выплаты должны приходить от платёжного провайдера.
              Пока адаптер не подключён, Boss Battle показывает только
              собственный неизменяемый журнал.
            </p>
          </aside>
        </div>

        <section className={styles.pixelPanel}>
          <header className={styles.panelHeader}>
            <div>
              <span>03 / PROVIDER OPERATIONS</span>
              <h2>Журнал операций</h2>
            </div>
            <b>{operations.length} ОПЕРАЦИЙ</b>
          </header>
          {operations.length === 0 ? (
            <div className={styles.emptyOperations}>
              <i className="hn hn-coins-solid" />
              <b>Операций пока нет</b>
              <span>
                Здесь появятся списания, возвраты, споры, settlement и payout.
              </span>
            </div>
          ) : (
            <div className={styles.operationsTable}>
              <header>
                <span>ДАТА</span>
                <span>ОПЕРАЦИЯ</span>
                <span>ПРОВАЙДЕР</span>
                <span>СТАТУС</span>
                <span>СУММА</span>
              </header>
              {operations.map((operation) => (
                <div key={operation.id}>
                  <time>{formatDate(operation.occurredAt)}</time>
                  <b>{operationLabel(operation.operationType)}</b>
                  <span>{providerLabel(operation.provider)}</span>
                  <span data-status={operation.status}>
                    {operationStatusLabel(operation.status)}
                  </span>
                  <strong>
                    {formatMoney(
                      operation.amount.amountMinor,
                      operation.amount.currency,
                    )}
                  </strong>
                </div>
              ))}
            </div>
          )}
        </section>
      </section>
    </main>
  );
}

async function loadOperations(
  transactions: readonly FinanceTransaction[],
  headers: { cookie: string } | undefined,
): Promise<readonly TransactionWithOperations[]> {
  return Promise.all(
    transactions.map(async (transaction) => {
      const response = await fetch(
        `${apiOrigin}/api/v1/transactions/${encodeURIComponent(transaction.id)}/operations`,
        { cache: 'no-store', headers },
      );
      const operations = response.ok
        ? ((await response.json()) as { items: PaymentOperation[] }).items
        : [];
      return { ...transaction, operations };
    }),
  );
}

function ProviderChoice({
  description,
  icon,
  name,
}: Readonly<{ description: string; icon: string; name: string }>) {
  return (
    <article className={styles.providerChoice}>
      <i className={`hn ${icon}`} />
      <div>
        <h3>{name}</h3>
        <p>{description}</p>
      </div>
      <button disabled type="button">
        АДАПТЕР НЕ ПОДКЛЮЧЁН
      </button>
    </article>
  );
}

function Capability({
  enabled,
  label,
}: Readonly<{ enabled: boolean; label: string }>) {
  return (
    <span data-enabled={enabled}>
      <i /> {label}
    </span>
  );
}

function FeeRow({
  emphasis = false,
  label,
  value,
}: Readonly<{ emphasis?: boolean; label: string; value: string }>) {
  return (
    <div data-emphasis={emphasis}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function providerLabel(provider: string): string {
  if (provider === 'yookassa') return 'YooKassa';
  if (provider === 'stripe_connect') return 'Stripe Connect';
  if (provider === 'donation_alerts') return 'DonationAlerts';
  if (provider === 'test_split') return 'Тестовый split';
  return provider;
}

function providerIcon(provider: string): string {
  if (provider === 'donation_alerts') return 'hn-bolt-solid';
  if (provider === 'test_split') return 'hn-science';
  return 'hn-credit-card-solid';
}

function accountStatusLabel(status: string): string {
  if (status === 'payouts_enabled') return 'ВЫПЛАТЫ ДОСТУПНЫ';
  if (status === 'charges_enabled') return 'ПРИЁМ ВКЛЮЧЁН';
  if (status === 'information_required') return 'НУЖНЫ ДАННЫЕ';
  if (status === 'provider_review') return 'ПРОВЕРКА ПРОВАЙДЕРА';
  if (status === 'restricted') return 'ЕСТЬ ОГРАНИЧЕНИЯ';
  if (status === 'disabled') return 'ОТКЛЮЧЁН';
  return 'НЕ НАСТРОЕН';
}

function operationLabel(type: string): string {
  const labels: Record<string, string> = {
    authorization: 'Авторизация',
    capture: 'Зачисление',
    cancellation: 'Отмена',
    refund: 'Возврат',
    dispute: 'Спор',
    fee_adjustment: 'Корректировка комиссии',
    payout: 'Выплата',
    settlement: 'Расчёт с провайдером',
  };
  return labels[type] ?? type;
}

function operationStatusLabel(status: string): string {
  if (status === 'succeeded') return 'УСПЕШНО';
  if (status === 'pending') return 'В ОБРАБОТКЕ';
  if (status === 'failed') return 'ОШИБКА';
  return status.toUpperCase();
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

function formatMoney(amountMinor: string, currency: string): string {
  const digits = currencyDigits(currency);
  return new Intl.NumberFormat('ru-RU', {
    style: 'currency',
    currency,
    maximumFractionDigits: digits,
  }).format(Number(amountMinor) / 10 ** digits);
}

function currencyDigits(currency: string): number {
  try {
    return (
      new Intl.NumberFormat('ru-RU', {
        style: 'currency',
        currency,
      }).resolvedOptions().maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}
