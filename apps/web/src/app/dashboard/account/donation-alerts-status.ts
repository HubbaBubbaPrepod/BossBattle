export type DonationAlertsStatus = Readonly<{
  configured: boolean;
  connected: boolean;
  accountId: string | null;
  displayName: string | null;
  accessTokenExpiresAt: string | null;
  receivingDonations: boolean;
}>;

export function readDonationAlertsStatus(
  value: unknown,
): DonationAlertsStatus | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const data = value as Record<string, unknown>;
  if (
    typeof data.configured !== 'boolean' ||
    typeof data.connected !== 'boolean' ||
    typeof data.receivingDonations !== 'boolean' ||
    ![data.accountId, data.displayName, data.accessTokenExpiresAt].every(
      (item) => item === null || typeof item === 'string',
    )
  )
    return null;
  if (
    data.connected &&
    (typeof data.accountId !== 'string' || !/^[1-9]\d*$/.test(data.accountId))
  )
    return null;
  return {
    configured: data.configured,
    connected: data.connected,
    receivingDonations: data.receivingDonations,
    accountId: data.accountId as string | null,
    displayName: data.displayName as string | null,
    accessTokenExpiresAt: data.accessTokenExpiresAt as string | null,
  };
}

export function readDonationAlertsAuthorization(value: unknown): string | null {
  if (
    !value ||
    typeof value !== 'object' ||
    !('authorizationUrl' in value) ||
    typeof value.authorizationUrl !== 'string'
  )
    return null;
  try {
    const url = new URL(value.authorizationUrl);
    return url.origin === 'https://www.donationalerts.com' &&
      url.pathname === '/oauth/authorize' &&
      !url.username &&
      !url.password &&
      !url.hash &&
      url.searchParams.get('response_type') === 'code'
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
