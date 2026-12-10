import crypto from 'node:crypto';
import type {
  AgentEventItem,
  AgentExecutionSummary,
  AgentHealthSummary,
  AgentLifecycleStatus,
  AgentLogItem,
  AgentTimelineItem,
  AuthenticatedUser,
  CreateTaskRequest,
  InstallationStatusInfo,
  PaginationMeta,
  RepositoryItem,
  TaskSummary,
} from '@swarmdev/contracts';
import { AuthorizationError, NotFoundError } from '../../shared/errors/app-error.js';
import type {
  CoreAdapter,
  GitHubOAuthUserProfile,
  ListAgentsParams,
  MonitoringAdapter,
  SseForwardEvent,
} from '../types.js';

interface MockExecutionState {
  ownerUserId: string;
  task: TaskSummary;
  summary: AgentExecutionSummary;
  events: AgentEventItem[];
  logs: AgentLogItem[];
  timeline: AgentTimelineItem[];
}

export class MockPlatformAdapter implements CoreAdapter, MonitoringAdapter {
  private users = new Map<number, AuthenticatedUser>();
  private repositories: RepositoryItem[] = [
    {
      id: 'repo_mock_auth',
      githubRepositoryId: 700101,
      owner: 'mock-org',
      name: 'auth-gateway',
      fullName: 'mock-org/auth-gateway',
      defaultBranch: 'main',
      primaryLanguage: 'TypeScript',
      installationId: 88001,
      private: true,
      connected: true,
      projectId: 'proj_mock_1',
    },
    {
      id: 'repo_mock_web',
      githubRepositoryId: 700102,
      owner: 'mock-org',
      name: 'checkout-service',
      fullName: 'mock-org/checkout-service',
      defaultBranch: 'main',
      primaryLanguage: 'Go',
      installationId: 88001,
      private: false,
      connected: true,
      projectId: 'proj_mock_1',
    },
    {
      id: 'repo_mock_worker',
      githubRepositoryId: 700103,
      owner: 'mock-org',
      name: 'ml-pipeline',
      fullName: 'mock-org/ml-pipeline',
      defaultBranch: 'develop',
      primaryLanguage: 'Python',
      installationId: 88001,
      private: true,
      connected: true,
      projectId: 'proj_mock_2',
    },
  ];
  private executions = new Map<string, MockExecutionState>();
  private subscribers = new Map<string, Set<(ev: SseForwardEvent) => void>>();
  private idempotencyMap = new Map<string, TaskSummary>();
  private activeTimers: NodeJS.Timeout[] = [];
  private simulationStepDelayMs: number;

  constructor(simulationStepDelayMs = 250) {
    this.simulationStepDelayMs = simulationStepDelayMs;
    this.seedInitialExecutions('user_mock_octocat');
  }

