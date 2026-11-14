export type LeaderboardPeriod = 'current-boss' | '7-days' | 'all-time';

export type LeaderboardDisplay = Readonly<{
  mode: 'list' | 'slider' | 'ticker' | 'credits';
  durationSeconds: number;
}>;

export type LeaderboardWidgetStyle = Readonly<{
  showTitle?: boolean;
  textStrokeColor?: string;
  textStrokeWidth?: number;
  textShadowColor?: string;
  textShadowBlur?: number;
  backgroundColor: string;
  backgroundOpacity: number;
  backgroundImageUrl?: string;
  borderColor: string;
  titleColor: string;
  playerColor: string;
  damageColor: string;
  accentColor: string;
  font: 'vcr' | 'system';
  titleSize: number;
  rowSize: number;
  rowGap: number;
}>;

export type LeaderboardWidgetDefinition = Readonly<{
  display?: LeaderboardDisplay;
  id: string;
  name: string;
  period: LeaderboardPeriod;
  limit: number;
  style: LeaderboardWidgetStyle;
  layers?: readonly LeaderboardLayer[];
}>;

export type LeaderboardLayer = Readonly<{
  id: string;
  name: string;
  kind: 'image' | 'text';
  visible: boolean;
  placement: 'behind' | 'front';
  x: number;
  y: number;
  width: number;
  height: number;
  opacity: number;
  rotation: number;
  imageUrl?: string;
  objectFit?: 'contain' | 'cover';
  text?: string;
  color?: string;
  fontSize?: number;
  align?: 'left' | 'center' | 'right';
}>;

export type LeaderboardWidgetSettings = Readonly<{
  version: string;
  document: Readonly<{
    schemaVersion: 1;
    widgets: readonly LeaderboardWidgetDefinition[];
  }>;
}>;

export const defaultLeaderboardStyle: LeaderboardWidgetStyle = {
  backgroundColor: '#09090b',
  backgroundOpacity: 90,
  borderColor: '#fbbf24',
  titleColor: '#fbbf24',
  playerColor: '#f8fafc',
  damageColor: '#fca5a5',
  accentColor: '#fbbf24',
  font: 'vcr',
  titleSize: 30,
  rowSize: 26,
  rowGap: 4,
};
