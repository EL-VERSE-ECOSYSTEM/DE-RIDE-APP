import { RoleConsole } from '@/components/role-console';

/** Admin overview backed by live operational queues; details live under /admin/*. */
export default function AdminOverview() {
  return <RoleConsole requiredRole="ADMIN" variant="admin" />;
}
