import { describe, expect, it } from 'vitest';
import {
  ALERT_SOURCES,
  alertPreset,
  defaultAlertWidgetDocument,
  sourceIconClass,
} from './alert-widget-types';

describe('alert widget configuration', () => {
  it('keeps every supported source configurable', () => {
    const document = defaultAlertWidgetDocument();
    expect(Object.keys(document.variants)).toEqual(ALERT_SOURCES);
    expect(
      ALERT_SOURCES.every((source) => sourceIconClass(source) !== ''),
    ).toBe(true);
  });

  it('applies visual presets without dropping source variants', () => {
    const preset = alertPreset('void');
    expect(preset.message.color).toBe('#bd5cff');
    expect(Object.keys(preset.variants)).toEqual(ALERT_SOURCES);
  });
});
