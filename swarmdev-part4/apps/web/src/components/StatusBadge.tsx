import type { AgentLifecycleStatus } from '@swarmdev/contracts';
import { Badge, type BadgeProps } from './ui/badge';

const STATUS_STYLE: Record<AgentLifecycleStatus, BadgeProps['variant']> = {
  CREATED: 'muted',
  QUEUED: 'muted',
  PROVISIONING: 'info',
  STARTING: 'info',
  RUNNING: 'info',
  COMPLETED: 'success',
  FAILED: 'danger',
  CANCELLED: 'warning',
  TIMED_OUT: 'danger',
};

export function StatusBadge({ status }: { status: AgentLifecycleStatus }) {
  const isActive = status === 'RUNNING' || status === 'PROVISIONING' || status === 'STARTING';
  return (
    <Badge variant={STATUS_STYLE[status] ?? 'default'}>
      {isActive && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {status}
    </Badge>
  );
}
