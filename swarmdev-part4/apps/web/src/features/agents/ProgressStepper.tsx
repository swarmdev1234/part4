import { CheckCircle2, Circle, Loader2, XCircle } from 'lucide-react';
import type { AgentEventItem, AgentLifecycleStatus, AgentTimelineItem } from '@swarmdev/contracts';
import { cn } from '@/lib/utils';

interface StageDefinition {
  id: string;
  label: string;
  matchEventTypes: string[];
  matchStatuses?: AgentLifecycleStatus[];
}

const LIFECYCLE_STAGES: StageDefinition[] = [
  {
    id: 'created',
    label: 'Task Created',
    matchEventTypes: ['AGENT_CREATED'],
    matchStatuses: ['CREATED', 'QUEUED', 'PROVISIONING', 'STARTING', 'RUNNING', 'COMPLETED'],
  },
  {
    id: 'queued',
    label: 'Agent Queued',
    matchEventTypes: ['AGENT_QUEUED'],
  },
  {
    id: 'provisioning',
    label: 'Environment Provisioning',
    matchEventTypes: ['AGENT_PROVISIONING', 'AGENT_STARTING'],
    matchStatuses: ['PROVISIONING', 'STARTING'],
  },
  {
    id: 'started',
    label: 'Agent Started',
    matchEventTypes: ['AGENT_STARTED'],
    matchStatuses: ['RUNNING'],
  },
  {
    id: 'cloned',
    label: 'Repository Cloned',
    matchEventTypes: ['REPOSITORY_CLONED', 'BRANCH_CREATED'],
  },
  {
    id: 'changes',
    label: 'Code Changes & Tests',
    matchEventTypes: ['AGENT_PROGRESS', 'TESTS_COMPLETED', 'AGENT_LOG'],
  },
  {
    id: 'committed',
    label: 'Changes Committed',
    matchEventTypes: ['CODE_CHANGES_COMMITTED'],
  },
  {
    id: 'pr',
    label: 'Pull Request Created',
    matchEventTypes: ['PULL_REQUEST_CREATED', 'PULL_REQUEST_UPDATED'],
  },
  {
    id: 'terminal',
    label: 'Execution Finished',
    matchEventTypes: ['AGENT_COMPLETED', 'AGENT_FAILED', 'AGENT_CANCELLED', 'AGENT_TIMED_OUT'],
    matchStatuses: ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'],
  },
];

interface ProgressStepperProps {
  currentStatus: AgentLifecycleStatus;
  events: AgentEventItem[];
  timeline: AgentTimelineItem[];
}

export function ProgressStepper({ currentStatus, events, timeline }: ProgressStepperProps) {
  const seenEventTypes = new Set<string>([
    ...events.map((e) => e.eventType),
    ...timeline.map((t) => t.eventType),
  ]);

  const isFailed =
    currentStatus === 'FAILED' || currentStatus === 'TIMED_OUT' || currentStatus === 'CANCELLED';

  return (
    <div className="space-y-2.5" data-testid="progress-stepper">
      {LIFECYCLE_STAGES.map((stage) => {
        const matchedByEvent = stage.matchEventTypes.some((type) => seenEventTypes.has(type));
        const matchedByStatus = stage.matchStatuses?.includes(currentStatus) ?? false;

        let state: 'completed' | 'active' | 'failed' | 'pending' = 'pending';

        if (stage.id === 'terminal') {
          if (currentStatus === 'COMPLETED' && seenEventTypes.has('AGENT_COMPLETED')) {
            state = 'completed';
          } else if (isFailed) {
            state = 'failed';
          } else if (matchedByEvent) {
            state = 'completed';
          }
        } else if (matchedByEvent) {
          state = 'completed';
        } else if (matchedByStatus) {
          state = 'active';
        }

        const label =
          stage.id === 'terminal'
            ? currentStatus === 'COMPLETED'
              ? 'Execution Completed'
              : isFailed
                ? `Execution ${currentStatus.toLowerCase()}`
                : 'Execution Completed'
            : stage.label;

        return (
          <div key={stage.id} className="flex items-center gap-3 text-sm">
            {state === 'completed' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            ) : state === 'active' ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-amber-400" />
            ) : state === 'failed' ? (
              <XCircle className="h-4 w-4 shrink-0 text-red-400" />
            ) : (
              <Circle className="h-4 w-4 shrink-0 text-zinc-700" />
            )}
            <span
              className={cn(
                state === 'completed' && 'text-zinc-200',
                state === 'active' && 'font-medium text-amber-300',
                state === 'failed' && 'font-medium text-red-300',
                state === 'pending' && 'text-zinc-500'
              )}
            >
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
