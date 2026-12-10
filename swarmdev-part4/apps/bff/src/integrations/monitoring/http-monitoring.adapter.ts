import type {
  AgentEventItem,
  AgentExecutionSummary,
  AgentHealthSummary,
  AgentLifecycleStatus,
  AgentLogItem,
  AgentTimelineItem,
  PaginationMeta,
} from '@swarmdev/contracts';
import { env } from '../../config/env.js';
import { httpJsonRequest } from '../../shared/http/http-client.js';
import type { ListAgentsParams, MonitoringAdapter, SseForwardEvent } from '../types.js';

interface RawMonitoringAgent {
  agentId: string;
  executionId?: string;
  projectId?: string;
  repositoryId?: string;
  branchName?: string;
  currentStatus: AgentLifecycleStatus;
  progress?: number;
  latestMessage?: string;
  latestSeverity?: 'debug' | 'info' | 'warn' | 'error';
  pullRequestUrl?: string;
  pullRequestNumber?: number;
  commitSha?: string;
  failureSummary?: string;
  startedAt?: string;
  completedAt?: string;
  createdAt: string;
  updatedAt: string;
  health?: AgentHealthSummary;
}

export class HttpMonitoringAdapter implements MonitoringAdapter {
  private baseUrl: string;
  private serviceToken: string;

  constructor(
    baseUrl: string = env.MONITORING_SERVICE_URL,
    serviceToken: string = env.MONITORING_SERVICE_TOKEN
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.serviceToken = serviceToken;
  }

  private headers(userId: string): Record<string, string> {
    return {
      'X-Service-Token': this.serviceToken,
      'X-User-Id': userId,
    };
  }

