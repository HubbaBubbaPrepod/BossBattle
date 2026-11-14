'use client';
/* eslint-disable @next/next/no-img-element -- user-uploaded GIF and private API media must stay unoptimized */

import { useRef, useState } from 'react';
import Link from 'next/link';
import {
  DashboardSidebar,
  type DashboardSession,
} from '../dashboard-control-room';
import dashboardStyles from '../dashboard.module.css';
import type {
  StreamerPageDocument,
  StreamerPageRevision,
  StreamerPageSettings,
  StreamerPageTheme,
} from '../../streamer-page-types';
import styles from './streamer-page.module.css';

const themes: readonly {
  id: StreamerPageTheme;
  label: string;
  detail: string;
}[] = [
  { id: 'inferno', label: 'Инферно', detail: 'Жар / портал' },
  { id: 'void', label: 'Бездна', detail: 'Фиолетовый эфир' },
  { id: 'toxic', label: 'Токсик', detail: 'Кислотный рейд' },
];
type BrandingField = keyof StreamerPageDocument['branding'];
type SocialField = keyof StreamerPageDocument['socialLinks'];

export function StreamerPageEditor({
  apiOrigin,
  publicUrl,
  session,
  initialSettings,
}: Readonly<{
  apiOrigin: string;
  publicUrl: string;
  session: DashboardSession;
  initialSettings: StreamerPageSettings;
}>) {
  const [document, setDocument] = useState(initialSettings.draft.document);
  const [draftRevision, setDraftRevision] = useState(
    initialSettings.draftRevision,
  );
  const [publishedRevision, setPublishedRevision] = useState(
    initialSettings.publishedRevision,
  );
  const [busy, setBusy] = useState<'save' | 'publish' | 'upload' | null>(null);
  const [message, setMessage] = useState('');

  function updateBranding(field: BrandingField, value: string | boolean) {
    setDocument((current) => ({
      ...current,
      branding: { ...current.branding, [field]: value },
    }));
  }
  function removeBranding(
    field: 'avatarUrl' | 'backgroundImageUrl' | 'formImageUrl',
  ) {
    setDocument((current) => {
      const branding = { ...current.branding };
      delete branding[field];
      return { ...current, branding };
    });
  }
  function updateSocial(field: SocialField, value: string) {
    setDocument((current) => {
      const socialLinks = { ...current.socialLinks };
      if (value.trim() === '') delete socialLinks[field];
      else socialLinks[field] = value;
      return { ...current, socialLinks };
    });
  }
  function updateVisibility(
    field: keyof StreamerPageDocument['visibility'],
    value: boolean,
  ) {
    setDocument((current) => ({
      ...current,
      visibility: { ...current.visibility, [field]: value },
    }));
  }
  async function uploadAsset(
    file: File | undefined,
    field: 'avatarUrl' | 'backgroundImageUrl' | 'formImageUrl',
  ) {
    if (file === undefined) return;
    setBusy('upload');
    setMessage('');
    try {
      const body = new FormData();
      body.append('file', file);
      const response = await fetch(`${apiOrigin}/api/v1/streamer-page/media`, {
        method: 'POST',
        credentials: 'include',
        body,
      });
      const result = (await response.json()) as {
        url?: string;
        message?: string;
      };
      if (!response.ok || result.url === undefined)
        throw new Error(result.message ?? 'Не удалось загрузить изображение.');
      updateBranding(field, result.url);
      setMessage(
        'Изображение загружено. Опубликуйте страницу, чтобы зрители увидели изменение.',
      );
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Не удалось загрузить изображение.',
      );
    } finally {
      setBusy(null);
    }
  }
  async function saveDraft(mode: 'save' | 'publish'): Promise<boolean> {
    setBusy(mode);
    setMessage('');
    try {
      const response = await fetch(`${apiOrigin}/api/v1/streamer-page/draft`, {
        method: 'PUT',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ draftRevision, document }),
      });
      const result = (await response.json()) as StreamerPageRevision & {
        message?: string;
      };
      if (!response.ok)
        throw new Error(result.message ?? 'Не удалось сохранить черновик.');
      setDocument(result.document);
      setDraftRevision(result.revision);
      if (mode === 'save') setMessage(`Черновик #${result.revision} сохранён.`);
      return true;
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Не удалось сохранить страницу.',
      );
      setBusy(null);
      return false;
    }
  }
  async function publish() {
    if (!(await saveDraft('publish'))) return;
    try {
      const response = await fetch(
        `${apiOrigin}/api/v1/streamer-page/publish`,
        { method: 'POST', credentials: 'include' },
      );
      const result = (await response.json()) as StreamerPageRevision & {
        message?: string;
      };
      if (!response.ok)
        throw new Error(result.message ?? 'Не удалось опубликовать страницу.');
      setPublishedRevision(result.revision);
      setMessage(`Версия #${result.revision} опубликована.`);
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Не удалось опубликовать страницу.',
      );
    } finally {
      setBusy(null);
    }
  }

  return (
    <main className={dashboardStyles.shell}>
      <DashboardSidebar session={session} active="page" />
      <section className={`${dashboardStyles.workspace} ${styles.workspace}`}>
        <header className={styles.header}>
          <div>
            <span>PUBLIC ARENA / РЕДАКТОР</span>
            <h1>Моя страница</h1>
            <p>
              Оформи публичную арену, добавь ссылки и подготовь Twitch-баннер.
              Суммы донатов и урон настраиваются отдельно.
            </p>
          </div>
          <div className={styles.headerActions}>
            <span data-live={publishedRevision !== null}>
              {publishedRevision === null
                ? 'ЕЩЁ НЕ ОПУБЛИКОВАНО'
                : `LIVE #${publishedRevision}`}
            </span>
            <button
              disabled={busy !== null}
              onClick={() => void saveDraft('save')}
              type="button"
            >
              {busy === 'save' ? 'СОХРАНЯЮ...' : 'СОХРАНИТЬ'}
            </button>
            <button
              className={styles.publishButton}
              disabled={busy !== null}
              onClick={() => void publish()}
              type="button"
            >
              {busy === 'publish' ? 'ПУБЛИКУЮ...' : 'ОПУБЛИКОВАТЬ'}
            </button>
          </div>
        </header>
        <div className={styles.publicLink}>
          <span>ССЫЛКА НА ВАШУ СТРАНИЦУ</span>
          <input aria-label="Публичная ссылка" readOnly value={publicUrl} />
          <button
            onClick={() => {
              void navigator.clipboard.writeText(publicUrl);
              setMessage('Публичная ссылка скопирована.');
            }}
            type="button"
          >
            КОПИРОВАТЬ
          </button>
          <a href={publicUrl} rel="noreferrer" target="_blank">
            ОТКРЫТЬ ↗
          </a>
        </div>
        {message !== '' ? <p className={styles.message}>{message}</p> : null}
        <div className={styles.editorGrid}>
          <section className={styles.controls}>
            <EditorSection index="01" title="Оформление страницы">
              <label className={styles.field}>
                <span>Имя на странице</span>
                <input
                  maxLength={64}
                  onChange={(event) =>
                    updateBranding('pageName', event.target.value)
                  }
                  value={document.branding.pageName ?? session.displayName}
                />
              </label>
              <div className={styles.assetGrid}>
                <AssetPicker
                  apiOrigin={apiOrigin}
                  busy={busy !== null}
                  label="Аватар"
                  onClear={() => removeBranding('avatarUrl')}
                  onFile={(file) => void uploadAsset(file, 'avatarUrl')}
                  value={document.branding.avatarUrl}
                />
                <AssetPicker
                  apiOrigin={apiOrigin}
                  busy={busy !== null}
                  label="Фон страницы"
                  onClear={() => removeBranding('backgroundImageUrl')}
                  onFile={(file) =>
                    void uploadAsset(file, 'backgroundImageUrl')
                  }
                  value={document.branding.backgroundImageUrl}
                  wide
                />
              </div>
              <Toggle
                checked={document.branding.showAvatar !== false}
                label="Показывать аватар"
                onChange={(value) => updateBranding('showAvatar', value)}
              />
              <div className={styles.segmented}>
                <button
                  data-active={
                    (document.branding.backgroundMode ?? 'cover') === 'cover'
                  }
                  onClick={() => updateBranding('backgroundMode', 'cover')}
                  type="button"
                >
                  ЗАПОЛНИТЬ ФОН
                </button>
                <button
                  data-active={document.branding.backgroundMode === 'tile'}
                  onClick={() => updateBranding('backgroundMode', 'tile')}
                  type="button"
                >
                  ПОВТОРЯТЬ
                </button>
              </div>
              <label className={styles.field}>
                <span>Заголовок арены</span>
                <input
                  maxLength={100}
                  onChange={(event) =>
                    updateBranding('title', event.target.value)
                  }
                  value={document.branding.title}
                />
              </label>
              <label className={styles.field}>
                <span>Описание</span>
                <textarea
                  maxLength={500}
                  onChange={(event) =>
                    updateBranding('description', event.target.value)
                  }
                  value={document.branding.description}
                />
              </label>
              <div className={styles.themeGrid}>
                {themes.map((theme) => (
                  <button
                    data-active={document.branding.theme === theme.id}
                    key={theme.id}
                    onClick={() => updateBranding('theme', theme.id)}
                    type="button"
                  >
                    <i />
                    <b>{theme.label}</b>
                    <small>{theme.detail}</small>
                  </button>
                ))}
              </div>
            </EditorSection>
            <EditorSection index="02" title="Текст и форма">
              <div className={styles.richToolbar}>
                <b>B</b>
                <i>I</i>
                <u>U</u>
                <span>H1</span>
                <span>☷</span>
                <span>↗</span>
              </div>
              <label className={styles.field}>
                <span>Текст рядом с формой доната</span>
                <textarea
                  className={styles.richText}
                  maxLength={2000}
                  onChange={(event) =>
                    updateBranding('formText', event.target.value)
                  }
                  value={document.branding.formText ?? ''}
                />
              </label>
              <label className={styles.field}>
                <span>Текст кнопки</span>
                <input
                  maxLength={48}
                  onChange={(event) =>
                    updateBranding('buttonLabel', event.target.value)
                  }
                  placeholder="НАНЕСТИ УРОН"
                  value={document.branding.buttonLabel ?? ''}
                />
              </label>
              <AssetPicker
                apiOrigin={apiOrigin}
                busy={busy !== null}
                label="Изображение над формой"
                onClear={() => removeBranding('formImageUrl')}
                onFile={(file) => void uploadAsset(file, 'formImageUrl')}
                value={document.branding.formImageUrl}
                wide
              />
              <div className={styles.colorGrid}>
                <ColorField
                  label="Цвет фона"
                  onChange={(value) => updateBranding('backgroundColor', value)}
                  value={document.branding.backgroundColor ?? '#050607'}
                />
                <ColorField
                  label="Цвет кнопки"
                  onChange={(value) =>
                    updateBranding('buttonBackgroundColor', value)
                  }
                  value={document.branding.buttonBackgroundColor ?? '#ff4b32'}
                />
                <ColorField
                  label="Текст кнопки"
                  onChange={(value) => updateBranding('buttonTextColor', value)}
                  value={document.branding.buttonTextColor ?? '#ffffff'}
                />
              </div>
            </EditorSection>
            <EditorSection index="03" title="Каналы и социальные сети">
              <div className={styles.socialGrid}>
                <SocialField
                  label="Twitch"
                  placeholder="https://twitch.tv/..."
                  value={document.socialLinks.twitch ?? ''}
                  onChange={(value) => updateSocial('twitch', value)}
                />
                <SocialField
                  label="YouTube"
                  placeholder="https://youtube.com/@..."
                  value={document.socialLinks.youtube ?? ''}
                  onChange={(value) => updateSocial('youtube', value)}
                />
                <SocialField
                  label="VK Видео Live"
                  placeholder="https://live.vkvideo.ru/..."
                  value={document.socialLinks.vkVideo ?? ''}
                  onChange={(value) => updateSocial('vkVideo', value)}
                />
                <SocialField
                  label="VK"
                  placeholder="https://vk.com/..."
                  value={document.socialLinks.vk ?? ''}
                  onChange={(value) => updateSocial('vk', value)}
                />
                <SocialField
                  label="Telegram"
                  placeholder="https://t.me/..."
                  value={document.socialLinks.telegram ?? ''}
                  onChange={(value) => updateSocial('telegram', value)}
                />
                <SocialField
                  label="Discord"
                  placeholder="https://discord.gg/..."
                  value={document.socialLinks.discord ?? ''}
                  onChange={(value) => updateSocial('discord', value)}
                />
              </div>
            </EditorSection>
            <EditorSection index="04" title="Публичные блоки">
              <Toggle
                checked={document.visibility.public}
                label="Страница доступна по публичной ссылке"
                onChange={(value) => updateVisibility('public', value)}
              />
              <Toggle
                checked={document.visibility.showLeaderboard}
                label="Показывать топ дамагеров"
                onChange={(value) => updateVisibility('showLeaderboard', value)}
              />
              <Toggle
                checked={document.visibility.showRecentHits}
                label="Показывать последние удары"
                onChange={(value) => updateVisibility('showRecentHits', value)}
              />
              <Link
                className={styles.separateSettings}
                href="/dashboard/donations"
              >
                <b>ДОНАТЫ И УРОН НАСТРАИВАЮТСЯ ОТДЕЛЬНО</b>
                <span>Открыть суммы, валюту и урон за донат →</span>
              </Link>
            </EditorSection>
          </section>
          <aside className={styles.previewColumn}>
            <BannerCard
              name={document.branding.pageName ?? session.displayName}
            />
            <div className={styles.previewHead}>
              <span>ПРЕДПРОСМОТР СТРАНИЦЫ</span>
              <b>DRAFT #{draftRevision}</b>
            </div>
            <ArenaPreview
              apiOrigin={apiOrigin}
              document={document}
              streamer={document.branding.pageName ?? session.displayName}
            />
          </aside>
        </div>
      </section>
    </main>
  );
}