  private seedInitialExecutions(ownerUserId: string): void {
    const now = Date.now();
    const iso = (offsetMs: number) => new Date(now + offsetMs).toISOString();

    const completedAgentId = 'agent_mock_completed_1';
    const completedTask: TaskSummary = {
      taskId: 'exec_mock_completed_1',
      agentId: completedAgentId,
      executionId: 'exec_mock_completed_1',
      projectId: 'proj_mock_1',
      repositoryId: 'repo_mock_auth',
      repositoryFullName: 'mock-org/auth-gateway',
      title: 'Fix JWT refresh race condition under concurrent requests',
      description:
        'Prevent concurrent refresh token rotation calls from invalidating active user sessions.',
      taskType: 'PROMPT',
      baseBranch: 'main',
      targetBranch: `swarmdev/${completedAgentId}`,
      status: 'COMPLETED',
      pullRequestUrl: 'https://github.com/mock-org/auth-gateway/pull/18',
      pullRequestNumber: 18,
      branchName: `swarmdev/${completedAgentId}`,
      commitSha: '4a7f91c2b8e0d123',
      createdAt: iso(-600_000),
      startedAt: iso(-580_000),
      completedAt: iso(-420_000),
      updatedAt: iso(-420_000),
    };
    const completedEvents: AgentEventItem[] = [
      this.makeEvent(completedAgentId, 'AGENT_CREATED', 'aol', 'info', 'Task created', iso(-600_000)),
      this.makeEvent(completedAgentId, 'AGENT_QUEUED', 'aol', 'info', 'Execution queued', iso(-595_000)),
      this.makeEvent(
        completedAgentId,
        'AGENT_PROVISIONING',
        'aol',
        'info',
        'Provisioning isolated Kubernetes sandbox',
        iso(-590_000)
      ),
      this.makeEvent(completedAgentId, 'AGENT_STARTED', 'aol', 'info', 'Agent container started', iso(-580_000)),
      this.makeEvent(
        completedAgentId,
        'REPOSITORY_CLONED',
        'agent-worker',
        'info',
        'Cloned mock-org/auth-gateway',
        iso(-560_000)
      ),
      this.makeEvent(
        completedAgentId,
        'AGENT_LOG',
        'agent-worker',
        'info',
        'Added single-flight mutex around refreshToken()',
        iso(-500_000),
        { stream: 'stdout' }
      ),
      this.makeEvent(
        completedAgentId,
        'TESTS_COMPLETED',
        'agent-worker',
        'info',
        'All 24 unit and concurrency tests passed',
        iso(-450_000)
      ),
      this.makeEvent(
        completedAgentId,
        'PULL_REQUEST_CREATED',
        'agent-worker',
        'info',
        'Opened Pull Request #18',
        iso(-430_000),
        {
          pullRequestUrl: 'https://github.com/mock-org/auth-gateway/pull/18',
          pullRequestNumber: 18,
        }
      ),
      this.makeEvent(
        completedAgentId,
        'AGENT_COMPLETED',
        'aol',
        'info',
        'Agent execution completed successfully',
        iso(-420_000)
      ),
    ];

    this.executions.set(completedAgentId, {
      ownerUserId,
      task: completedTask,
      summary: {
        agentId: completedAgentId,
        executionId: completedTask.executionId,
        projectId: completedTask.projectId,
        repositoryId: completedTask.repositoryId,
        repositoryFullName: completedTask.repositoryFullName,
        taskTitle: completedTask.title,
        taskDescription: completedTask.description,
        branchName: completedTask.targetBranch,
        currentStatus: 'COMPLETED',
        progress: 100,
        latestMessage: 'Agent execution completed successfully',
        latestSeverity: 'info',
        pullRequestUrl: completedTask.pullRequestUrl,
        pullRequestNumber: 18,
        commitSha: completedTask.commitSha,
        startedAt: completedTask.startedAt,
        completedAt: completedTask.completedAt,
        createdAt: completedTask.createdAt,
        updatedAt: completedTask.updatedAt,
        durationMs: 160_000,
      },
      events: completedEvents,
      logs: this.eventsToLogs(completedEvents),
      timeline: this.eventsToTimeline(completedEvents),
    });

    const failedAgentId = 'agent_mock_failed_2';
    const failedTask: TaskSummary = {
      taskId: 'exec_mock_failed_2',
      agentId: failedAgentId,
      executionId: 'exec_mock_failed_2',
      projectId: 'proj_mock_1',
      repositoryId: 'repo_mock_web',
      repositoryFullName: 'mock-org/checkout-service',
      title: 'Migrate Stripe webhook signature verification',
      description: 'Update webhook verifier to support rotated signing secrets.',
      taskType: 'GITHUB_ISSUE',
      issueNumber: 41,
      baseBranch: 'main',
      targetBranch: `swarmdev/${failedAgentId}`,
      status: 'FAILED',
      failureReason: 'Integration test TestWebhookRotation failed with exit code 1',
      createdAt: iso(-300_000),
      startedAt: iso(-290_000),
      completedAt: iso(-230_000),
      updatedAt: iso(-230_000),
    };
    const failedEvents: AgentEventItem[] = [
      this.makeEvent(failedAgentId, 'AGENT_CREATED', 'aol', 'info', 'Task created', iso(-300_000)),
      this.makeEvent(failedAgentId, 'AGENT_STARTED', 'aol', 'info', 'Agent started', iso(-290_000)),
      this.makeEvent(
        failedAgentId,
        'AGENT_LOG',
        'agent-worker',
        'error',
        'FAIL TestWebhookRotation: invalid signature header',
        iso(-240_000),
        { stream: 'stderr' }
      ),
      this.makeEvent(
        failedAgentId,
        'AGENT_FAILED',
        'aol',
        'error',
        'Integration test TestWebhookRotation failed with exit code 1',
        iso(-230_000),
        { error: 'Integration test TestWebhookRotation failed with exit code 1' }
      ),
    ];

    this.executions.set(failedAgentId, {
      ownerUserId,
      task: failedTask,
      summary: {
        agentId: failedAgentId,
        executionId: failedTask.executionId,
        projectId: failedTask.projectId,
        repositoryId: failedTask.repositoryId,
        repositoryFullName: failedTask.repositoryFullName,
        taskTitle: failedTask.title,
        taskDescription: failedTask.description,
        branchName: failedTask.targetBranch,
        currentStatus: 'FAILED',
        progress: null,
        latestMessage: failedTask.failureReason!,
        latestSeverity: 'error',
        failureSummary: failedTask.failureReason,
        startedAt: failedTask.startedAt,
        completedAt: failedTask.completedAt,
        createdAt: failedTask.createdAt,
        updatedAt: failedTask.updatedAt,
        durationMs: 60_000,
      },
      events: failedEvents,
      logs: this.eventsToLogs(failedEvents),
      timeline: this.eventsToTimeline(failedEvents),
    });
  }

