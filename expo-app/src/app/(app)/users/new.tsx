import { router, useLocalSearchParams, type Href } from 'expo-router';

import { RoleGuard } from '@/components/RoleGuard';
import { UserForm } from '@/components/UserForm';
import { Card, Screen, Title } from '@/components/ui';
import type { Role } from '@/services/types';

export default function CreateUserScreen() {
  const { role } = useLocalSearchParams<{ role?: Role }>();
  return (
    <RoleGuard roles={['admin']}>
      <Screen>
        <Title subtitle="Create a Faculty, Staff, or Admin account">New Account</Title>
        <Card>
          <UserForm defaultRole={role} onSaved={(user) => router.replace(`/users/${user.id}` as Href)} onCancel={() => router.back()} />
        </Card>
      </Screen>
    </RoleGuard>
  );
}