function EditorSection({
  index,
  title,
  children,
}: Readonly<{ index: string; title: string; children: React.ReactNode }>) {
  return (
    <section className={styles.editorSection}>
      <header>
        <span>{index}</span>
        <h2>{title}</h2>
        <i />
      </header>
      {children}
    </section>
  );
}
function Toggle({
  checked,
  label,
  onChange,
}: Readonly<{
  checked: boolean;
  label: string;
  onChange: (value: boolean) => void;
}>) {
  return (
    <label className={styles.toggle}>
      <input
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        type="checkbox"
      />
      <i />
      <span>{label}</span>
    </label>
  );
}
function SocialField({
  label,
  placeholder,
  value,
  onChange,
}: Readonly<{
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}>) {
  return (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        type="url"
        value={value}
      />
    </label>
  );
}
function ColorField({
  label,
  value,
  onChange,
}: Readonly<{
  label: string;
  value: string;
  onChange: (value: string) => void;
}>) {
  return (
    <label className={styles.colorField}>
      <span>{label}</span>
      <div>
        <input
          maxLength={7}
          onChange={(event) => onChange(event.target.value)}
          value={value}
        />
        <input
          aria-label={`${label}: выбрать цвет`}
          onChange={(event) => onChange(event.target.value)}
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : '#000000'}
        />
      </div>
    </label>
  );
}
function AssetPicker({
  apiOrigin,
  busy,
  label,
  value,
  wide = false,
  onFile,
  onClear,
}: Readonly<{
  apiOrigin: string;
  busy: boolean;
  label: string;
  value?: string;
  wide?: boolean;
  onFile: (file?: File) => void;
  onClear: () => void;
}>) {
  const input = useRef<HTMLInputElement>(null);
  const url =
    value === undefined || value === '' ? null : assetUrl(apiOrigin, value);
  return (
    <div className={styles.assetPicker} data-wide={wide}>
      <span>{label}</span>
      <div className={styles.assetPreview}>
        {url === null ? (
          <i className="hn hn-image-solid" />
        ) : (
          <img alt="" src={url} />
        )}
      </div>
      <div>
        <button
          disabled={busy}
          onClick={() => input.current?.click()}
          type="button"
        >
          {url === null ? 'ВЫБРАТЬ ФАЙЛ' : 'ЗАМЕНИТЬ'}
        </button>
        {url === null ? null : (
          <button disabled={busy} onClick={onClear} type="button">
            УДАЛИТЬ
          </button>
        )}
      </div>
      <input
        accept="image/png,image/jpeg,image/webp,image/gif"
        hidden
        onChange={(event) => onFile(event.target.files?.[0])}
        ref={input}
        type="file"
      />
    </div>
  );
}
function BannerCard({ name }: Readonly<{ name: string }>) {
  async function download() {
    const svgUrl = URL.createObjectURL(
      new Blob([buildTwitchPanelSvg(name)], { type: 'image/svg+xml' }),
    );
    try {
      const image = new Image();
      image.src = svgUrl;
      await image.decode();
      const canvas = window.document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 640;
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('Canvas is unavailable.');
      context.drawImage(image, 0, 0, 640, 640);
      const png = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (blob) =>
            blob === null
              ? reject(new Error('PNG export failed.'))
              : resolve(blob),
          'image/png',
        ),
      );
      const href = URL.createObjectURL(png);
      const link = window.document.createElement('a');
      link.href = href;
      link.download = 'boss-battle-twitch-panel-640x640.png';
      link.click();
      URL.revokeObjectURL(href);
    } finally {
      URL.revokeObjectURL(svgUrl);
    }
  }
  return (
    <section className={styles.bannerCard}>
      <div>
        <span>ИНФОРМАЦИОННАЯ ПАНЕЛЬ ДЛЯ TWITCH</span>
        <p>
          Файл 640 × 640 px. На странице канала отображается в размере 320 × 320
          px.
        </p>
      </div>
      <div className={styles.bannerArt}>
        <span className={styles.bannerSignal}>ДОНАТ = УДАР</span>
        <BrandSigil />
        <b>BOSS BATTLE</b>
        <strong>
          НАЖМИ И<br />
          <em>НАНЕСИ УРОН</em>
        </strong>
        <span className={styles.bannerAction}>БОСС ЖДЁТ ТВОЕГО УДАРА →</span>
        <small>{name}</small>
      </div>
      <button onClick={() => void download()} type="button">
        ↓ СКАЧАТЬ 640 × 640 PNG
      </button>
    </section>
  );
}

