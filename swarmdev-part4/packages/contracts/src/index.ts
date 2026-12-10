import { z } from 'zod';

export const AgentLifecycleStatusSchema = z.enum([
  'CREATED',
  'QUEUED',
  'PROVISIONING',
  'STARTING',
  'RUNNING',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
]);

export type AgentLifecycleStatus = z.infer<typeof AgentLifecycleStatusSchema>;

export const TERMINAL_STATUSES: ReadonlySet<AgentLifecycleStatus> = new Set([
  'COMPLETED',
  'FAILED',
  'CANCELLED',
  'TIMED_OUT',
]);

export interface AuthenticatedUser {
  id: string;
  githubId: number;
  githubUsername: string;
  displayName: string;
  avatarUrl: string;
  email: string | null;
}

export interface SessionInfoResponse {
  authenticated: boolean;
  mockMode: boolean;
  csrfToken: string | null;
  user: AuthenticatedUser | null;
}

export interface RepositoryItem {
  id: string;
  githubRepositoryId: number;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  primaryLanguage: string | null;
  installationId: number;
  private: boolean;
  connected: boolean;
  projectId: string | null;
}

export interface InstallationStatusInfo {
  installed: boolean;
  appName: string;
  appSlug: string;
  installUrl: string;
  isMockMode: boolean;
}

export const CreateTaskRequestSchema = z.object({
  repositoryId: z.string().min(1, 'Please select a repository'),
  title: z.string().min(3, 'Task title must be at least 3 characters').max(200),
  description: z.string().min(10, 'Task description must be at least 10 characters').max(10000),
  taskType: z.enum(['PROMPT', 'GITHUB_ISSUE', 'CUSTOM']).default('PROMPT'),
  issueNumber: z.coerce.number().int().positive().optional(),
  baseBranch: z.string().min(1).max(120).optional(),
  targetBranch: z.string().min(1).max(120).optional(),
  additionalInstructions: z.string().max(4000).optional(),
});

export type CreateTaskRequest = z.infer<typeof CreateTaskRequestSchema>;

export interface TaskSummary {
  taskId: string;
  agentId: string;
  executionId: string;
  projectId: string;
  repositoryId: string;
  repositoryFullName: string;
  title: string;
  description: string;
  taskType: 'PROMPT' | 'GITHUB_ISSUE' | 'CUSTOM';
  issueNumber?: number;
  baseBranch: string;
  targetBranch: string;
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

export interface AgentHealthSummary {
  agentId: string;
  currentStatus: AgentLifecycleStatus;
  isTerminal: boolean;
  isStale: boolean;
  healthState: 'healthy' | 'stale' | 'completed' | 'failed' | 'pending';
  lastHeartbeatAt: string | null;
  secondsSinceLastHeartbeat: number | null;
  heartbeatTimeoutSeconds: number;
  lastProgressAt: string | null;
  updatedAt: string;
}

export interface AgentExecutionSummary {
  agentId: string;
  executionId?: string;
  projectId?: string;
  repositoryId?: string;
  repositoryFullName?: string;
  taskTitle?: string;
  taskDescription?: string;
  branchName?: string;
  currentStatus: AgentLifecycleStatus;
  progress: number | null;
  latestMessage: string;
  latestSeverity: 'debug' | 'info' | 'warn' | 'error';
  pullRequestUrl?: string;
  pullRequestNumber?: number;
  commitSha?: string;
  failureSummary?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  durationMs?: number | null;
  health?: AgentHealthSummary;
}

export interface AgentEventItem {
  eventId: string;
  eventType: string;
  agentId: string;
  source: 'aol' | 'agent-worker';
  severity: 'debug' | 'info' | 'warn' | 'error';
  message: string;
  eventTimestamp: string;
  metadata: Record<string, unknown>;
}

export interface AgentTimelineItem {
  eventId: string;
  eventType: string;
  title: string;
  message: string;
  source: 'aol' | 'agent-worker';
  severity: 'debug' | 'info' | 'warn' | 'error';
  timestamp: string;
  metadata: Record<string, unknown>;
}

export interface AgentLogItem {
  eventId: string;
  timestamp: string;
  severity: 'debug' | 'info' | 'warn' | 'error';
  source: 'aol' | 'agent-worker';
  eventType: string;
  stream: string;
  message: string;
  metadata: Record<string, unknown>;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface DashboardSummary {
  stats: {
    totalTasks: number;
    activeExecutions: number;
    completedTasks: number;
    failedTasks: number;
    successRatePercent: number | null;
  };
  recentExecutions: AgentExecutionSummary[];
  repositories: RepositoryItem[];
  recentPullRequests: Array<{
    agentId: string;
    taskTitle: string;
    repositoryFullName: string;
    pullRequestUrl: string;
    pullRequestNumber?: number;
    status: AgentLifecycleStatus;
    updatedAt: string;
  }>;
  recentActivity: Array<{
    id: string;
    agentId: string;
    title: string;
    status: AgentLifecycleStatus;
    timestamp: string;
    message: string;
  }>;
  installationStatus: InstallationStatusInfo;
}

export interface UserPreferences {
  autoScrollLogs: boolean;
  defaultBaseBranch: string;
  compactTables: boolean;
}

export interface SettingsResponse {
  user: AuthenticatedUser;
  installationStatus: InstallationStatusInfo;
  connectedRepositories: RepositoryItem[];
  preferences: UserPreferences;
  mockMode: boolean;
}

export const UpdateSettingsSchema = z.object({
  autoScrollLogs: z.boolean().optional(),
  defaultBaseBranch: z.string().min(1).max(80).optional(),
  compactTables: z.boolean().optional(),
});

export type UpdateSettingsRequest = z.infer<typeof UpdateSettingsSchema>;