  public async syncUser(profile: GitHubOAuthUserProfile): Promise<AuthenticatedUser> {
    const existing = this.users.get(profile.githubId);
    if (existing) return existing;

    const user: AuthenticatedUser = {
      id: profile.githubId === 900001 ? 'user_mock_octocat' : `user_${profile.githubId}`,
      githubId: profile.githubId,
      githubUsername: profile.githubUsername,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      email: profile.email,
    };
    this.users.set(profile.githubId, user);
    return user;
  }

  public async getInstallationStatus(): Promise<InstallationStatusInfo> {
    return {
      installed: true,
      appName: 'SwarmDev Mock GitHub App',
      appSlug: 'swarmdev-mock-app',
      installUrl: 'https://github.com/apps/swarmdev-app/installations/new',
      isMockMode: true,
    };
  }

  public async listRepositories(): Promise<RepositoryItem[]> {
    return [...this.repositories];
  }

  public async getRepository(_userId: string, repositoryId: string): Promise<RepositoryItem> {
    const repo = this.repositories.find((r) => r.id === repositoryId);
    if (!repo) {
      throw new NotFoundError(`Repository not found: ${repositoryId}`);
    }
    return repo;
  }

  public async createTask(
    userId: string,
    input: CreateTaskRequest,
    opts?: { idempotencyKey?: string }
  ): Promise<TaskSummary> {
    if (opts?.idempotencyKey) {
      const existing = this.idempotencyMap.get(`${userId}:${opts.idempotencyKey}`);
      if (existing) return existing;
    }

    const repo = await this.getRepository(userId, input.repositoryId);
    const suffix = crypto.randomBytes(4).toString('hex');
    const agentId = `agent_mock_${suffix}`;
    const executionId = `exec_mock_${suffix}`;
    const now = new Date().toISOString();
    const targetBranch = input.targetBranch || `swarmdev/${agentId}`;
    const baseBranch = input.baseBranch || repo.defaultBranch || 'main';

    const task: TaskSummary = {
      taskId: executionId,
      agentId,
      executionId,
      projectId: repo.projectId || 'proj_mock_1',
      repositoryId: repo.id,
      repositoryFullName: repo.fullName,
      title: input.title,
      description: input.description,
      taskType: input.taskType,
      issueNumber: input.issueNumber,
      baseBranch,
      targetBranch,
      status: 'QUEUED',
      branchName: targetBranch,
      createdAt: now,
      updatedAt: now,
    };

    const initialEvent = this.makeEvent(
      agentId,
      'AGENT_QUEUED',
      'aol',
      'info',
      `Task queued for ${repo.fullName}`,
      now
    );

    const state: MockExecutionState = {
      ownerUserId: userId,
      task,
      summary: {
        agentId,
        executionId,
        projectId: task.projectId,
        repositoryId: repo.id,
        repositoryFullName: repo.fullName,
        taskTitle: input.title,
        taskDescription: input.description,
        branchName: targetBranch,
        currentStatus: 'QUEUED',
        progress: null,
        latestMessage: initialEvent.message,
        latestSeverity: 'info',
        createdAt: now,
        updatedAt: now,
        durationMs: null,
      },
      events: [initialEvent],
      logs: this.eventsToLogs([initialEvent]),
      timeline: this.eventsToTimeline([initialEvent]),
    };

    this.executions.set(agentId, state);
    if (opts?.idempotencyKey) {
      this.idempotencyMap.set(`${userId}:${opts.idempotencyKey}`, task);
    }

    this.scheduleLifecycleSimulation(agentId, repo.fullName, targetBranch);
    return task;
  }

