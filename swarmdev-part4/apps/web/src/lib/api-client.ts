import type {
  AgentEventItem,
  AgentExecutionSummary,
  AgentLifecycleStatus,
  AgentLogItem,
  AgentTimelineItem,
  CreateTaskRequest,
  DashboardSummary,
  InstallationStatusInfo,
  PaginationMeta,
  RepositoryItem,
  SessionInfoResponse,
  SettingsResponse,
  TaskSummary,
  UpdateSettingsRequest,
  UserPreferences,
} from '@swarmdev/contracts';
import { useUiStore } from './store';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly details?: unknown;

  constructor(message: string, status: number, code?: string, details?: unknown) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const method = (init.method ?? 'GET').toUpperCase();
  const csrfToken = useUiStore.getState().csrfToken;
  const headers: Record<string, string> = {
    ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    ...(method !== 'GET' && method !== 'HEAD' && csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
    ...(init.headers as Record<string, string> | undefined),
  };

  const res = await fetch(path, {
    ...init,
    credentials: 'include',
    headers,
  });

  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!res.ok) {
    const errObj = data as { message?: string; code?: string; details?: unknown };
    throw new ApiClientError(
      errObj.message || `Request failed with status ${res.status}`,
      res.status,
      errObj.code,
      errObj.details
    );
  }

  return data as T;
}

export const apiClient = {
  getSession: () => request<SessionInfoResponse>('/api/v1/auth/session'),
  logout: () => request<{ success: boolean }>('/api/v1/auth/logout', { method: 'POST' }),

  getDashboard: () => request<DashboardSummary>('/api/v1/dashboard'),

  listRepositories: () =>
    request<{ repositories: RepositoryItem[]; installationStatus: InstallationStatusInfo }>(
      '/api/v1/repositories'
    ),

  createTask: (payload: CreateTaskRequest, idempotencyKey?: string) =>
    request<{ task: TaskSummary }>('/api/v1/tasks', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(payload),
    }),

  listAgents: (params: {
    status?: AgentLifecycleStatus | '';
    repositoryId?: string;
    from?: string;
    to?: string;
    page?: number;
    limit?: number;
  }) => {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.repositoryId) qs.set('repositoryId', params.repositoryId);
    if (params.from) qs.set('from', new Date(params.from).toISOString());
    if (params.to) qs.set('to', new Date(params.to).toISOString());
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return request<{ agents: AgentExecutionSummary[]; pagination: PaginationMeta }>(
      `/api/v1/agents?${qs.toString()}`
    );
  },

  getAgent: (agentId: string) =>
    request<{ agent: AgentExecutionSummary }>(`/api/v1/agents/${encodeURIComponent(agentId)}`),

  getAgentEvents: (agentId: string, page = 1, limit = 100) =>
    request<{ agentId: string; events: AgentEventItem[]; pagination: PaginationMeta }>(
      `/api/v1/agents/${encodeURIComponent(agentId)}/events?page=${page}&limit=${limit}`
    ),

  getAgentLogs: (agentId: string, page = 1, limit = 200) =>
    request<{ agentId: string; logs: AgentLogItem[]; pagination: PaginationMeta }>(
      `/api/v1/agents/${encodeURIComponent(agentId)}/logs?page=${page}&limit=${limit}`
    ),

  getAgentTimeline: (agentId: string) =>
    request<{ agentId: string; currentStatus: AgentLifecycleStatus; timeline: AgentTimelineItem[] }>(
      `/api/v1/agents/${encodeURIComponent(agentId)}/timeline`
    ),

  getSettings: () => request<SettingsResponse>('/api/v1/settings'),
  updateSettings: (payload: UpdateSettingsRequest) =>
    request<{ preferences: UserPreferences }>('/api/v1/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
};
