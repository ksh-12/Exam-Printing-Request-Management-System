import type { ReactNode } from 'react';
import { Redirect } from 'expo-router';

import { useAuth } from '@/context/AuthContext';
import type { Role } from '@/services/types';

/**
 * Hides screens from roles that cannot use them. This is a UX guard only;
 * the Laravel policies and middleware remain the real access control.
 */
export function RoleGuard({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user || !roles.includes(user.role)) return <Redirect href="/" />;
  return <>{children}</>;
}
