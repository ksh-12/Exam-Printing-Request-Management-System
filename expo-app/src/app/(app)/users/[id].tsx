import { useState } from 'react';
import { router, useLocalSearchParams, type Href } from 'expo-router';

import { useDialog } from '@/components/Dialog';
import { RoleGuard } from '@/components/RoleGuard';
import { UserForm } from '@/components/UserForm';
import { Button, ButtonRow, Card, ErrorBanner, InfoRow, Loading, Screen, SectionTitle, StatusBadge, SuccessBanner, Title } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { useApiData } from '@/hooks/useApiData';
import { errorMessage } from '@/services/api';
import { userService } from '@/services/userService';
import { formatDateTime, humanize } from '@/utils/format';

export function UserDetails({ id }: { id: string }) {
  const { user: me } = useAuth();
  const { confirm } = useDialog();
  const { data: account, loading, error, reload } = useApiData(() => userService.show(id), [id], { key: `user:${id}` });
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const isSelf = String(me!.id) === id;
  const isActive = account?.isActive !== false;

  const toggleActive = async () => {
    if (!account) return;
    const next = !isActive;
    const ok = await confirm({
      title: next ? 'Activate account?' : 'Deactivate account?',
      message: next ? `${account.name} will be able to sign in again.` : `${account.name} will be signed out and blocked from signing in.`,
      confirmLabel: next ? 'Activate' : 'Deactivate',
      destructive: !next,
    });
    if (!ok) return;
    setBusy('active');
    setActionError(null);
    try {
      await userService.setActive(account.id, next);
      setSuccess(next ? 'Account activated.' : 'Account deactivated.');
      await reload();
    } catch (e) {
      setActionError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!account) return;
    const ok = await confirm({
      title: 'Delete account?',
      message: 'Accounts with printing or examination history cannot be deleted; deactivate them instead.',
      confirmLabel: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    setBusy('delete');
    setActionError(null);
    try {
      await userService.remove(account.id);
      router.replace('/users');
    } catch (e) {
      setActionError(errorMessage(e));
      setBusy(null);
    }
  };

  return (
    <Screen refreshing={loading} onRefresh={reload}>
      <ErrorBanner message={error ?? actionError} onRetry={error ? reload : undefined} />
      <SuccessBanner message={success} />
      {loading && !account ? (
        <Loading />
      ) : account ? (
        <>
          <Title subtitle={account.email} right={<StatusBadge status={isActive ? 'active' : 'inactive'} />} onBack={() => (router.canGoBack() ? router.back() : router.navigate('/users'))}>
            {account.name}
          </Title>
          <Card>
            {editing ? (
              <>
                <SectionTitle>Edit account</SectionTitle>
                <UserForm
                  existing={account}
                  onCancel={() => setEditing(false)}
                  onSaved={async () => {
                    setEditing(false);
                    setSuccess('Account updated.');
                    await reload();
                  }}
                />
              </>
            ) : (
              <>
                <SectionTitle>User account details</SectionTitle>
                <InfoRow label="Role" value={humanize(account.role)} />
                <InfoRow label="Email" value={account.email} />
                <InfoRow label="Employee ID" value={account.employeeId} />
                <InfoRow label="Department" value={account.department} />
                <InfoRow label="Phone" value={account.phone} />
                <InfoRow label="Last login" value={formatDateTime(account.lastLoginAt)} />
                <InfoRow label="Created" value={formatDateTime(account.createdAt)} />
                <InfoRow label="Updated" value={formatDateTime(account.updatedAt)} />
                <ButtonRow>
                  <Button label="Edit / assign role" onPress={() => setEditing(true)} />
                  {!isSelf && account.role !== 'admin' ? (
                    <Button label={isActive ? 'Deactivate' : 'Activate'} variant={isActive ? 'warning' : 'primary'} loading={busy === 'active'} onPress={toggleActive} />
                  ) : null}
                  {!isSelf ? <Button label="Delete" variant="danger" loading={busy === 'delete'} onPress={remove} /> : null}
                  <Button label="View audit trail" variant="ghost" onPress={() => router.navigate({ pathname: '/audit-logs', params: { search: account.email ?? account.name } } as Href)} />
                </ButtonRow>
              </>
            )}
          </Card>
        </>
      ) : null}
    </Screen>
  );
}


export default function UserAccountDetailsScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RoleGuard roles={['admin']}>
      <UserDetails id={id} />
    </RoleGuard>
  );
}