  private scheduleLifecycleSimulation(
    agentId: string,
    repoFullName: string,
    targetBranch: string
  ): void {
    const steps: Array<{
      delayMult: number;
      status?: AgentLifecycleStatus;
      eventType: string;
      source: 'aol' | 'agent-worker';
      severity: 'info' | 'debug';
      message: string;
      metadata?: Record<string, unknown>;
    }> = [
      {
        delayMult: 1,
        status: 'PROVISIONING',
        eventType: 'AGENT_PROVISIONING',
        source: 'aol',
        severity: 'info',
        message: 'Provisioning isolated Kubernetes sandbox',
      },
      {
        delayMult: 2,
        status: 'STARTING',
        eventType: 'AGENT_STARTING',
        source: 'aol',
        severity: 'info',
        message: 'Starting agent worker container',
      },
      {
        delayMult: 3,
        status: 'RUNNING',
        eventType: 'AGENT_STARTED',
        source: 'aol',
        severity: 'info',
        message: 'Coding agent container is active',
      },
      {
        delayMult: 4,
        eventType: 'REPOSITORY_CLONED',
        source: 'agent-worker',
        severity: 'info',
        message: `Cloned repository ${repoFullName}`,
      },
      {
        delayMult: 5,
        eventType: 'BRANCH_CREATED',
        source: 'agent-worker',
        severity: 'info',
        message: `Created branch ${targetBranch}`,
      },
      {
        delayMult: 6,
        eventType: 'AGENT_LOG',
        source: 'agent-worker',
        severity: 'info',
        message: 'Analyzed source files and implemented requested changes',
        metadata: { stream: 'stdout' },
      },
      {
        delayMult: 7,
        eventType: 'TESTS_COMPLETED',
        source: 'agent-worker',
        severity: 'info',
        message: 'Automated test suite passed',
      },
      {
        delayMult: 8,
        eventType: 'CODE_CHANGES_COMMITTED',
        source: 'agent-worker',
        severity: 'info',
        message: 'Committed changes to target branch',
        metadata: { commitSha: 'c0ffee9876543210' },
      },
      {
        delayMult: 9,
        eventType: 'PULL_REQUEST_CREATED',
        source: 'agent-worker',
        severity: 'info',
        message: `Opened Pull Request #92 on ${repoFullName}`,
        metadata: {
          pullRequestNumber: 92,
          pullRequestUrl: `https://github.com/${repoFullName}/pull/92`,
        },
      },
      {
        delayMult: 10,
        status: 'COMPLETED',
        eventType: 'AGENT_COMPLETED',
        source: 'aol',
        severity: 'info',
        message: 'Agent execution completed successfully',
        metadata: {
          pullRequestNumber: 92,
          pullRequestUrl: `https://github.com/${repoFullName}/pull/92`,
        },
      },
    ];

    for (const step of steps) {
      const timer = setTimeout(() => {
        const exec = this.executions.get(agentId);
        if (!exec) return;

        const now = new Date().toISOString();
        const ev = this.makeEvent(
          agentId,
          step.eventType,
          step.source,
          step.severity,
          step.message,
          now,
          step.metadata ?? {}
        );
        exec.events.push(ev);
        exec.logs = this.eventsToLogs(exec.events);
        exec.timeline = this.eventsToTimeline(exec.events);
        exec.summary.latestMessage = step.message;
        exec.summary.latestSeverity = step.severity;
        exec.summary.updatedAt = now;
        exec.task.updatedAt = now;

        if (step.status) {
          exec.summary.currentStatus = step.status;
          exec.task.status = step.status;
          if (step.status === 'RUNNING' && !exec.summary.startedAt) {
            exec.summary.startedAt = now;
            exec.task.startedAt = now;
          }
          if (step.status === 'COMPLETED') {
            exec.summary.completedAt = now;
            exec.task.completedAt = now;
            exec.summary.progress = 100;
            if (exec.summary.startedAt) {
              exec.summary.durationMs =
                new Date(now).getTime() - new Date(exec.summary.startedAt).getTime();
            }
          }
        }

        if (typeof step.metadata?.pullRequestUrl === 'string') {
          exec.summary.pullRequestUrl = step.metadata.pullRequestUrl;
          exec.task.pullRequestUrl = step.metadata.pullRequestUrl;
        }
        if (typeof step.metadata?.pullRequestNumber === 'number') {
          exec.summary.pullRequestNumber = step.metadata.pullRequestNumber;
          exec.task.pullRequestNumber = step.metadata.pullRequestNumber;
        }
        if (typeof step.metadata?.commitSha === 'string') {
          exec.summary.commitSha = step.metadata.commitSha;
          exec.task.commitSha = step.metadata.commitSha;
        }

        const subs = this.subscribers.get(agentId);
        if (subs) {
          for (const listener of subs) {
            listener({
              id: ev.eventId,
              event: ev.eventType,
              data: { event: ev, session: exec.summary },
            });
          }
        }
      }, step.delayMult * this.simulationStepDelayMs);
      timer.unref();
      this.activeTimers.push(timer);
    }
  }

