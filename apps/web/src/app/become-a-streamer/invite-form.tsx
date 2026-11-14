'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import styles from '../member.module.css';

export function InviteForm({ apiOrigin }: Readonly<{ apiOrigin: string }>) {
  const router = useRouter();
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setMessage('');
    const response = await fetch(`${apiOrigin}/api/v1/account/access/redeem`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    if (response.ok) {
      router.push('/dashboard');
      router.refresh();
      return;
    }
    const error = (await response.json().catch(() => null)) as {
      message?: string;
    } | null;
    setMessage(error?.message ?? 'Не удалось проверить инвайт.');
    setPending(false);
  }
  return (
    <form className={styles.inviteForm} onSubmit={submit}>
      <label htmlFor="invite-code">КОД ДОСТУПА</label>
      <div>
        <input
          id="invite-code"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          minLength={8}
          maxLength={128}
          autoComplete="off"
          placeholder="BB-XXXX-XXXX"
        />
        <button disabled={pending || code.trim().length < 8}>
          {pending ? 'ПРОВЕРКА...' : 'АКТИВИРОВАТЬ'}
        </button>
      </div>
      {message ? <p role="alert">{message}</p> : null}
    </form>
  );
}
