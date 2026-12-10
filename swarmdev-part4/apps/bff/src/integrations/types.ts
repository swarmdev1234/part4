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

export interface GitHubOAuthUserProfile {
  githubId: number;
  githubUsername: string;
  displayName: string;
  avatarUrl: string;
  email: string | null;
}

export interface SseForwardEvent {
  id?: string;
  event: string;
  data: unknown;
}

export interface CoreAdapter {
  syncUser(profile: GitHubOAuthUserProfile, correlationId?: string): Promise<AuthenticatedUser>;
  getInstallationStatus(userId: string, correlationId?: string): Promise<InstallationStatusInfo>;
  listRepositories(userId: string, correlationId?: string): Promise<RepositoryItem[]>;
  getRepository(userId: string, repositoryId: string, correlationId?: string): Promise<RepositoryItem>;
  createTask(
    userId: string,
    input: CreateTaskRequest,
    opts?: { idempotencyKey?: string; correlationId?: string }
  ): Promise<TaskSummary>;
  listTasks(userId: string, correlationId?: string): Promise<TaskSummary[]>;
  getTask(userId: string, taskId: string, correlationId?: string): Promise<TaskSummary>;
  authorizeAgentAccess(userId: string, agentId: string, correlationId?: string): Promise<boolean>;
}

export interface ListAgentsParams {
  status?: AgentLifecycleStatus;
  repositoryId?: string;
  taskId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface MonitoringAdapter {
  listAgents(
    userId: string,
    params: ListAgentsParams,
    correlationId?: string
  ): Promise<{ agents: AgentExecutionSummary[]; pagination: PaginationMeta }>;
  getAgent(userId: string, agentId: string, correlationId?: string): Promise<AgentExecutionSummary>;
  getAgentEvents(
    userId: string,
    agentId: string,
    params: { page?: number; limit?: number; eventType?: string; severity?: string },
    correlationId?: string
  ): Promise<{ agentId: string; events: AgentEventItem[]; pagination: PaginationMeta }>;
  getAgentLogs(
    userId: string,
    agentId: string,
    params: { page?: number; limit?: number; severity?: string; stream?: string },
    correlationId?: string
  ): Promise<{ agentId: string; logs: AgentLogItem[]; pagination: PaginationMeta }>;
  getAgentTimeline(
    userId: string,
    agentId: string,
    correlationId?: string
  ): Promise<{ agentId: string; currentStatus: AgentLifecycleStatus; timeline: AgentTimelineItem[] }>;
  getAgentHealth(userId: string, agentId: string, correlationId?: string): Promise<AgentHealthSummary>;
  subscribeAgentStream(
    userId: string,
    agentId: string,
    opts: {
      lastEventId?: string;
      signal: AbortSignal;
      onEvent: (event: SseForwardEvent) => void;
      onError?: (err: Error) => void;
    }
  ): Promise<void>;
}
