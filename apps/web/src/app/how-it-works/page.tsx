import Link from 'next/link';
import styles from '../info-page.module.css';

const steps = [
  [
    '01 / СОБЕРИ АРЕНУ',
    'Создай библиотеку боссов',
    'Настрой внешний вид, HP, уровни, звуки и порядок появления. Один и тот же босс переиспользуется и становится сильнее по заданной формуле.',
  ],
  [
    '02 / ПОДКЛЮЧИ OBS',
    'Добавь постоянную ссылку',
    'Boss bar и топ дамагеров работают как отдельные Browser Source. Перед каждым стримом запускать бой на сайте не нужно.',
  ],
  [
    '03 / ПРИНИМАЙ УДАРЫ',
    'События превращаются в урон',
    'Фолловы, подписки, Channel Points и подтверждённые донаты попадают в единый журнал и уменьшают HP по правилам стримера.',
  ],
  [
    '04 / ПРОДОЛЖАЙ БИТВУ',
    'Состояние не пропадает',
    'После окончания стрима HP сохраняется. После смерти босса очередь автоматически показывает следующего противника.',
  ],
] as const;

export default function HowItWorksPage() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.back} href="/">
          ← НА АРЕНУ
        </Link>
        <span className={styles.kicker}>ПРОТОКОЛ БИТВЫ / BOSS BATTLE</span>
        <h1>КАК ЭТО РАБОТАЕТ</h1>
        <p>
          Один раз собираешь арену и вставляешь виджеты в OBS. Дальше бой живёт
          вместе с каналом и не требует ручного запуска.
        </p>
      </header>
      <section className={styles.grid}>
        {steps.map(([number, title, text]) => (
          <article className={styles.card} key={number}>
            <span>{number}</span>
            <h2>{title}</h2>
            <p>{text}</p>
          </article>
        ))}
      </section>
    </main>
  );
}
