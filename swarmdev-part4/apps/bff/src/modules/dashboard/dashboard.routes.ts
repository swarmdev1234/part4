import type { FastifyPluginAsync } from 'fastify';
import {
  TERMINAL_STATUSES,
  type AgentExecutionSummary,
  type DashboardSummary,
} from '@swarmdev/contracts';
import type { CoreAdapter, MonitoringAdapter } from '../../integrations/types.js';
import { requireSession } from '../../shared/auth/auth.middleware.js';

export function createDashboardRoutes(
  coreAdapter: CoreAdapter,
  monitoringAdapter: MonitoringAdapter
): FastifyPluginAsync {
  return async (fastify) => {
    fastify.addHook('preHandler', requireSession);

    fastify.get(
      '/api/v1/dashboard',
      {
        schema: {
          description: 'Get aggregated dashboard stats, recent executions, repositories, and PRs',
          tags: ['Dashboard'],
        },
      },
      async (req, reply) => {
        const userId = req.session!.user.id;
        const [repositories, tasks, installationStatus, monResult] = await Promise.all([
          coreAdapter.listRepositories(userId, req.id).catch(() => []),
          coreAdapter.listTasks(userId, req.id).catch(() => []),
          coreAdapter.getInstallationStatus(userId, req.id),
          monitoringAdapter
            .listAgents(userId, { page: 1, limit: 25 }, req.id)
            .catch(() => ({ agents: [] as AgentExecutionSummary[] })),
        ]);

        const monMap = new Map(monResult.agents.map((a) => [a.agentId, a]));
        const repoMap = new Map(repositories.map((r) => [r.id, r.fullName]));

        // Merge Core tasks with live Monitoring summaries without fabricating missing stats
        const mergedMap = new Map<string, AgentExecutionSummary>();
        for (const t of tasks) {
          const mon = monMap.get(t.agentId);
          const startMs = (mon?.startedAt ?? t.startedAt)
            ? new Date((mon?.startedAt ?? t.startedAt)!).getTime()
            : null;
          const endMs = (mon?.completedAt ?? t.completedAt)
            ? new Date((mon?.completedAt ?? t.completedAt)!).getTime()
            : null;
          mergedMap.set(t.agentId, {
            agentId: t.agentId,
            executionId: t.executionId,
            projectId: t.projectId,
            repositoryId: t.repositoryId,
            repositoryFullName: t.repositoryFullName || repoMap.get(t.repositoryId),
            taskTitle: t.title,
            taskDescription: t.description,
            branchName: mon?.branchName ?? t.branchName ?? t.targetBranch,
            currentStatus: mon?.currentStatus ?? t.status,
            progress: mon?.progress ?? (t.status === 'COMPLETED' ? 100 : null),
            latestMessage: mon?.latestMessage ?? t.failureReason ?? `Status: ${t.status}`,
            latestSeverity: mon?.latestSeverity ?? (t.status === 'FAILED' ? 'error' : 'info'),
            pullRequestUrl: mon?.pullRequestUrl ?? t.pullRequestUrl,
            pullRequestNumber: mon?.pullRequestNumber ?? t.pullRequestNumber,
            commitSha: mon?.commitSha ?? t.commitSha,
            failureSummary: mon?.failureSummary ?? t.failureReason,
            startedAt: mon?.startedAt ?? t.startedAt,
            completedAt: mon?.completedAt ?? t.completedAt,
            createdAt: t.createdAt,
            updatedAt: mon?.updatedAt ?? t.updatedAt,
            durationMs: startMs && endMs && endMs >= startMs ? endMs - startMs : null,
            health: mon?.health,
          });
        }

        for (const mon of monResult.agents) {
          if (!mergedMap.has(mon.agentId)) {
            mergedMap.set(mon.agentId, {
              ...mon,
              repositoryFullName:
                mon.repositoryFullName ?? (mon.repositoryId ? repoMap.get(mon.repositoryId) : undefined),
            });
          }
        }

        const allExecutions = Array.from(mergedMap.values()).sort(
          (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );

        const activeExecutions = allExecutions.filter(
          (e) => !TERMINAL_STATUSES.has(e.currentStatus)
        ).length;
        const completedTasks = allExecutions.filter((e) => e.currentStatus === 'COMPLETED').length;
        const failedTasks = allExecutions.filter((e) =>
          ['FAILED', 'TIMED_OUT'].includes(e.currentStatus)
        ).length;
        const finishedCount = completedTasks + failedTasks;
        const successRatePercent =
          finishedCount > 0 ? Math.round((completedTasks / finishedCount) * 100) : null;

        const recentPullRequests = allExecutions
          .filter((e) => Boolean(e.pullRequestUrl))
          .slice(0, 5)
          .map((e) => ({
            agentId: e.agentId,
            taskTitle: e.taskTitle || e.agentId,
            repositoryFullName: e.repositoryFullName || e.repositoryId || 'repository',
            pullRequestUrl: e.pullRequestUrl!,
            pullRequestNumber: e.pullRequestNumber,
            status: e.currentStatus,
            updatedAt: e.updatedAt,
          }));

        const recentActivity = allExecutions.slice(0, 8).map((e) => ({
          id: `${e.agentId}_${e.updatedAt}`,
          agentId: e.agentId,
          title: e.taskTitle || e.agentId,
          status: e.currentStatus,
          timestamp: e.updatedAt,
          message: e.latestMessage || e.currentStatus,
        }));

        const payload: DashboardSummary = {
          stats: {
            totalTasks: allExecutions.length,
            activeExecutions,
            completedTasks,
            failedTasks,
            successRatePercent,
          },
          recentExecutions: allExecutions.slice(0, 6),
          repositories,
          recentPullRequests,
          recentActivity,
          installationStatus,
        };

        return reply.code(200).send(payload);
      }
    );
  };
}
