import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
import Page from './page';
afterEach(() => vi.unstubAllEnvs());
describe('content review fixture isolation', () => {
  it('does not expose the synthetic staff console in production', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => Page()).toThrow('NOT_FOUND');
  });
  it('provides the isolated console only in development', () => {
    vi.stubEnv('NODE_ENV', 'development');
    expect(Page().type).toBeDefined();
  });
});
