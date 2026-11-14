import Link from 'next/link';
import styles from './faq.module.css';

const questions = [
  [
    'Нужно запускать бой перед каждым стримом?',
    'Нет. Вы один раз добавляете ссылку виджета в OBS. HP и текущий босс сохраняются между стримами, а после смерти очередь переключается автоматически.',
  ],
  [
    'Что наносит урон?',
    'Новый фоллов, подписка и Channel Points при подключённой интеграции. Правила донатного урона можно подготовить, но реальные платежи пока отключены.',
  ],
  [
    'Донаты и Channel Points связаны?',
    'Нет. Это независимые механики: Twitch-баллы не продаются и не обмениваются на деньги через Boss Battle.',
  ],
  [
    'Можно использовать собственных боссов?',
    'Да. Стример собирает переиспользуемую библиотеку, настраивает внешний вид, HP, уровни, звуки и порядок появления.',
  ],
  [
    'Где показываются виджеты?',
    'Boss bar, события и топ дамагеров добавляются отдельными Browser Source в OBS. Twitch Extension будет отдельным способом показа внутри страницы канала.',
  ],
] as const;

export default function FaqPage() {
  return (
    <main className={styles.page}>
      <header>
        <Link href="/">← НА АРЕНУ</Link>
        <span>СПРАВОЧНИК / BOSS BATTLE</span>
        <h1>FAQ</h1>
        <p>Коротко о том, как работает сервис и что увидят зрители.</p>
        <Link href="/faq/help">ЦЕНТР ПОМОЩИ И ИНСТРУКЦИИ →</Link>
        <Link href="/faq/legal">КОНФИДЕНЦИАЛЬНОСТЬ И ПРАВИЛА — ПРОЕКТЫ →</Link>
      </header>
      <section>
        {questions.map(([question, answer], index) => (
          <details key={question} open={index === 0}>
            <summary>
              <span>{String(index + 1).padStart(2, '0')}</span>
              {question}
            </summary>
            <p>{answer}</p>
          </details>
        ))}
      </section>
    </main>
  );
}
