import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  GitPullRequest,
  PlusSquare,
} from 'lucide-react';
import type { AgentLifecycleStatus } from '@swarmdev/contracts';
import { apiClient } from '@/lib/api-client';
import { formatDuration, formatTimestamp } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { StatusBadge } from '@/components/StatusBadge';
import { EmptyState } from '@/components/EmptyState';

const ALL_STATUSES: AgentLifecycleStatus[] = [
  'CREATED',
  'QUEUED',
  'PROVISIONING',
  'STARTING',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
];

export function ExecutionsPage() {
  const [status, setStatus] = useState<AgentLifecycleStatus | ''>('');
  const [repositoryId, setRepositoryId] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [page, setPage] = useState(1);

  const reposQuery = useQuery({
    queryKey: ['repositories'],
    queryFn: apiClient.listRepositories,
  });

  const agentsQuery = useQuery({
    queryKey: ['agents', status, repositoryId, fromDate, toDate, page],
    queryFn: () =>
      apiClient.listAgents({
        status,
        repositoryId: repositoryId || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        page,
        limit: 15,
      }),
    refetchInterval: 8000,
  });

  const repositories = reposQuery.data?.repositories ?? [];
  const agents = agentsQuery.data?.agents ?? [];
  const pagination = agentsQuery.data?.pagination;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Agent Executions</h1>
          <p className="text-xs text-zinc-400">
            Track running sandboxes, historical executions, durations, and pull requests.
          </p>
        </div>
        <Link to="/tasks/new">
          <Button size="sm">
            <PlusSquare className="h-4 w-4" />
            New Task
          </Button>
        </Link>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as AgentLifecycleStatus | '');
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            {ALL_STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>

          <Select
            aria-label="Filter by repository"
            value={repositoryId}
            onChange={(e) => {
              setRepositoryId(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Repositories</option>
            {repositories.map((repo) => (
              <option key={repo.id} value={repo.id}>
                {repo.fullName}
              </option>
            ))}
          </Select>

          <Input
            aria-label="From date"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setPage(1);
            }}
          />

          <Input
            aria-label="To date"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setPage(1);
            }}
          />
        </CardContent>
      </Card>

      {agentsQuery.isLoading ? (
        <div className="h-56 animate-pulse rounded-lg border border-zinc-800 bg-zinc-900/60" />
      ) : agentsQuery.isError ? (
        <Card className="border-rose-500/30 bg-rose-950/20">
          <CardContent className="flex items-center justify-between p-4 text-sm text-rose-300">
            <span className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4" />
              {agentsQuery.error instanceof Error
                ? agentsQuery.error.message
                : 'Failed to load executions'}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void agentsQuery.refetch()}>
              Retry
            </Button>
          </CardContent>
        </Card>
      ) : agents.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No agent executions found"
          description="Try clearing your filters or create a new coding task."
          action={
            <Link to="/tasks/new">
              <Button size="sm">Create New Task</Button>
            </Link>
          }
        />
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-800 bg-zinc-950/60 text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Task / Agent ID</th>
                  <th className="px-4 py-2.5 font-medium">Repository</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-4 py-2.5 font-medium">Created</th>
                  <th className="px-4 py-2.5 font-medium">Started</th>
                  <th className="px-4 py-2.5 font-medium">Duration</th>
                  <th className="px-4 py-2.5 font-medium">Pull Request</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/70">
                {agents.map((exec) => (
                  <tr key={exec.agentId} className="hover:bg-zinc-900/80">
                    <td className="px-4 py-3">
                      <Link
                        to={`/executions/${encodeURIComponent(exec.agentId)}`}
                        className="font-medium text-zinc-100 hover:text-sky-400"
                      >
                        {exec.taskTitle || exec.agentId}
                      </Link>
                      <div className="mt-0.5 font-mono text-[11px] text-zinc-500">
                        {exec.agentId}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-300">
                      {exec.repositoryFullName || exec.repositoryId || '—'}
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={exec.currentStatus} />
                    </td>
                    <td className="px-4 py-3 text-zinc-400">{formatTimestamp(exec.createdAt)}</td>
                    <td className="px-4 py-3 text-zinc-400">{formatTimestamp(exec.startedAt)}</td>
                    <td className="px-4 py-3 tabular-nums text-zinc-300">
                      {formatDuration(exec.durationMs)}
                    </td>
                    <td className="px-4 py-3">
                      {exec.pullRequestUrl ? (
                        <a
                          href={exec.pullRequestUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                        >
                          <GitPullRequest className="h-3.5 w-3.5" />
                          {exec.pullRequestNumber ? `#${exec.pullRequestNumber}` : 'View PR'}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      ) : (
                        <span className="text-zinc-500">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {pagination && (
            <div className="flex items-center justify-between border-t border-zinc-800 px-4 py-2.5 text-xs text-zinc-400">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} total)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
