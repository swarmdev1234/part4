import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import { AgentLifecycleStatusSchema } from '@swarmdev/contracts';
import type { CoreAdapter, MonitoringAdapter } from '../../integrations/types.js';
import { requireSession } from '../../shared/auth/auth.middleware.js';
import { AuthorizationError, NotFoundError } from '../../shared/errors/app-error.js';

const listAgentsQuerySchema = z.object({
  status: AgentLifecycleStatusSchema.optional(),
  repositoryId: z.string().min(1).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const listDetailQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(200).default(100),
  severity: z.enum(['debug', 'info', 'warn', 'error']).optional(),
  stream: z.enum(['stdout', 'stderr']).optional(),
});

function writeSse(reply: FastifyReply, event: string, data: unknown, id?: string): void {
  if (reply.raw.destroyed || reply.raw.writableEnded) return;
  const idPart = id ? `id: ${id}\n` : '';
  reply.raw.write(`${idPart}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export function createAgentsRoutes(
  coreAdapter: CoreAdapter,
  monitoringAdapter: MonitoringAdapter
): FastifyPluginAsync {
  return async (fastify) => {
    fastify.addHook('preHandler', requireSession);

    const verifyAgentPermission = async (userId: string, agentId: string, correlationId?: string) => {
      // Check Core authorization first (if execution exists in Core)
      const coreAllowed = await coreAdapter
        .authorizeAgentAccess(userId, agentId, correlationId)
        .catch((err) => {
          if (err instanceof AuthorizationError) throw err;
          return true; // If Core is unreachable in degraded mode, fall back to Monitoring userId ownership
        });

      if (!coreAllowed) {
        // Check if Monitoring knows this agent for this user before returning 404
        await monitoringAdapter.getAgent(userId, agentId, correlationId);
      }
    };

    fastify.get(
      '/api/v1/agents',
      {
        schema: {
          description: 'List agent executions with status, repository, and date filters',
          tags: ['Agents'],
        },
      },
      async (req, reply) => {
        const userId = req.session!.user.id;
        const query = listAgentsQuerySchema.parse(req.query);

        const [monRes, tasks, repos] = await Promise.all([
          monitoringAdapter
            .listAgents(userId, query, req.id)
            .catch(() => ({
              agents: [],
              pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
            })),
          coreAdapter.listTasks(userId, req.id).catch(() => []),
          coreAdapter.listRepositories(userId, req.id).catch(() => []),
        ]);

        const taskByAgent = new Map(tasks.map((t) => [t.agentId, t]));
        const repoById = new Map(repos.map((r) => [r.id, r.fullName]));
        const monByAgent = new Map(monRes.agents.map((a) => [a.agentId, a]));

        const enriched = monRes.agents.map((agent) => {
          const task = taskByAgent.get(agent.agentId);
          return {
            ...agent,
            taskTitle: agent.taskTitle ?? task?.title,
            taskDescription: agent.taskDescription ?? task?.description,
            repositoryFullName:
              agent.repositoryFullName ??
              task?.repositoryFullName ??
              (agent.repositoryId ? repoById.get(agent.repositoryId) : undefined),
            branchName: agent.branchName ?? task?.branchName ?? task?.targetBranch,
            pullRequestUrl: agent.pullRequestUrl ?? task?.pullRequestUrl,
            pullRequestNumber: agent.pullRequestNumber ?? task?.pullRequestNumber,
          };
        });

        // Include newly created Core executions that have not yet emitted monitoring events
        if (query.page === 1) {
          for (const task of tasks) {
            if (monByAgent.has(task.agentId)) continue;
            if (query.status && task.status !== query.status) continue;
            if (query.repositoryId && task.repositoryId !== query.repositoryId) continue;
            if (query.from && new Date(task.createdAt) < new Date(query.from)) continue;
            if (query.to && new Date(task.createdAt) > new Date(query.to)) continue;
            enriched.push({
              agentId: task.agentId,
              executionId: task.executionId,
              projectId: task.projectId,
              repositoryId: task.repositoryId,
              repositoryFullName: task.repositoryFullName || repoById.get(task.repositoryId),
              taskTitle: task.title,
              taskDescription: task.description,
              branchName: task.branchName ?? task.targetBranch,
              currentStatus: task.status,
              progress: task.status === 'COMPLETED' ? 100 : null,
              latestMessage: task.failureReason ?? `Status: ${task.status}`,
              latestSeverity: task.status === 'FAILED' ? 'error' : 'info',
              pullRequestUrl: task.pullRequestUrl,
              pullRequestNumber: task.pullRequestNumber,
              commitSha: task.commitSha,
              failureSummary: task.failureReason,
              startedAt: task.startedAt,
              completedAt: task.completedAt,
              createdAt: task.createdAt,
              updatedAt: task.updatedAt,
              durationMs: null,
            });
          }
        }

        enriched.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

        return reply.code(200).send({
          agents: enriched,
          pagination: {
            ...monRes.pagination,
            total: Math.max(monRes.pagination.total, enriched.length),
          },
        });
      }
    );

    fastify.get<{ Params: { agentId: string } }>(
      '/api/v1/agents/:agentId',
      {
        schema: {
          description: 'Get execution summary enriched with Core task metadata',
          tags: ['Agents'],
        },
      },
      async (req, reply) => {
        const userId = req.session!.user.id;
        const { agentId } = req.params;
        await verifyAgentPermission(userId, agentId, req.id);

        const [agentResult, taskResult, repos] = await Promise.all([
          monitoringAdapter.getAgent(userId, agentId, req.id).catch(() => null),
          coreAdapter.getTask(userId, agentId, req.id).catch(() => null),
          coreAdapter.listRepositories(userId, req.id).catch(() => []),
        ]);

        if (!agentResult && !taskResult) {
          throw new NotFoundError(`Agent execution not found: ${agentId}`);
        }

        const repoMap = new Map(repos.map((r) => [r.id, r.fullName]));
        const agent = agentResult
          ? {
              ...agentResult,
              taskTitle: agentResult.taskTitle ?? taskResult?.title,
              taskDescription: agentResult.taskDescription ?? taskResult?.description,
              repositoryFullName:
                agentResult.repositoryFullName ??
                taskResult?.repositoryFullName ??
                (agentResult.repositoryId ? repoMap.get(agentResult.repositoryId) : undefined),
              branchName: agentResult.branchName ?? taskResult?.branchName ?? taskResult?.targetBranch,
              pullRequestUrl: agentResult.pullRequestUrl ?? taskResult?.pullRequestUrl,
              pullRequestNumber: agentResult.pullRequestNumber ?? taskResult?.pullRequestNumber,
            }
          : {
              agentId: taskResult!.agentId,
              executionId: taskResult!.executionId,
              projectId: taskResult!.projectId,
              repositoryId: taskResult!.repositoryId,
              repositoryFullName: taskResult!.repositoryFullName,
              taskTitle: taskResult!.title,
              taskDescription: taskResult!.description,
              branchName: taskResult!.targetBranch,
              currentStatus: taskResult!.status,
              progress: taskResult!.status === 'COMPLETED' ? 100 : null,
              latestMessage: taskResult!.failureReason ?? `Status: ${taskResult!.status}`,
              latestSeverity: (taskResult!.status === 'FAILED' ? 'error' : 'info') as
                | 'info'
                | 'error',
              pullRequestUrl: taskResult!.pullRequestUrl,
              pullRequestNumber: taskResult!.pullRequestNumber,
              commitSha: taskResult!.commitSha,
              failureSummary: taskResult!.failureReason,
              startedAt: taskResult!.startedAt,
              completedAt: taskResult!.completedAt,
              createdAt: taskResult!.createdAt,
              updatedAt: taskResult!.updatedAt,
              durationMs: null,
            };

        return reply.code(200).send({ agent });
      }
    );

    fastify.get<{ Params: { agentId: string } }>(
      '/api/v1/agents/:agentId/events',
      {
        schema: { description: 'Get chronological monitoring events', tags: ['Agents'] },
      },
      async (req, reply) => {
        const userId = req.session!.user.id;
        const { agentId } = req.params;
        await verifyAgentPermission(userId, agentId, req.id);
        const query = listDetailQuerySchema.parse(req.query);
        const result = await monitoringAdapter
          .getAgentEvents(userId, agentId, query, req.id)
          .catch((err) => {
            if (err && typeof err === 'object' && 'statusCode' in err && err.statusCode === 404) {
              return {
                agentId,
                events: [],
                pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
              };
            }
            throw err;
          });
        return reply.code(200).send(result);
      }
    );

    fastify.get<{ Params: { agentId: string } }>(
      '/api/v1/agents/:agentId/logs',
      {
        schema: { description: 'Get paginated execution logs', tags: ['Agents'] },
      },
      async (req, reply) => {
        const userId = req.session!.user.id;
        const { agentId } = req.params;
        await verifyAgentPermission(userId, agentId, req.id);
        const query = listDetailQuerySchema.parse(req.query);
        const result = await monitoringAdapter
          .getAgentLogs(userId, agentId, query, req.id)
          .catch((err) => {
            if (err && typeof err === 'object' && 'statusCode' in err && err.statusCode === 404) {
              return {
                agentId,
                logs: [],
                pagination: { page: query.page, limit: query.limit, total: 0, totalPages: 1 },
              };
            }
            throw err;
          });
        return reply.code(200).send(result);
      }
    );

    fastify.get<{ Params: { agentId: string } }>(
      '/api/v1/agents/:agentId/timeline',
      {
        schema: { description: 'Get structured execution timeline', tags: ['Agents'] },
      },
      async (req, reply) => {
        const userId = req.session!.user.id;
        const { agentId } = req.params;
        await verifyAgentPermission(userId, agentId, req.id);
        const result = await monitoringAdapter
          .getAgentTimeline(userId, agentId, req.id)
          .catch(async (err) => {
            if (err && typeof err === 'object' && 'statusCode' in err && err.statusCode === 404) {
              const task = await coreAdapter.getTask(userId, agentId, req.id).catch(() => null);
              return {
                agentId,
                currentStatus: task?.status ?? ('CREATED' as const),
                timeline: [],
              };
            }
            throw err;
          });
        return reply.code(200).send(result);
      }
    );

    fastify.get<{ Params: { agentId: string }; Querystring: { lastEventId?: string } }>(
      '/api/v1/agents/:agentId/stream',
      {
        schema: {
          description: 'Authenticated SSE stream proxying live monitoring events for an execution',
          tags: ['Agents'],
        },
      },
      async (req, reply) => {
        const userId = req.session!.user.id;
        const { agentId } = req.params;
        await verifyAgentPermission(userId, agentId, req.id);

        const upstreamAbort = new AbortController();
        const lastEventId =
          (typeof req.headers['last-event-id'] === 'string' && req.headers['last-event-id']) ||
          req.query.lastEventId;

        reply.hijack();
        reply.raw.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });

        writeSse(reply, 'connected', {
          agentId,
          timestamp: new Date().toISOString(),
        });

        const keepalive = setInterval(() => {
          if (!reply.raw.destroyed && !reply.raw.writableEnded) {
            reply.raw.write(': keepalive\n\n');
          }
        }, 15000);
        keepalive.unref();

        const cleanup = () => {
          clearInterval(keepalive);
          upstreamAbort.abort();
          if (!reply.raw.destroyed && !reply.raw.writableEnded) {
            reply.raw.end();
          }
        };

        req.raw.on('close', cleanup);
        req.raw.on('error', cleanup);

        void monitoringAdapter.subscribeAgentStream(userId, agentId, {
          lastEventId,
          signal: upstreamAbort.signal,
          onEvent: (ev) => {
            writeSse(reply, ev.event, ev.data, ev.id);
          },
          onError: (err) => {
            writeSse(reply, 'stream_error', { message: err.message });
          },
        });
      }
    );
  };
}
