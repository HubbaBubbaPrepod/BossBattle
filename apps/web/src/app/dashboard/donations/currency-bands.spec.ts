import { describe, expect, it } from 'vitest';
import { toCurrencyBands } from './donation-damage-editor';

describe('independent donation currencies', () => {
  it('does not invent amounts for a default currency without its own table', () => {
    expect(
      toCurrencyBands({
        defaultCurrency: 'USD',
        donationBands: [
          { currency: 'RUB', minimumAmountMinor: '10000', damage: '500' },
        ],
      }),
    ).toEqual({
      USD: [{ minimumMajor: '', maximumMajor: '', damage: '' }],
      RUB: [{ minimumMajor: '100', maximumMajor: '', damage: '500' }],
    });
  });
  it('loads all saved tables with their own amounts and precision', () => {
    const profile = {
      defaultCurrency: 'RUB',
      donationBands: [
        { currency: 'RUB', minimumAmountMinor: '10000', damage: '500' },
        { currency: 'USD', minimumAmountMinor: '200', damage: '600' },
        { currency: 'EUR', minimumAmountMinor: '150', damage: '450' },
        { currency: 'JPY', minimumAmountMinor: '300', damage: '700' },
      ],
    };
    expect(toCurrencyBands(profile)).toEqual({
      RUB: [{ minimumMajor: '100', maximumMajor: '', damage: '500' }],
      USD: [{ minimumMajor: '2', maximumMajor: '', damage: '600' }],
      EUR: [{ minimumMajor: '1.5', maximumMajor: '', damage: '450' }],
      JPY: [{ minimumMajor: '300', maximumMajor: '', damage: '700' }],
    });
  });
});
