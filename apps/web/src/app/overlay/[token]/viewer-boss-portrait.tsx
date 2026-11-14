'use client';
/* eslint-disable @next/next/no-img-element -- Twitch portraits render directly in OBS */
import { useState } from 'react';
import styles from './overlay.module.css';

export function readViewerAvatarUrl(
  value: string | undefined,
): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password)
      return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

export function ViewerBossPortrait({
  name,
  avatarUrl,
}: Readonly<{ name: string; avatarUrl?: string }>) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const url = readViewerAvatarUrl(avatarUrl);
  return (
    <div className={styles.viewerBossPortrait}>
      {url && failedUrl !== url ? (
        <img
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(url)}
        />
      ) : (
        <span aria-hidden="true">
          {Array.from(name.trim())[0]?.toUpperCase() ?? '?'}
        </span>
      )}
    </div>
  );
}
