import type {
  AuthenticatedUser,
  CreateTaskRequest,
  InstallationStatusInfo,
  RepositoryItem,
  TaskSummary,
  AgentLifecycleStatus,
} from '@swarmdev/contracts';
import { env } from '../../config/env.js';
import { AuthorizationError, NotFoundError } from '../../shared/errors/app-error.js';
import { httpJsonRequest } from '../../shared/http/http-client.js';
import type { CoreAdapter, GitHubOAuthUserProfile } from '../types.js';

interface CoreUserDoc {
  _id: string;
  githubId: number;
  githubUsername: string;
  displayName: string;
  avatarUrl: string;
  email: string | null;
}

interface CoreRepositoryDoc {
  _id: string;
  githubRepositoryId: number;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  installationId: number;
  private: boolean;
}

interface CoreProjectDoc {
  _id: string;
  name: string;
  description: string;
  ownerUserId: string;
}

interface CoreExecutionDoc {
  _id: string;
  agentId: string;
  executionId: string;
  projectId: string;
  repositoryId: string;
  task: {
    type: 'GITHUB_ISSUE' | 'PROMPT' | 'CUSTOM' | 'CUSTOM_TASK' | 'PULL_REQUEST_REVIEW';
    issueNumber?: number;
    title?: string;
    description: string;
  };
  git: {
    baseBranch: string;
    targetBranch: string;
  };
  status: AgentLifecycleStatus;
  pullRequestUrl?: string;
  pullRequestNumber?: number;
  branchName?: string;
  commitSha?: string;
  failureReason?: string;
  createdAt: string;
  startedAt?: string;
  completedAt?: string;
  updatedAt: string;
}

export class HttpCoreAdapter implements CoreAdapter {
  private baseUrl: string;
  private serviceToken: string;
  private idempotencyCache = new Map<string, { task: TaskSummary; expiresAtMs: number }>();

  constructor(
    baseUrl: string = env.CORE_SERVICE_URL,
    serviceToken: string = env.CORE_SERVICE_TOKEN
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.serviceToken = serviceToken;
  }

  private userHeaders(userId: string): Record<string, string> {
    return {
      'X-Service-Token': this.serviceToken,
      'X-User-Id': userId,
    };
  }

  public async syncUser(
    profile: GitHubOAuthUserProfile,
    correlationId?: string
  ): Promise<AuthenticatedUser> {
    const res = await httpJsonRequest<{ user: CoreUserDoc }>(
      `${this.baseUrl}/internal/v1/users/sync`,
      {
        method: 'POST',
        headers: { 'X-Service-Token': this.serviceToken },
        body: profile,
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }
    );

    return {
      id: res.user._id,
      githubId: res.user.githubId,
      githubUsername: res.user.githubUsername,
      displayName: res.user.displayName || res.user.githubUsername,
      avatarUrl: res.user.avatarUrl || '',
      email: res.user.email ?? null,
    };
  }