function BrandSigil() {
  return (
    <svg
      aria-hidden="true"
      className={styles.bannerSigil}
      shapeRendering="crispEdges"
      viewBox="0 0 42 52"
    >
      <g fill="#ff3b20">
        <path d="M19 0h4v8h3v4h-3v17h4v4h-4v13h-4V33h-4v-4h4V12h-3V8h3V0Z" />
        <path d="M8 10h4v5h3v5h-3v13h3v7h-4v-4H7v-4H4V20h3v-6h1v-4Zm26 0v4h1v6h3v12h-3v4h-4v4h-4v-7h3V20h-3v-5h3v-5h4Z" />
      </g>
      <g fill="#ff7654">
        <path d="M15 16h3v11h-3V16Zm9 0h3v11h-3V16ZM8 21h3v10H8V21Zm23 0h3v10h-3V21Z" />
        <path d="M17 37h8v4h-3v8h-2v-8h-3v-4Z" />
      </g>
    </svg>
  );
}

function buildTwitchPanelSvg(name: string): string {
  const safeName = escapeXml(name.toUpperCase().slice(0, 32));
  return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640" shape-rendering="crispEdges">
    <defs>
      <pattern id="grid" width="32" height="32" patternUnits="userSpaceOnUse"><path d="M32 0H0V32" fill="none" stroke="#1e2224" stroke-width="2"/></pattern>
      <radialGradient id="glow"><stop stop-color="#5a160e"/><stop offset="1" stop-color="#050607"/></radialGradient>
    </defs>
    <rect width="640" height="640" fill="#050607"/><rect width="640" height="640" fill="url(#glow)"/><rect width="640" height="640" fill="url(#grid)" opacity=".66"/>
    <path d="M18 82V18h64M558 18h64v64M18 558v64h64M558 622h64v-64" fill="none" stroke="#707577" stroke-width="6"/>
    <path d="M28 28h584v584H28z" fill="none" stroke="#292e30" stroke-width="2"/>
    <rect x="188" y="45" width="264" height="38" fill="#ff3b20"/><text x="320" y="72" fill="#050607" font-family="monospace" font-size="20" font-weight="700" text-anchor="middle">ДОНАТ = УДАР</text>
    <g transform="translate(236 105) scale(4)"><g fill="#ff3b20"><path d="M19 0h4v8h3v4h-3v17h4v4h-4v13h-4V33h-4v-4h4V12h-3V8h3V0Z"/><path d="M8 10h4v5h3v5h-3v13h3v7h-4v-4H7v-4H4V20h3v-6h1v-4Zm26 0v4h1v6h3v12h-3v4h-4v4h-4v-7h3V20h-3v-5h3v-5h4Z"/></g><g fill="#ff7654"><path d="M15 16h3v11h-3V16Zm9 0h3v11h-3V16ZM8 21h3v10H8V21Zm23 0h3v10h-3V21Z"/><path d="M17 37h8v4h-3v8h-2v-8h-3v-4Z"/></g></g>
    <text x="320" y="335" fill="#f2eee5" font-family="monospace" font-size="42" font-weight="700" letter-spacing="4" text-anchor="middle">BOSS BATTLE</text>
    <path d="M92 368h456" stroke="#4b5052" stroke-width="3"/><path d="M298 368l22-16 22 16-22 16z" fill="#ff3b20"/>
    <text x="320" y="438" fill="#f2eee5" font-family="monospace" font-size="48" font-weight="900" text-anchor="middle">НАЖМИ И</text>
    <text x="320" y="493" fill="#ff4b32" font-family="monospace" font-size="48" font-weight="900" text-anchor="middle">НАНЕСИ УРОН</text>
    <rect x="86" y="520" width="468" height="54" fill="#ff3b20"/><text x="320" y="555" fill="#050607" font-family="monospace" font-size="21" font-weight="700" text-anchor="middle">БОСС ЖДЁТ ТВОЕГО УДАРА →</text>
    <text x="320" y="600" fill="#858a8c" font-family="monospace" font-size="15" text-anchor="middle">АРЕНА ${safeName}</text>
  </svg>`;
}
function ArenaPreview({
  apiOrigin,
  document,
  streamer,
}: Readonly<{
  apiOrigin: string;
  document: StreamerPageDocument;
  streamer: string;
}>) {
  const avatar = document.branding.avatarUrl;
  const background = document.branding.backgroundImageUrl;
  const formImage = document.branding.formImageUrl;
  const style = {
    '--preview-bg': document.branding.backgroundColor ?? '#050607',
    '--preview-button': document.branding.buttonBackgroundColor ?? '#ff4b32',
    '--preview-button-text': document.branding.buttonTextColor ?? '#ffffff',
    ...(background === undefined || background === ''
      ? {}
      : {
          backgroundImage: `linear-gradient(rgba(5,6,7,.72),rgba(5,6,7,.9)), url("${assetUrl(apiOrigin, background)}")`,
          backgroundSize:
            document.branding.backgroundMode === 'tile'
              ? 'auto, 220px auto'
              : 'auto, cover',
          backgroundRepeat:
            document.branding.backgroundMode === 'tile'
              ? 'no-repeat, repeat'
              : 'no-repeat',
        }),
  } as React.CSSProperties;
  return (
    <div
      className={styles.arenaPreview}
      data-theme={document.branding.theme}
      style={style}
    >
      <header>
        {document.branding.showAvatar === false ? null : (
          <div className={styles.previewAvatar}>
            {avatar ? (
              <img alt="" src={assetUrl(apiOrigin, avatar)} />
            ) : (
              <i className="hn hn-twitch" />
            )}
          </div>
        )}
        <div>
          <small>АРЕНА СТРИМЕРА</small>
          <b>{streamer}</b>
        </div>
        <span>LIVE</span>
      </header>
      <section className={styles.previewHero}>
        <small>PUBLIC RAID / LVL 04</small>
        <h2>{document.branding.title}</h2>
        <p>{document.branding.description}</p>
        <div className={styles.previewDemon}>
          <i className="hn hn-crown-solid" />
        </div>
        <div className={styles.previewHpMeta}>
          <b>ПЕПЕЛЬНЫЙ ТИРАН</b>
          <span>18 420 / 25 000 HP</span>
        </div>
        <div className={styles.previewHp}>
          <i />
        </div>
      </section>
      <section className={styles.previewDonate}>
        {formImage ? (
          <img
            alt=""
            className={styles.previewFormImage}
            src={assetUrl(apiOrigin, formImage)}
          />
        ) : null}
        <small>ДОНАТ НАНОСИТ УРОН</small>
        <h3>{document.donations.headline}</h3>
        <p>{document.branding.formText ?? document.donations.description}</p>
        <button className={styles.previewCta} type="button">
          {document.branding.buttonLabel || 'НАНЕСТИ УРОН'}
        </button>
      </section>
    </div>
  );
}
function assetUrl(apiOrigin: string, value: string): string {
  return value.startsWith('/') ? `${apiOrigin}${value}` : value;
}
function escapeXml(value: string): string {
  return value.replace(
    /[<>&"']/g,
    (character) =>
      ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        '"': '&quot;',
        "'": '&apos;',
      })[character] ?? character,
  );
}
