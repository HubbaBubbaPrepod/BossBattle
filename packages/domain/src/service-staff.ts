export type ServiceStaffRole = 'owner' | 'support' | 'content' | 'analyst';
export type ServiceStaffPermission =
  | 'access:read'
  | 'users:read'
  | 'users:manage'
  | 'content:moderate'
  | 'reports:read'
  | 'support:manage'
  | 'delivery:read'
  | 'staff:manage';

const permissions: Readonly<
  Record<ServiceStaffRole, readonly ServiceStaffPermission[]>
> = {
  owner: [
    'access:read',
    'users:read',
    'users:manage',
    'content:moderate',
    'reports:read',
    'support:manage',
    'delivery:read',
    'staff:manage',
  ],
  support: ['access:read', 'users:read', 'support:manage', 'delivery:read'],
  content: ['access:read', 'content:moderate'],
  analyst: ['access:read', 'reports:read'],
};

export function isServiceStaffRole(value: unknown): value is ServiceStaffRole {
  return (
    value === 'owner' ||
    value === 'support' ||
    value === 'content' ||
    value === 'analyst'
  );
}

export function serviceStaffPermissions(
  role: ServiceStaffRole,
): readonly ServiceStaffPermission[] {
  return [...permissions[role]];
}

export function hasServiceStaffPermission(
  role: ServiceStaffRole,
  permission: ServiceStaffPermission,
): boolean {
  return permissions[role].includes(permission);
}