  public async getInstallationStatus(
    userId: string,
    correlationId?: string
  ): Promise<InstallationStatusInfo> {
      const [statusRes, reposRes] = await Promise.all([
      httpJsonRequest<{
        installed?: boolean;
        appName: string;
        appSlug: string;
        installUrl: string;
        isMockMode: boolean;
      }>(`${this.baseUrl}/api/v1/github/installation-status`, {
        method: 'GET',
        headers: this.userHeaders(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }),
      httpJsonRequest<{ repositories: CoreRepositoryDoc[] }>(
        `${this.baseUrl}/api/v1/github/repositories`,
        {
          method: 'GET',
          headers: this.userHeaders(userId),
          timeoutMs: env.REQUEST_TIMEOUT_MS,
          correlationId,
        }
      ).catch(() => ({ repositories: [] })),
    ]);

    return {
      installed: statusRes.installed ?? reposRes.repositories.length > 0,
      appName: statusRes.appName,
      appSlug: statusRes.appSlug,
      installUrl: statusRes.installUrl || env.GITHUB_APP_INSTALL_URL,
      isMockMode: Boolean(statusRes.isMockMode),
    };
  }

  public async listRepositories(
    userId: string,
    correlationId?: string
  ): Promise<RepositoryItem[]> {
    const [reposRes, projectsRes] = await Promise.all([
      httpJsonRequest<{ repositories: CoreRepositoryDoc[] }>(
        `${this.baseUrl}/api/v1/github/repositories`,
        {
          method: 'GET',
          headers: this.userHeaders(userId),
          timeoutMs: env.REQUEST_TIMEOUT_MS,
          correlationId,
        }
      ),
      httpJsonRequest<{ projects: CoreProjectDoc[] }>(`${this.baseUrl}/api/v1/projects`, {
        method: 'GET',
        headers: this.userHeaders(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }),
    ]);

    const repoToProject = new Map<string, string>();
    await Promise.all(
      projectsRes.projects.map(async (project) => {
        const projRepos = await httpJsonRequest<{ repositories: CoreRepositoryDoc[] }>(
          `${this.baseUrl}/api/v1/projects/${encodeURIComponent(project._id)}/repositories`,
          {
            method: 'GET',
            headers: this.userHeaders(userId),
            timeoutMs: env.REQUEST_TIMEOUT_MS,
            correlationId,
          }
        ).catch(() => ({ repositories: [] }));
        for (const r of projRepos.repositories) {
          if (!repoToProject.has(r._id)) {
            repoToProject.set(r._id, project._id);
          }
        }
      })
    );

    return reposRes.repositories.map((repo) => ({
      id: repo._id,
      githubRepositoryId: repo.githubRepositoryId,
      owner: repo.owner,
      name: repo.name,
      fullName: repo.fullName,
      defaultBranch: repo.defaultBranch || 'main',
      primaryLanguage: null,
      installationId: repo.installationId,
      private: repo.private,
      connected: true,
      projectId: repoToProject.get(repo._id) ?? null,
    }));
  }

  public async getRepository(
    userId: string,
    repositoryId: string,
    correlationId?: string
  ): Promise<RepositoryItem> {
    const repos = await this.listRepositories(userId, correlationId);
    const found = repos.find(
      (r) => r.id === repositoryId || String(r.githubRepositoryId) === repositoryId
    );
    if (!found) {
      throw new NotFoundError(`Repository not found or not accessible: ${repositoryId}`);
    }
    return found;
  }

  public async createTask(
    userId: string,
    input: CreateTaskRequest,
    opts?: { idempotencyKey?: string; correlationId?: string }
  ): Promise<TaskSummary> {
    if (opts?.idempotencyKey) {
      const cacheKey = `${userId}:${opts.idempotencyKey}`;
      const cached = this.idempotencyCache.get(cacheKey);
      if (cached && cached.expiresAtMs > Date.now()) {
        return cached.task;
      }
    }

    const repo = await this.getRepository(userId, input.repositoryId, opts?.correlationId);
    let projectId = repo.projectId;

    if (!projectId) {
      const projectsRes = await httpJsonRequest<{ projects: CoreProjectDoc[] }>(
        `${this.baseUrl}/api/v1/projects`,
        {
          method: 'GET',
          headers: this.userHeaders(userId),
          timeoutMs: env.REQUEST_TIMEOUT_MS,
          correlationId: opts?.correlationId,
        }
      );

      let project = projectsRes.projects.find((p) => p.name === repo.fullName);
      if (!project) {
        const createdProj = await httpJsonRequest<{ project: CoreProjectDoc }>(
          `${this.baseUrl}/api/v1/projects`,
          {
            method: 'POST',
            headers: this.userHeaders(userId),
            body: {
              name: repo.fullName,
              description: `Workspace for ${repo.fullName}`,
            },
            timeoutMs: env.REQUEST_TIMEOUT_MS,
            correlationId: opts?.correlationId,
          }
        );
        project = createdProj.project;
      }

      await httpJsonRequest(
        `${this.baseUrl}/api/v1/projects/${encodeURIComponent(project._id)}/repositories`,
        {
          method: 'POST',
          headers: this.userHeaders(userId),
          body: { repositoryId: repo.id },
          timeoutMs: env.REQUEST_TIMEOUT_MS,
          correlationId: opts?.correlationId,
        }
      ).catch((err) => {
        // Ignore 409 conflict if already associated concurrently
        if (err && typeof err === 'object' && 'statusCode' in err && err.statusCode === 409) {
          return;
        }
        throw err;
      });
      projectId = project._id;
    }

    // Never retry POST task creation on timeout
    const created = await httpJsonRequest<{ execution: CoreExecutionDoc }>(
      `${this.baseUrl}/api/v1/projects/${encodeURIComponent(projectId)}/agents`,
      {
        method: 'POST',
        headers: this.userHeaders(userId),
        body: {
          repositoryId: repo.id,
          task: {
            type: input.taskType,
            ...(input.issueNumber ? { issueNumber: input.issueNumber } : {}),
            title: input.title,
            description: input.description,
          },
          git: {
            baseBranch: input.baseBranch || repo.defaultBranch || 'main',
            ...(input.targetBranch ? { targetBranch: input.targetBranch } : {}),
          },
          ...(input.additionalInstructions
            ? { execution: { additionalInstructions: input.additionalInstructions } }
            : {}),
        },
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        retries: 0,
        correlationId: opts?.correlationId,
      }
    );

    const summary = this.mapExecutionToTaskSummary(created.execution, repo.fullName, input.title);
    if (opts?.idempotencyKey) {
      this.idempotencyCache.set(`${userId}:${opts.idempotencyKey}`, {
        task: summary,
        expiresAtMs: Date.now() + 10 * 60 * 1000,
      });
    }
    return summary;
  }

  public async listTasks(userId: string, correlationId?: string): Promise<TaskSummary[]> {
    const [projectsRes, repos] = await Promise.all([
      httpJsonRequest<{ projects: CoreProjectDoc[] }>(`${this.baseUrl}/api/v1/projects`, {
        method: 'GET',
        headers: this.userHeaders(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }),
      this.listRepositories(userId, correlationId).catch(() => [] as RepositoryItem[]),
    ]);

    const repoNameMap = new Map(repos.map((r) => [r.id, r.fullName]));
    const taskLists = await Promise.all(
      projectsRes.projects.map(async (project) => {
        const execsRes = await httpJsonRequest<{ executions: CoreExecutionDoc[] }>(
          `${this.baseUrl}/api/v1/projects/${encodeURIComponent(project._id)}/agents`,
          {
            method: 'GET',
            headers: this.userHeaders(userId),
            timeoutMs: env.REQUEST_TIMEOUT_MS,
            correlationId,
          }
        ).catch(() => ({ executions: [] }));

        return execsRes.executions.map((exec) =>
          this.mapExecutionToTaskSummary(
            exec,
            repoNameMap.get(exec.repositoryId) ?? project.name
          )
        );
      })
    );

    return taskLists
      .flat()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  public async getTask(
    userId: string,
    taskId: string,
    correlationId?: string
  ): Promise<TaskSummary> {
    const res = await httpJsonRequest<{ execution: CoreExecutionDoc }>(
      `${this.baseUrl}/api/v1/agents/${encodeURIComponent(taskId)}`,
      {
        method: 'GET',
        headers: this.userHeaders(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }
    );
    const repos = await this.listRepositories(userId, correlationId).catch(() => [] as RepositoryItem[]);
    const repoName = repos.find((r) => r.id === res.execution.repositoryId)?.fullName ?? res.execution.repositoryId;
    return this.mapExecutionToTaskSummary(res.execution, repoName);
  }

  public async authorizeAgentAccess(
    userId: string,
    agentId: string,
    correlationId?: string
  ): Promise<boolean> {
    try {
      await httpJsonRequest<{ execution: CoreExecutionDoc }>(
        `${this.baseUrl}/api/v1/agents/${encodeURIComponent(agentId)}`,
        {
          method: 'GET',
          headers: this.userHeaders(userId),
          timeoutMs: env.REQUEST_TIMEOUT_MS,
          correlationId,
        }
      );
      return true;
    } catch (err) {
      if (err && typeof err === 'object' && 'statusCode' in err && err.statusCode === 403) {
        throw new AuthorizationError('You are not authorized to access this agent execution');
      }
      if (err && typeof err === 'object' && 'statusCode' in err && err.statusCode === 404) {
        return false;
      }
      throw err;
    }
  }

  private mapExecutionToTaskSummary(
    exec: CoreExecutionDoc,
    repositoryFullName: string,
    explicitTitle?: string
  ): TaskSummary {
    const firstLine = exec.task.description.split('\n')[0]?.trim() || 'Autonomous Task';
    const mappedType: TaskSummary['taskType'] =
      exec.task.type === 'GITHUB_ISSUE' || exec.task.type === 'PROMPT' || exec.task.type === 'CUSTOM'
        ? exec.task.type
        : 'CUSTOM';
    return {
      taskId: exec.executionId,
      agentId: exec.agentId,
      executionId: exec.executionId,
      projectId: exec.projectId,
      repositoryId: exec.repositoryId,
      repositoryFullName,
      title: explicitTitle || exec.task.title || firstLine.slice(0, 120),
      description: exec.task.description,
      taskType: mappedType,
      issueNumber: exec.task.issueNumber,
      baseBranch: exec.git.baseBranch,
      targetBranch: exec.git.targetBranch,
      status: exec.status,
      pullRequestUrl: exec.pullRequestUrl,
      pullRequestNumber: exec.pullRequestNumber,
      branchName: exec.branchName,
      commitSha: exec.commitSha,
      failureReason: exec.failureReason,
      createdAt: exec.createdAt,
      startedAt: exec.startedAt,
      completedAt: exec.completedAt,
      updatedAt: exec.updatedAt,
    };
  }
}