  public async listAgents(
    userId: string,
    params: ListAgentsParams,
    correlationId?: string
  ): Promise<{ agents: AgentExecutionSummary[]; pagination: PaginationMeta }> {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.repositoryId) qs.set('repositoryId', params.repositoryId);
    if (params.taskId) qs.set('taskId', params.taskId);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));

    const res = await httpJsonRequest<{ agents: RawMonitoringAgent[]; pagination: PaginationMeta }>(
      `${this.baseUrl}/api/v1/agents?${qs.toString()}`,
      {
        method: 'GET',
        headers: this.headers(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }
    );

    return {
      agents: res.agents.map((a) => this.mapAgent(a)),
      pagination: res.pagination,
    };
  }

  public async getAgent(
    userId: string,
    agentId: string,
    correlationId?: string
  ): Promise<AgentExecutionSummary> {
    const res = await httpJsonRequest<{ agent: RawMonitoringAgent }>(
      `${this.baseUrl}/api/v1/agents/${encodeURIComponent(agentId)}`,
      {
        method: 'GET',
        headers: this.headers(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }
    );
    return this.mapAgent(res.agent);
  }

  public async getAgentEvents(
    userId: string,
    agentId: string,
    params: { page?: number; limit?: number; eventType?: string; severity?: string },
    correlationId?: string
  ): Promise<{ agentId: string; events: AgentEventItem[]; pagination: PaginationMeta }> {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.eventType) qs.set('eventType', params.eventType);
    if (params.severity) qs.set('severity', params.severity);

    return httpJsonRequest(
      `${this.baseUrl}/api/v1/agents/${encodeURIComponent(agentId)}/events?${qs.toString()}`,
      {
        method: 'GET',
        headers: this.headers(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }
    );
  }

  public async getAgentLogs(
    userId: string,
    agentId: string,
    params: { page?: number; limit?: number; severity?: string; stream?: string },
    correlationId?: string
  ): Promise<{ agentId: string; logs: AgentLogItem[]; pagination: PaginationMeta }> {
    const qs = new URLSearchParams();
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    if (params.severity) qs.set('severity', params.severity);
    if (params.stream) qs.set('stream', params.stream);

    return httpJsonRequest(
      `${this.baseUrl}/api/v1/agents/${encodeURIComponent(agentId)}/logs?${qs.toString()}`,
      {
        method: 'GET',
        headers: this.headers(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }
    );
  }

  public async getAgentTimeline(
    userId: string,
    agentId: string,
    correlationId?: string
  ): Promise<{ agentId: string; currentStatus: AgentLifecycleStatus; timeline: AgentTimelineItem[] }> {
    return httpJsonRequest(
      `${this.baseUrl}/api/v1/agents/${encodeURIComponent(agentId)}/timeline`,
      {
        method: 'GET',
        headers: this.headers(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }
    );
  }

  public async getAgentHealth(
    userId: string,
    agentId: string,
    correlationId?: string
  ): Promise<AgentHealthSummary> {
    const res = await httpJsonRequest<{ health: AgentHealthSummary }>(
      `${this.baseUrl}/api/v1/agents/${encodeURIComponent(agentId)}/health`,
      {
        method: 'GET',
        headers: this.headers(userId),
        timeoutMs: env.REQUEST_TIMEOUT_MS,
        correlationId,
      }
    );
    return res.health;
  }

  public async subscribeAgentStream(
    userId: string,
    agentId: string,
    opts: {
      lastEventId?: string;
      signal: AbortSignal;
      onEvent: (event: SseForwardEvent) => void;
      onError?: (err: Error) => void;
    }
  ): Promise<void> {
    const headers: Record<string, string> = {
      ...this.headers(userId),
      Accept: 'text/event-stream',
    };
    if (opts.lastEventId) {
      headers['Last-Event-ID'] = opts.lastEventId;
    }

    let sentWaitingNotice = false;

    while (!opts.signal.aborted) {
      try {
        const response = await fetch(
          `${this.baseUrl}/api/v1/agents/${encodeURIComponent(agentId)}/logs/stream`,
          {
            method: 'GET',
            headers,
            signal: opts.signal,
          }
        );

        if (response.status === 404) {
          if (!sentWaitingNotice) {
            sentWaitingNotice = true;
            opts.onEvent({
              event: 'stream_waiting',
              data: {
                agentId,
                message: 'Execution queued; waiting for AOL worker events to begin streaming.',
              },
            });
          }
          await new Promise<void>((resolve) => {
            const t = setTimeout(resolve, 2500);
            t.unref();
            opts.signal.addEventListener(
              'abort',
              () => {
                clearTimeout(t);
                resolve();
              },
              { once: true }
            );
          });
          continue;
        }

        if (!response.ok || !response.body) {
          throw new Error(`Upstream monitoring stream responded with status ${response.status}`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!opts.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          let boundaryIdx = buffer.indexOf('\n\n');
          while (boundaryIdx !== -1) {
            const rawBlock = buffer.slice(0, boundaryIdx);
            buffer = buffer.slice(boundaryIdx + 2);
            const parsed = this.parseSseBlock(rawBlock);
            if (parsed) {
              opts.onEvent(parsed);
            }
            boundaryIdx = buffer.indexOf('\n\n');
          }
        }
        return;
      } catch (err) {
        if (opts.signal.aborted) return;
        opts.onError?.(err instanceof Error ? err : new Error(String(err)));
        return;
      }
    }
  }

  private parseSseBlock(block: string): SseForwardEvent | null {
    const lines = block.split('\n');
    let id: string | undefined;
    let event = 'message';
    const dataLines: string[] = [];

    for (const line of lines) {
      if (!line || line.startsWith(':')) continue;
      if (line.startsWith('id:')) {
        id = line.slice(3).trim();
      } else if (line.startsWith('event:')) {
        event = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return null;
    const rawData = dataLines.join('\n');
    try {
      return { id, event, data: JSON.parse(rawData) };
    } catch {
      return { id, event, data: rawData };
    }
  }

  private mapAgent(raw: RawMonitoringAgent): AgentExecutionSummary {
    const startMs = raw.startedAt ? new Date(raw.startedAt).getTime() : null;
    const endMs = raw.completedAt ? new Date(raw.completedAt).getTime() : null;
    const durationMs = startMs && endMs && endMs >= startMs ? endMs - startMs : null;

    return {
      agentId: raw.agentId,
      executionId: raw.executionId,
      projectId: raw.projectId,
      repositoryId: raw.repositoryId,
      branchName: raw.branchName,
      currentStatus: raw.currentStatus,
      progress: typeof raw.progress === 'number' ? raw.progress : null,
      latestMessage: raw.latestMessage ?? '',
      latestSeverity: raw.latestSeverity ?? 'info',
      pullRequestUrl: raw.pullRequestUrl,
      pullRequestNumber: raw.pullRequestNumber,
      commitSha: raw.commitSha,
      failureSummary: raw.failureSummary,
      startedAt: raw.startedAt,
      completedAt: raw.completedAt,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      durationMs,
      health: raw.health,
    };
  }
}
