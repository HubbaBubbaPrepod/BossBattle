import { notFound } from 'next/navigation';
import { AdminConsole } from '../../admin/admin-console';

export default function AdminFixturePage() {
  if (process.env.NODE_ENV !== 'development') notFound();
  return (
    <>
      <p
        style={{
          margin: 0,
          padding: 16,
          background: '#33140b',
          color: '#ffb15e',
          fontFamily: 'monospace',
        }}
      >
        DEMO — синтетические данные, без БД и реальных прав. UUID:
        10000000-0000-4000-8000-000000000001. Причины test-version-conflict /
        test-revoked имитируют ошибки. Поиск «Демо» показывает 27 аккаунтов.
        Изменения не сохраняются.
      </p>
      <AdminConsole
        apiOrigin="/dev/admin-fixture/mock"
        access={{
          role: 'owner',
          permissions: [
            'access:read',
            'staff:manage',
            'reports:read',
            'users:read',
            'users:manage',
          ],
        }}
      />
    </>
  );
}