  public async listTasks(userId: string): Promise<TaskSummary[]> {
    return Array.from(this.executions.values())
      .filter((e) => e.ownerUserId === userId || e.ownerUserId === 'user_mock_octocat')
      .map((e) => e.task)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public async getTask(userId: string, taskId: string): Promise<TaskSummary> {
    const exec = this.getOwnedExecution(userId, taskId);
    return exec.task;
  }

  public async authorizeAgentAccess(userId: string, agentId: string): Promise<boolean> {
    const exec = this.executions.get(agentId);
    if (!exec) return false;
    if (exec.ownerUserId !== userId && exec.ownerUserId !== 'user_mock_octocat') {
      throw new AuthorizationError('You are not authorized to access this agent execution');
    }
    return true;
  }

  public async listAgents(
    userId: string,
    params: ListAgentsParams
  ): Promise<{ agents: AgentExecutionSummary[]; pagination: PaginationMeta }> {
    let list = Array.from(this.executions.values())
      .filter((e) => e.ownerUserId === userId || e.ownerUserId === 'user_mock_octocat')
      .map((e) => e.summary);

    if (params.status) list = list.filter((a) => a.currentStatus === params.status);
    if (params.repositoryId) list = list.filter((a) => a.repositoryId === params.repositoryId);
    if (params.from) {
      const fromMs = new Date(params.from).getTime();
      list = list.filter((a) => new Date(a.createdAt).getTime() >= fromMs);
    }
    if (params.to) {
      const toMs = new Date(params.to).getTime();
      list = list.filter((a) => new Date(a.createdAt).getTime() <= toMs);
    }

    list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
    const page = params.page ?? 1;
    const limit = params.limit ?? 20;
    const start = (page - 1) * limit;
    return {
      agents: list.slice(start, start + limit),
      pagination: {
        page,
        limit,
        total: list.length,
        totalPages: Math.max(1, Math.ceil(list.length / limit)),
      },
    };
  }

  public async getAgent(userId: string, agentId: string): Promise<AgentExecutionSummary> {
    return this.getOwnedExecution(userId, agentId).summary;
  }

  public async getAgentEvents(
    userId: string,
    agentId: string,
    params: { page?: number; limit?: number }
  ): Promise<{ agentId: string; events: AgentEventItem[]; pagination: PaginationMeta }> {
    const exec = this.getOwnedExecution(userId, agentId);
    const page = params.page ?? 1;
    const limit = params.limit ?? 100;
    const start = (page - 1) * limit;
    return {
      agentId,
      events: exec.events.slice(start, start + limit),
      pagination: {
        page,
        limit,
        total: exec.events.length,
        totalPages: Math.max(1, Math.ceil(exec.events.length / limit)),
      },
    };
  }

  public async getAgentLogs(
    userId: string,
    agentId: string,
    params: { page?: number; limit?: number; severity?: string; stream?: string }
  ): Promise<{ agentId: string; logs: AgentLogItem[]; pagination: PaginationMeta }> {
    const exec = this.getOwnedExecution(userId, agentId);
    let logs = exec.logs;
    if (params.severity) logs = logs.filter((l) => l.severity === params.severity);
    if (params.stream) logs = logs.filter((l) => l.stream === params.stream);
    const page = params.page ?? 1;
    const limit = params.limit ?? 100;
    const start = (page - 1) * limit;
    return {
      agentId,
      logs: logs.slice(start, start + limit),
      pagination: {
        page,
        limit,
        total: logs.length,
        totalPages: Math.max(1, Math.ceil(logs.length / limit)),
      },
    };
  }

  public async getAgentTimeline(
    userId: string,
    agentId: string
  ): Promise<{ agentId: string; currentStatus: AgentLifecycleStatus; timeline: AgentTimelineItem[] }> {
    const exec = this.getOwnedExecution(userId, agentId);
    return {
      agentId,
      currentStatus: exec.summary.currentStatus,
      timeline: exec.timeline,
    };
  }

  public async getAgentHealth(userId: string, agentId: string): Promise<AgentHealthSummary> {
    const exec = this.getOwnedExecution(userId, agentId);
    const status = exec.summary.currentStatus;
    const terminal = ['COMPLETED', 'FAILED', 'CANCELLED', 'TIMED_OUT'].includes(status);
    return {
      agentId,
      currentStatus: status,
      isTerminal: terminal,
      isStale: false,
      healthState:
        status === 'COMPLETED' ? 'completed' : terminal ? 'failed' : 'healthy',
      lastHeartbeatAt: exec.summary.updatedAt,
      secondsSinceLastHeartbeat: 2,
      heartbeatTimeoutSeconds: 45,
      lastProgressAt: exec.summary.updatedAt,
      updatedAt: exec.summary.updatedAt,
    };
  }

  public async subscribeAgentStream(
    userId: string,
    agentId: string,
    opts: {
      lastEventId?: string;
      signal: AbortSignal;
      onEvent: (event: SseForwardEvent) => void;
    }
  ): Promise<void> {
    const exec = this.getOwnedExecution(userId, agentId);
    let set = this.subscribers.get(agentId);
    if (!set) {
      set = new Set();
      this.subscribers.set(agentId, set);
    }
    set.add(opts.onEvent);

    for (const ev of exec.events) {
      opts.onEvent({
        id: ev.eventId,
        event: ev.eventType,
        data: { event: ev, session: exec.summary },
      });
    }

    await new Promise<void>((resolve) => {
      opts.signal.addEventListener(
        'abort',
        () => {
          set?.delete(opts.onEvent);
          resolve();
        },
        { once: true }
      );
    });
  }

  public dispose(): void {
    for (const t of this.activeTimers) clearTimeout(t);
    this.activeTimers.length = 0;
  }

  private getOwnedExecution(userId: string, idOrAgentId: string): MockExecutionState {
    const byAgent = this.executions.get(idOrAgentId);
    const found =
      byAgent ??
      Array.from(this.executions.values()).find((e) => e.task.taskId === idOrAgentId);
    if (!found) {
      throw new NotFoundError(`Execution not found: ${idOrAgentId}`);
    }
    if (found.ownerUserId !== userId && found.ownerUserId !== 'user_mock_octocat') {
      throw new AuthorizationError('You do not have permission to view this execution');
    }
    return found;
  }

  private makeEvent(
    agentId: string,
    eventType: string,
    source: 'aol' | 'agent-worker',
    severity: 'debug' | 'info' | 'warn' | 'error',
    message: string,
    eventTimestamp: string,
    metadata: Record<string, unknown> = {}
  ): AgentEventItem {
    return {
      eventId: `evt_${crypto.randomBytes(6).toString('hex')}`,
      eventType,
      agentId,
      source,
      severity,
      message,
      eventTimestamp,
      metadata,
    };
  }

  private eventsToLogs(events: AgentEventItem[]): AgentLogItem[] {
    return events.map((e) => ({
      eventId: e.eventId,
      timestamp: e.eventTimestamp,
      severity: e.severity,
      source: e.source,
      eventType: e.eventType,
      stream:
        typeof e.metadata.stream === 'string'
          ? e.metadata.stream
          : e.severity === 'error'
            ? 'stderr'
            : 'stdout',
      message: e.message,
      metadata: e.metadata,
    }));
  }

  private eventsToTimeline(events: AgentEventItem[]): AgentTimelineItem[] {
    return events.map((e) => ({
      eventId: e.eventId,
      eventType: e.eventType,
      title: e.eventType
        .toLowerCase()
        .split('_')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' '),
      message: e.message,
      source: e.source,
      severity: e.severity,
      timestamp: e.eventTimestamp,
      metadata: e.metadata,
    }));
  }
}
