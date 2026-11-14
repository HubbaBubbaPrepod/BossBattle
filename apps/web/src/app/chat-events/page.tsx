import Link from 'next/link';
import styles from '../info-page.module.css';

const events = [
  [
    'FOLLOW',
    'Фоллов',
    'Фиксированный урон за нового фолловера. Событие приходит от Twitch EventSub.',
  ],
  [
    'SUB',
    'Подписка',
    'Отдельный урон для новой подписки и её вариантов. Событие сохраняется в журнале.',
  ],
  [
    'POINTS',
    'Channel Points',
    'Зритель использует специальную награду канала. Таблица порогов определяет итоговый урон.',
  ],
  [
    'DONATE',
    'Донат',
    'Зритель выбирает сумму на странице стримера. После подтверждения платежа донат наносит урон и попадает в сообщения.',
  ],
] as const;

export default function ChatEventsPage() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.back} href="/">
          ← НА АРЕНУ
        </Link>
        <span className={styles.kicker}>СИГНАЛЫ ЧАТА / LIVE DAMAGE</span>
        <h1>СОБЫТИЯ НАНОСЯТ УРОН</h1>
        <p>
          Каждое подтверждённое действие превращается в удар, обновляет
          OBS-оверлей и появляется в истории стримера.
        </p>
      </header>
      <section className={styles.grid}>
        {events.map(([code, title, text]) => (
          <article className={styles.card} key={code}>
            <span>{code}</span>
            <h2>{title}</h2>
            <p>{text}</p>
            <strong>СОБЫТИЕ → УРОН → ОБНОВЛЕНИЕ OBS</strong>
          </article>
        ))}
      </section>
    </main>
  );
}
