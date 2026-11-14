import { describe, expect, it } from 'vitest';
import {
  calculateDonationPreview,
  type EditableDonationBand,
  majorToMinor,
  validateDonationBands,
} from './donation-rules';

const bands: readonly EditableDonationBand[] = [
  { minimumMajor: '100', maximumMajor: '500', damage: '500' },
  { minimumMajor: '500', maximumMajor: '', damage: '3000' },
];

describe('donation damage rules', () => {
  it('treats lower bounds as inclusive and upper bounds as exclusive', () => {
    expect(calculateDonationPreview(bands, '100', 'RUB')).toEqual({
      index: 0,
      damage: '500',
    });
    expect(calculateDonationPreview(bands, '499.99', 'RUB')).toEqual({
      index: 0,
      damage: '500',
    });
    expect(calculateDonationPreview(bands, '500', 'RUB')).toEqual({
      index: 1,
      damage: '3000',
    });
    expect(calculateDonationPreview(bands, '99.99', 'RUB')).toBeNull();
  });

  it('converts decimal amounts into integer minor units', () => {
    expect(majorToMinor('499,99', 'RUB')).toBe('49999');
    expect(majorToMinor('1.001', 'RUB')).toBeNull();
  });

  it('rejects overlapping bands and an unlimited non-final band', () => {
    expect(
      validateDonationBands(
        [
          { minimumMajor: '100', maximumMajor: '500', damage: '100' },
          { minimumMajor: '450', maximumMajor: '', damage: '200' },
        ],
        'RUB',
      ),
    ).toContain('пересекаются');

    expect(
      validateDonationBands(
        [
          { minimumMajor: '100', maximumMajor: '', damage: '100' },
          { minimumMajor: '500', maximumMajor: '', damage: '200' },
        ],
        'RUB',
      ),
    ).toContain('последний диапазон');
  });

  it('rejects zero minimums and invalid currencies', () => {
    expect(
      validateDonationBands(
        [{ minimumMajor: '0', maximumMajor: '', damage: '100' }],
        'RUB',
      ),
    ).toContain('больше нуля');
    expect(validateDonationBands(bands, 'RU')).toContain('тремя');
  });
});
