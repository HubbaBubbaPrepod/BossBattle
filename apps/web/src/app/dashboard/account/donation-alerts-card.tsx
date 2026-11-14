'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  readDonationAlertsAuthorization,
  readDonationAlertsStatus,
  type DonationAlertsStatus,
} from './donation-alerts-status';
import styles from './account.module.css';

export function DonationAlertsCard({
  apiOrigin,
  initialStatus,
}: Readonly<{
  apiOrigin: string;
  initialStatus: DonationAlertsStatus | null;
}>) {
  const [status, setStatus] = useState(initialStatus);
  const [pending, setPending] = useState(false);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [message, setMessage] = useState('');
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      const controller = active.current;
      active.current = null;
      controller?.abort();
    },
    [],
  );
  async function action(kind: 'start' | 'disconnect' | 'refresh') {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setPending(true);
    setMessage('');
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/integrations/donation-alerts${kind === 'refresh' ? '' : `/${kind}`}`,
        {
          method: kind === 'refresh' ? 'GET' : 'POST',
          credentials: 'include',
          cache: 'no-store',
          signal: controller.signal,
        },
      );
      const body: unknown = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        setMessage(
          response.status === 401
            ? 'Сессия истекла. Войдите заново.'
            : response.status === 503
              ? 'Подключение пока не настроено администратором сервиса.'
              : 'Не удалось выполнить действие. Попробуйте ещё раз.',
        );
        return;
      }
      if (kind === 'start') {
        const url = readDonationAlertsAuthorization(body);
        if (!url) throw new Error('Invalid authorization response');
        window.location.assign(url);
      } else if (kind === 'disconnect') {
        // Clear only after a successful server response; do not claim a failed
        // disconnect stopped ingestion or discarded the provider credentials.
        setStatus((current) =>
          current
            ? {
                ...current,
                connected: false,
                accountId: null,
                displayName: null,
                accessTokenExpiresAt: null,
                receivingDonations: false,
              }
            : current,
        );
        setConfirmDisconnect(false);
        setMessage('DonationAlerts отключён от Boss Battle.');
      } else {
        const next = readDonationAlertsStatus(body);
        if (!next) throw new Error('Invalid status response');
        setStatus(next);
      }
    } catch {
      if (active.current === controller)
        setMessage(
          controller.signal.aborted
            ? 'Сервис не ответил вовремя. Повторите попытку.'
            : 'Не удалось связаться с сервисом.',
        );
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) {
        active.current = null;
        setPending(false);
      }
    }
  }
  return (
    <section
      className={styles.donationIntegration}
      aria-label="Интеграция DonationAlerts"
    >
      <div className={styles.integrationHeading}>
        <div>
          <span>ДОНАТЫ / ВНЕШНИЙ СЕРВИС</span>
          <h2>DONATIONALERTS</h2>
        </div>
        <strong>
          {status === null
            ? 'СТАТУС НЕДОСТУПЕН'
            : status.connected
              ? 'АККАУНТ ПОДКЛЮЧЁН'
              : 'НЕ ПОДКЛЮЧЕНО'}
        </strong>
      </div>
      <p>
        Донаты из DonationAlerts будут наносить урон по вашим правилам суммы и
        валюты. Это не способ входа в Boss Battle.
      </p>
      {status?.connected ? (
        <p>
          Аккаунт: <b>{status.displayName || `ID ${status.accountId}`}</b>.{' '}
          {status.receivingDonations
            ? 'Приём донатов работает.'
            : 'Аккаунт авторизован, но приём донатов ещё не запущен.'}
        </p>
      ) : status && !status.configured ? (
        <p>
          Администратор ещё не настроил OAuth-приложение DonationAlerts. Токен
          ссылки виджета сюда вводить не нужно.
        </p>
      ) : status === null ? (
        <p>Не удалось загрузить состояние подключения. Обновите статус.</p>
      ) : null}
      <p className={styles.integrationNote}>
        Деньги остаются в DonationAlerts: они не зачисляются на баланс Boss
        Battle и не облагаются нашей комиссией.
      </p>
      <div className={styles.integrationActions}>
        {status && !status.connected ? (
          <button
            disabled={pending || !status.configured}
            onClick={() => void action('start')}
          >
            ПОДКЛЮЧИТЬ DONATIONALERTS
          </button>
        ) : null}
        {status?.connected ? (
          confirmDisconnect ? (
            <>
              <p>
                Отключить DonationAlerts от Boss Battle? Платежи и аккаунт в
                DonationAlerts не удаляются.
              </p>
              <button
                disabled={pending}
                onClick={() => void action('disconnect')}
              >
                ПОДТВЕРДИТЬ ОТКЛЮЧЕНИЕ
              </button>
              <button
                disabled={pending}
                onClick={() => setConfirmDisconnect(false)}
              >
                ОТМЕНА
              </button>
            </>
          ) : (
            <button
              disabled={pending}
              onClick={() => setConfirmDisconnect(true)}
            >
              ОТКЛЮЧИТЬ
            </button>
          )
        ) : null}
        <button disabled={pending} onClick={() => void action('refresh')}>
          {pending ? 'ПОДОЖДИТЕ…' : 'ОБНОВИТЬ СТАТУС'}
        </button>
        <Link href="/dashboard/donations">НАСТРОИТЬ УРОН ЗА ДОНАТЫ</Link>
      </div>
      {message ? <p role="status">{message}</p> : null}
    </section>
  );
}
