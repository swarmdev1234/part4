import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitPullRequest,
  PlusSquare,
  XCircle,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { formatDuration, formatTimestamp } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { StatusBadge } from '@/components/StatusBadge';
import { EmptyState } from '@/components/EmptyState';

export function DashboardPage() {
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['dashboard'],
    queryFn: apiClient.getDashboard,
    refetchInterval: 10000,
  });

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-48 animate-pulse rounded bg-zinc-800" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-24 animate-pulse rounded-lg border border-zinc-800 bg-zinc-900/60" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-rose-500/30 bg-rose-950/20">
        <CardContent className="flex items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-2 text-sm text-rose-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error instanceof Error ? error.message : 'Failed to load dashboard'}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { stats, recentExecutions, repositories, recentPullRequests, recentActivity, installationStatus } =
    data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-100">Dashboard</h1>
          <p className="text-xs text-zinc-400">
            Autonomous task dispatch, live sandbox execution, and pull request status.
          </p>
        </div>
        <Link to="/tasks/new">
          <Button>
            <PlusSquare className="h-4 w-4" />
            Create New Task
          </Button>
        </Link>
      </div>

      {!installationStatus.installed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <span>
            No repositories connected via the SwarmDev GitHub App yet. Install the GitHub App to authorize repository access.
          </span>
          <a
            href={installationStatus.installUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-amber-100 underline"
          >
            Install GitHub App <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {/* Stats Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Total Tasks</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tabular-nums">{stats.totalTasks}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Active Executions</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <div className="text-2xl font-semibold tabular-nums text-sky-400">
              {stats.activeExecutions}
            </div>
            <Activity className="h-4 w-4 text-sky-400" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Completed Tasks</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <div className="text-2xl font-semibold tabular-nums text-emerald-400">
              {stats.completedTasks}
            </div>
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Failed Tasks</CardDescription>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <div className="text-2xl font-semibold tabular-nums text-rose-400">
              {stats.failedTasks}
            </div>
            <XCircle className="h-4 w-4 text-rose-400" />
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-1">
            <CardDescription>Success Rate</CardDescription>
          </CardHeader>
          <CardContent>
            {stats.successRatePercent !== null ? (
              <div className="text-2xl font-semibold tabular-nums">
                {stats.successRatePercent}%
              </div>
            ) : (
              <div className="text-xs text-zinc-500">Insufficient data</div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent Executions */}
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Executions</CardTitle>
              <CardDescription>Latest autonomous agent runs across your repositories</CardDescription>
            </div>
            <Link to="/executions" className="text-xs text-sky-400 hover:underline">
              View all
            </Link>
          </CardHeader>
          <CardContent>
            {recentExecutions.length === 0 ? (
              <EmptyState
                icon={Activity}
                title="No agent executions yet"
                description="Create a coding task to dispatch an isolated agent execution."
                action={
                  <Link to="/tasks/new">
                    <Button size="sm">Create New Task</Button>
                  </Link>
                }
              />
            ) : (
              <div className="divide-y divide-zinc-800/80">
                {recentExecutions.map((exec) => (
                  <div
                    key={exec.agentId}
                    className="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/executions/${exec.agentId}`}
                        className="block truncate font-medium text-zinc-100 hover:text-sky-400"
                      >
                        {exec.taskTitle || exec.agentId}
                      </Link>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                        <span>{exec.repositoryFullName || exec.repositoryId || '—'}</span>
                        <span>•</span>
                        <span className="font-mono text-[11px] text-zinc-500">{exec.agentId}</span>
                        <span>•</span>
                        <span>{formatDuration(exec.durationMs)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {exec.pullRequestUrl && (
                        <a
                          href={exec.pullRequestUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded border border-zinc-700 px-2 py-0.5 text-xs text-zinc-300 hover:border-sky-500/50 hover:text-sky-300"
                        >
                          <GitPullRequest className="h-3 w-3" />
                          PR
                        </a>
                      )}
                      <StatusBadge status={exec.currentStatus} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Recent Activity & Pull Requests */}
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Recent Pull Requests</CardTitle>
              <CardDescription>PRs opened by autonomous agents</CardDescription>
            </CardHeader>
            <CardContent>
              {recentPullRequests.length === 0 ? (
                <p className="text-xs text-zinc-500">No pull requests created yet.</p>
              ) : (
                <ul className="space-y-2.5">
                  {recentPullRequests.map((pr) => (
                    <li
                      key={pr.agentId}
                      className="flex items-start justify-between gap-2 rounded-md border border-zinc-800/80 bg-zinc-950/60 p-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <Link
                          to={`/executions/${pr.agentId}`}
                          className="block truncate font-medium text-zinc-200 hover:text-sky-400"
                        >
                          {pr.taskTitle}
                        </Link>
                        <div className="mt-0.5 text-zinc-500">{pr.repositoryFullName}</div>
                      </div>
                      <a
                        href={pr.pullRequestUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 text-sky-400 hover:underline"
                      >
                        {pr.pullRequestNumber ? `#${pr.pullRequestNumber}` : 'Open'}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Connected Repositories</CardTitle>
                <CardDescription>{repositories.length} available</CardDescription>
              </div>
              <Link to="/repositories" className="text-xs text-sky-400 hover:underline">
                Manage
              </Link>
            </CardHeader>
            <CardContent>
              {repositories.length === 0 ? (
                <p className="text-xs text-zinc-500">No connected repositories.</p>
              ) : (
                <ul className="space-y-2">
                  {repositories.slice(0, 5).map((repo) => (
                    <li
                      key={repo.id}
                      className="flex items-center justify-between gap-2 text-xs text-zinc-300"
                    >
                      <span className="flex items-center gap-1.5 truncate">
                        <FolderGit2 className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                        <span className="truncate">{repo.fullName}</span>
                      </span>
                      <Badge variant="muted">{repo.defaultBranch}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent Activity</CardTitle>
            </CardHeader>
            <CardContent>
              {recentActivity.length === 0 ? (
                <p className="text-xs text-zinc-500">No recent activity.</p>
              ) : (
                <ul className="space-y-2 text-xs">
                  {recentActivity.slice(0, 5).map((act) => (
                    <li key={act.id} className="border-l-2 border-zinc-800 pl-2.5">
                      <Link
                        to={`/executions/${act.agentId}`}
                        className="font-medium text-zinc-200 hover:text-sky-400"
                      >
                        {act.title}
                      </Link>
                      <div className="truncate text-zinc-400">{act.message}</div>
                      <div className="text-[11px] text-zinc-500">{formatTimestamp(act.timestamp)}</div>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
