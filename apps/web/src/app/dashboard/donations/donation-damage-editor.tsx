'use client';

import { useMemo, useState } from 'react';
import {
  DashboardSidebar,
  type DashboardSession,
} from '../dashboard-control-room';
import type { DamageProfileView } from '../bosses/boss-library';
import dashboardStyles from '../dashboard.module.css';
import {
  calculateDonationPreview,
  type EditableDonationBand,
  formatInteger,
  formatMajor,
  majorToMinor,
  minorToMajor,
  numericInput,
  validateDonationBands,
} from './donation-rules';
import styles from './donations.module.css';

export function DonationDamageEditor({
  apiOrigin,
  session,
  initialProfile,
}: Readonly<{
  apiOrigin: string;
  session: DashboardSession;
  initialProfile: DamageProfileView | null;
}>) {
  const [profile, setProfile] = useState<DamageProfileView>(
    initialProfile ?? emptyDamageProfile(),
  );
  const [currency, setCurrency] = useState(profile.defaultCurrency);
  const [currencyBands, setCurrencyBands] = useState<
    Record<string, readonly EditableDonationBand[]>
  >(() => toCurrencyBands(profile));
  const bands = useMemo(
    () => currencyBands[currency] ?? [],
    [currencyBands, currency],
  );
  const [newCurrency, setNewCurrency] = useState('USD');
  function setBands(
    update: (
      current: readonly EditableDonationBand[],
    ) => readonly EditableDonationBand[],
  ) {
    setCurrencyBands((current) => ({
      ...current,
      [currency]: update(current[currency] ?? []),
    }));
  }
  const [testMajor, setTestMajor] = useState(
    () => bands[0]?.minimumMajor ?? '100',
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    kind: 'error' | 'success';
    text: string;
  } | null>(null);
  const validation = useMemo(
    () =>
      Object.entries(currencyBands)
        .map(([code, rows]) => {
          const error = validateDonationBands(rows, code);
          return error === null ? null : `${code}: ${error}`;
        })
        .find((error) => error !== null) ?? null,
    [currencyBands],
  );
  const testResult = useMemo(
    () => calculateDonationPreview(bands, testMajor, currency),
    [bands, currency, testMajor],
  );

  function updateBand(
    index: number,
    field: keyof EditableDonationBand,
    value: string,
  ) {
    setBands((current) =>
      current.map((band, bandIndex) =>
        bandIndex === index ? { ...band, [field]: numericInput(value) } : band,
      ),
    );
  }

  function addBand() {
    setBands((current) => {
      const previous = current.at(-1);
      const minimumMajor =
        previous?.maximumMajor || previous?.minimumMajor || '100';
      return [
        ...current,
        { minimumMajor, maximumMajor: '', damage: previous?.damage ?? '500' },
      ];
    });
  }

  async function save() {
    if (validation !== null) {
      setMessage({ kind: 'error', text: validation });
      return;
    }
    const normalizedCurrency = profile.defaultCurrency;
    const donationBands = Object.entries(currencyBands).flatMap(
      ([code, rows]) =>
        rows.map((band) => ({
          currency: code,
          minimumAmountMinor: majorToMinor(band.minimumMajor, code) ?? '0',
          ...(band.maximumMajor === ''
            ? {}
            : {
                maximumAmountMinor:
                  majorToMinor(band.maximumMajor, code) ?? '0',
              }),
          damage: band.damage,
        })),
    );
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch(`${apiOrigin}/api/v1/damage-profile`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...profile,
          defaultCurrency: normalizedCurrency,
          donationBands,
          expectedVersion: profile.id === '' ? null : profile.version,
        }),
      });
      const result = (await response.json()) as DamageProfileView & {
        message?: string;
      };
      if (!response.ok)
        throw new Error(
          response.status === 409
            ? 'Настройки изменились в другой вкладке. Обновите страницу и повторите.'
            : (result.message ?? 'Не удалось сохранить правила донатов.'),
        );
      setProfile(result);
      setCurrencyBands(toCurrencyBands(result));
      setMessage({
        kind: 'success',
        text: 'Правила сохранены. Новые донаты будут наносить урон по этой таблице.',
      });
    } catch (error) {
      setMessage({
        kind: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Не удалось сохранить правила донатов.',
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={dashboardStyles.shell}>
      <DashboardSidebar session={session} active="donations" />
      <section className={`${dashboardStyles.workspace} ${styles.workspace}`}>
        <header className={styles.header}>
          <div>
            <span>MONETIZATION / DAMAGE RULES</span>
            <h1>Донаты и урон</h1>
            <p>
              Задай диапазоны сумм. Когда платёж подтверждён, Boss Battle найдёт
              подходящий диапазон и снимет указанное количество HP.
            </p>
          </div>
          <button
            disabled={busy || validation !== null}
            onClick={() => void save()}
            type="button"
          >
            {busy ? 'СОХРАНЯЮ...' : 'СОХРАНИТЬ ПРАВИЛА'}
          </button>
        </header>
        {message === null ? null : (
          <p
            className={message.kind === 'error' ? styles.error : styles.success}
          >
            {message.text}
          </p>
        )}

        <div className={styles.layout}>
          <section className={styles.editorPanel}>
            <div className={styles.panelTitle}>
              <span>01</span>
              <div>
                <small>ДЕНЕЖНЫЕ СОБЫТИЯ</small>
                <h2>Сумма → урон</h2>
              </div>
              <i />
            </div>
            <div className={styles.currencyRow}>
              <label>
                <span>Таблица валюты</span>
                <select
                  aria-label="Валюта донатов"
                  onChange={(event) => {
                    setCurrency(event.target.value);
                    setTestMajor(
                      currencyBands[event.target.value]?.[0]?.minimumMajor ??
                        '',
                    );
                  }}
                  value={currency}
                >
                  {Object.keys(currencyBands).map((code) => (
                    <option key={code} value={code}>
                      {code}
                      {code === profile.defaultCurrency ? ' — основная' : ''}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <span>Минимальный донат</span>
                <b>
                  {bands[0] === undefined
                    ? '—'
                    : formatMajor(bands[0].minimumMajor, currency)}
                </b>
              </div>
              <div>
                <span>Количество диапазонов</span>
                <b>{bands.length}</b>
              </div>
            </div>
            <div className={styles.currencyActions}>
              <input
                aria-label="Новая валюта"
                maxLength={3}
                value={newCurrency}
                onChange={(event) =>
                  setNewCurrency(
                    event.target.value.toUpperCase().replace(/[^A-Z]/g, ''),
                  )
                }
              />
              <button
                type="button"
                disabled={
                  !/^[A-Z]{3}$/.test(newCurrency) ||
                  newCurrency in currencyBands ||
                  Object.keys(currencyBands).length >= 12
                }
                onClick={() => {
                  setCurrencyBands((current) => ({
                    ...current,
                    [newCurrency]: [
                      { minimumMajor: '', maximumMajor: '', damage: '' },
                    ],
                  }));
                  setCurrency(newCurrency);
                  setTestMajor('');
                }}
              >
                + ДОБАВИТЬ ВАЛЮТУ
              </button>
              <button
                type="button"
                disabled={currency === profile.defaultCurrency}
                onClick={() =>
                  setProfile((current) => ({
                    ...current,
                    defaultCurrency: currency,
                  }))
                }
              >
                СДЕЛАТЬ ОСНОВНОЙ
              </button>
              <button
                type="button"
                disabled={
                  currency === profile.defaultCurrency ||
                  Object.keys(currencyBands).length === 1
                }
                onClick={() => {
                  if (
                    !window.confirm(
                      `Удалить правила ${currency}? Остальные валюты сохранятся.`,
                    )
                  )
                    return;
                  setCurrencyBands((current) =>
                    Object.fromEntries(
                      Object.entries(current).filter(
                        ([code]) => code !== currency,
                      ),
                    ),
                  );
                  setCurrency(profile.defaultCurrency);
                }}
              >
                УДАЛИТЬ ВАЛЮТУ
              </button>
            </div>
            <p className={styles.validHint}>
              Каждая валюта имеет свои суммы и урон. Переключение не
              конвертирует и не переименовывает деньги. Сохраняются все таблицы.
            </p>

            <div className={styles.bandTable}>
              <div className={styles.bandHead}>
                <span>ОТ СУММЫ</span>
                <span>ДО, НЕ ВКЛЮЧАЯ</span>
                <span>УРОН БОССУ</span>
                <span />
              </div>
              {bands.map((band, index) => (
                <div className={styles.bandRow} key={index}>
                  <MoneyInput
                    ariaLabel={`Минимальная сумма ${index + 1}`}
                    currency={currency}
                    onChange={(value) =>
                      updateBand(index, 'minimumMajor', value)
                    }
                    value={band.minimumMajor}
                  />
                  <MoneyInput
                    ariaLabel={`Максимальная сумма ${index + 1}`}
                    currency={currency}
                    onChange={(value) =>
                      updateBand(index, 'maximumMajor', value)
                    }
                    placeholder="БЕЗ ЛИМИТА"
                    value={band.maximumMajor}
                  />
                  <label className={styles.damageInput}>
                    <input
                      aria-label={`Урон диапазона ${index + 1}`}
                      inputMode="numeric"
                      onChange={(event) =>
                        updateBand(
                          index,
                          'damage',
                          event.target.value.replace(/\D/g, ''),
                        )
                      }
                      value={band.damage}
                    />
                    <span>HP</span>
                  </label>
                  <button
                    aria-label={`Удалить диапазон ${index + 1}`}
                    disabled={bands.length === 1}
                    onClick={() =>
                      setBands((current) =>
                        current.filter((_, bandIndex) => bandIndex !== index),
                      )
                    }
                    type="button"
                  >
                    ×
                  </button>
                </div>
              ))}
              <button
                className={styles.addBand}
                disabled={bands.length >= 12}
                onClick={addBand}
                type="button"
              >
                + ДОБАВИТЬ ДИАПАЗОН
              </button>
            </div>
            {validation === null ? (
              <p className={styles.validHint}>
                <i /> Диапазоны готовы к сохранению
              </p>
            ) : (
              <p className={styles.validation}>
                <i /> {validation}
              </p>
            )}
            <aside className={styles.explanation}>
              <i className="hn hn-coins-solid" />
              <div>
                <b>Границы работают без пересечений</b>
                <p>
                  Например: первый диапазон от 100 до 500, второй — от 500 без
                  верхнего лимита. Донат ровно 500 попадёт во второй диапазон.
                </p>
              </div>
            </aside>
          </section>

          <aside className={styles.previewPanel}>
            <span>ПРОВЕРКА ПРАВИЛ</span>
            <h2>Тестовый донат</h2>
            <p>
              Введи сумму и сразу увидишь результат, который получит платёжный
              обработчик.
            </p>
            <label className={styles.testAmount}>
              <span>СУММА ДОНАТА</span>
              <div>
                <input
                  inputMode="decimal"
                  onChange={(event) =>
                    setTestMajor(numericInput(event.target.value))
                  }
                  value={testMajor}
                />
                <b>{currency}</b>
              </div>
            </label>
            <div
              className={styles.damageResult}
              data-matched={testResult !== null}
            >
              <small>
                {testResult === null
                  ? 'ДИАПАЗОН НЕ НАЙДЕН'
                  : 'БОСС ПОЛУЧИТ УРОН'}
              </small>
              <strong>
                {testResult === null
                  ? '0 HP'
                  : `−${formatInteger(testResult.damage)} HP`}
              </strong>
              <span>
                {testResult === null
                  ? 'Такой донат не ударит босса'
                  : `${formatMajor(testMajor, currency)} → диапазон ${testResult.index + 1}`}
              </span>
            </div>
            <div className={styles.flow}>
              <span>
                <i className="hn hn-coins-solid" /> ПЛАТЁЖ
              </span>
              <b>→</b>
              <span>
                <i className="hn hn-bolt-solid" /> УРОН
              </span>
              <b>→</b>
              <span>
                <i className="hn hn-crown-solid" /> БОСС
              </span>
            </div>
          </aside>
        </div>
      </section>
    </main>
  );
}

function MoneyInput({
  ariaLabel,
  currency,
  value,
  placeholder,
  onChange,
}: Readonly<{
  ariaLabel: string;
  currency: string;
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
}>) {
  return (
    <label className={styles.moneyInput}>
      <input
        aria-label={ariaLabel}
        inputMode="decimal"
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        value={value}
      />
      <span>{currency}</span>
    </label>
  );
}

function toEditableBands(
  profile: Pick<DamageProfileView, 'defaultCurrency' | 'donationBands'>,
  currency = profile.defaultCurrency,
): readonly EditableDonationBand[] {
  const normalizedCurrency = currency.toUpperCase();
  const bands = profile.donationBands
    .filter((band) => band.currency.toUpperCase() === normalizedCurrency)
    .map((band) => ({
      minimumMajor: minorToMajor(band.minimumAmountMinor, normalizedCurrency),
      maximumMajor:
        band.maximumAmountMinor === undefined
          ? ''
          : minorToMajor(band.maximumAmountMinor, normalizedCurrency),
      damage: band.damage,
    }));
  if (bands.length === 0 && profile.donationBands.length > 0) {
    return [{ minimumMajor: '', maximumMajor: '', damage: '' }];
  }
  return bands.length === 0
    ? [
        { minimumMajor: '100', maximumMajor: '500', damage: '500' },
        { minimumMajor: '500', maximumMajor: '', damage: '3000' },
      ]
    : bands;
}

export function toCurrencyBands(
  profile: Pick<DamageProfileView, 'defaultCurrency' | 'donationBands'>,
): Record<string, readonly EditableDonationBand[]> {
  const currencies = [
    ...new Set(
      [
        profile.defaultCurrency,
        ...profile.donationBands.map((band) => band.currency),
      ].map((code) => code.toUpperCase()),
    ),
  ];
  return Object.fromEntries(
    currencies.map((code) => [code, toEditableBands(profile, code)]),
  );
}

function emptyDamageProfile(): DamageProfileView {
  const tiers = { tier1: '0', tier2: '0', tier3: '0' } as const;
  return {
    id: '',
    name: 'Основной профиль урона',
    defaultCurrency: 'RUB',
    followDamage: '100',
    donationBands: [],
    channelPointTiers: [
      { managedTitle: 'Ударить босса', cost: '500', damage: '100' },
    ],
    subscriptionDamageByTier: tiers,
    resubscriptionDamageByTier: tiers,
    giftSubscriptionDamageByTier: tiers,
    version: '0',
  };
}
