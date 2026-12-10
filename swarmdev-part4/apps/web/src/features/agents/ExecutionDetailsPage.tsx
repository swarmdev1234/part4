import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Clock,
  ExternalLink,
  GitBranch,
  GitPullRequest,
  HeartPulse,
  RefreshCw,
} from 'lucide-react';
import {
  TERMINAL_STATUSES,
  type AgentEventItem,
  type AgentExecutionSummary,
  type AgentLogItem,
  type AgentTimelineItem,
} from '@swarmdev/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';
import { formatDuration, formatTimestamp } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { StatusBadge } from '@/components/StatusBadge';
import { ProgressStepper } from './ProgressStepper';
import { EventTimeline } from './EventTimeline';
import { LiveLogViewer } from './LiveLogViewer';

function eventToLog(event: AgentEventItem): AgentLogItem {
  return {
    eventId: event.eventId,
    timestamp: event.eventTimestamp,
    severity: event.severity,
    source: event.source,
    eventType: event.eventType,
    stream: typeof event.metadata?.stream === 'string' ? event.metadata.stream : 'stdout',
    message: event.message,
    metadata: event.metadata ?? {},
  };
}

function eventToTimelineItem(event: AgentEventItem): AgentTimelineItem {
  return {
    eventId: event.eventId,
    eventType: event.eventType,
    title: event.eventType.replace(/_/g, ' '),
    message: event.message,
    source: event.source,
    severity: event.severity,
    timestamp: event.eventTimestamp,
    metadata: event.metadata ?? {},
  };
}

function mergeById<T extends { eventId: string }>(
  existing: T[],
  incoming: T[],
  getTime: (item: T) => string
): T[] {
  const byId = new Map<string, T>();
  for (const item of existing) byId.set(item.eventId, item);
  for (const item of incoming) byId.set(item.eventId, item);
  return Array.from(byId.values()).sort(
    (a, b) => new Date(getTime(a)).getTime() - new Date(getTime(b)).getTime()
  );
}

export function ExecutionDetailsPage() {
  const { agentId = '' } = useParams<{ agentId: string }>();
  const queryClient = useQueryClient();

  const [paused, setPaused] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [streamWaiting, setStreamWaiting] = useState<string | null>(null);
  const [liveEvents, setLiveEvents] = useState<AgentEventItem[]>([]);
  const [liveSession, setLiveSession] = useState<AgentExecutionSummary | null>(null);
  const [eventsLimit, setEventsLimit] = useState(100);

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const bufferedEventsRef = useRef<AgentEventItem[]>([]);
  const bufferedSessionRef = useRef<AgentExecutionSummary | null>(null);

  useEffect(() => {
    setLiveEvents([]);
    setLiveSession(null);
    setStreamError(null);
    setStreamWaiting(null);
    bufferedEventsRef.current = [];
    bufferedSessionRef.current = null;
  }, [agentId]);

  const isKnownTerminal = useMemo(() => {
    const status = liveSession?.currentStatus;
    return status ? TERMINAL_STATUSES.has(status) : false;
  }, [liveSession]);

  const agentQuery = useQuery({
    queryKey: ['agent', agentId],
    queryFn: () => apiClient.getAgent(agentId),
    enabled: Boolean(agentId),
    refetchInterval: (query) => {
      if (isKnownTerminal) return false;
      const status = query.state.data?.agent?.currentStatus;
      return status && TERMINAL_STATUSES.has(status) ? false : 3000;
    },
  });

  const agentSummary = liveSession ?? agentQuery.data?.agent ?? null;
  const isTerminal = agentSummary ? TERMINAL_STATUSES.has(agentSummary.currentStatus) : false;

  const eventsQuery = useQuery({
    queryKey: ['agent-events', agentId, eventsLimit],
    queryFn: () => apiClient.getAgentEvents(agentId, 1, eventsLimit),
    enabled: Boolean(agentId),
    refetchInterval: isTerminal ? false : 3000,
  });

  const logsQuery = useQuery({
    queryKey: ['agent-logs', agentId],
    queryFn: () => apiClient.getAgentLogs(agentId, 1, 200),
    enabled: Boolean(agentId),
    refetchInterval: isTerminal ? false : 3000,
  });

  const timelineQuery = useQuery({
    queryKey: ['agent-timeline', agentId],
    queryFn: () => apiClient.getAgentTimeline(agentId),
    enabled: Boolean(agentId),
    refetchInterval: isTerminal ? false : 3000,
  });

  const refreshHistorical = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['agent', agentId] });
    void queryClient.invalidateQueries({ queryKey: ['agent-events', agentId] });
    void queryClient.invalidateQueries({ queryKey: ['agent-logs', agentId] });
    void queryClient.invalidateQueries({ queryKey: ['agent-timeline', agentId] });
  }, [agentId, queryClient]);

  useEffect(() => {
    if (!agentId || isTerminal || typeof EventSource === 'undefined') {
      setIsStreaming(false);
      return;
    }

    const source = new EventSource(`/api/v1/agents/${encodeURIComponent(agentId)}/stream`, {
      withCredentials: true,
    });

    const handleIncomingEvent = (evt: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(evt.data) as {
          event?: AgentEventItem;
          session?: AgentExecutionSummary;
        };

        if (pausedRef.current) {
          if (parsed.event) bufferedEventsRef.current.push(parsed.event);
          if (parsed.session) bufferedSessionRef.current = parsed.session;
          return;
        }

        if (parsed.event) {
          setStreamWaiting(null);
          const incomingEvent = parsed.event;
          setLiveEvents((prev) =>
            mergeById(prev, [incomingEvent], (item) => item.eventTimestamp)
          );
        }
        if (parsed.session) {
          setLiveSession(parsed.session);
        }
      } catch {
        // Ignore malformed SSE payload frames
      }
    };

    const EVENT_NAMES = [
      'message',
      'AGENT_CREATED',
      'AGENT_QUEUED',
      'AGENT_PROVISIONING',
      'AGENT_STARTING',
      'AGENT_STARTED',
      'AGENT_PROGRESS',
      'AGENT_LOG',
      'AGENT_HEARTBEAT',
      'AGENT_ERROR',
      'AGENT_WARNING',
      'AGENT_COMPLETED',
      'AGENT_FAILED',
      'AGENT_CANCELLED',
      'AGENT_TIMED_OUT',
      'REPOSITORY_CLONED',
      'BRANCH_CREATED',
      'TESTS_COMPLETED',
      'CODE_CHANGES_COMMITTED',
      'PULL_REQUEST_CREATED',
      'PULL_REQUEST_UPDATED',
    ];

    source.addEventListener('connected', () => {
      setIsStreaming(true);
      setStreamError(null);
    });

    for (const name of EVENT_NAMES) {
      source.addEventListener(name, handleIncomingEvent as EventListener);
    }

    source.addEventListener('stream_waiting', (evt: Event) => {
      const msgEvt = evt as MessageEvent<string>;
      try {
        const payload = JSON.parse(msgEvt.data) as { message?: string };
        setStreamWaiting(
          payload.message ?? 'Waiting for AOL worker execution events to start...'
        );
      } catch {
        setStreamWaiting('Waiting for AOL worker execution events to start...');
      }
    });

    source.addEventListener('stream_error', (evt: Event) => {
      const msgEvt = evt as MessageEvent<string>;
      try {
        const payload = JSON.parse(msgEvt.data) as { message?: string };
        setStreamError(payload.message ?? 'Upstream stream interrupted');
      } catch {
        setStreamError('Upstream stream interrupted');
      }
    });

    source.onopen = () => {
      setIsStreaming(true);
      setStreamError(null);
      refreshHistorical();
    };

    source.onerror = () => {
      setIsStreaming(false);
    };

    return () => {
      source.close();
      setIsStreaming(false);
    };
  }, [agentId, isTerminal, refreshHistorical]);

  const handleTogglePause = () => {
    setPaused((prev) => {
      const next = !prev;
      if (!next) {
        if (bufferedEventsRef.current.length > 0) {
          const flushed = [...bufferedEventsRef.current];
          bufferedEventsRef.current = [];
          setLiveEvents((existing) =>
            mergeById(existing, flushed, (item) => item.eventTimestamp)
          );
        }
        if (bufferedSessionRef.current) {
          setLiveSession(bufferedSessionRef.current);
          bufferedSessionRef.current = null;
        }
      }
      return next;
    });
  };

  const mergedEvents = useMemo(
    () =>
      mergeById(
        eventsQuery.data?.events ?? [],
        liveEvents,
        (item) => item.eventTimestamp
      ),
    [eventsQuery.data?.events, liveEvents]
  );

  const mergedTimeline = useMemo(
    () =>
      mergeById(
        timelineQuery.data?.timeline ?? [],
        liveEvents.map(eventToTimelineItem),
        (item) => item.timestamp
      ),
    [timelineQuery.data?.timeline, liveEvents]
  );

  const mergedLogs = useMemo(
    () =>
      mergeById(
        logsQuery.data?.logs ?? [],
        liveEvents
          .filter((e) => e.eventType !== 'AGENT_HEARTBEAT')
          .map(eventToLog),
        (item) => item.timestamp
      ),
    [logsQuery.data?.logs, liveEvents]
  );

  const errorEvents = useMemo(
    () =>
      mergedEvents.filter(
        (e) => e.severity === 'error' || e.eventType === 'AGENT_FAILED' || e.eventType === 'AGENT_ERROR'
      ),
    [mergedEvents]
  );

  if (agentQuery.isLoading) {
    return <div className="h-64 animate-pulse rounded-lg border border-zinc-800 bg-zinc-900" />;
  }

  if (agentQuery.isError || !agentSummary) {
    const err = agentQuery.error;
    return (
      <div className="space-y-4">
        <Link
          to="/executions"
          className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-zinc-200"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Executions
        </Link>
        <div className="rounded-lg border border-red-900/80 bg-red-950/30 p-4 text-sm text-red-200">
          <div className="flex items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4" />
            Unable to load agent execution
          </div>
          <p className="mt-1 text-red-300">
            {err instanceof ApiClientError ? err.message : 'Execution not found or unauthorized.'}
          </p>
        </div>
      </div>
    );
  }

  const eventsPagination = eventsQuery.data?.pagination;
  const hasMoreEvents = Boolean(eventsPagination && eventsPagination.total > mergedEvents.length);
  const isFailureState =
    agentSummary.currentStatus === 'FAILED' ||
    agentSummary.currentStatus === 'TIMED_OUT' ||
    agentSummary.currentStatus === 'CANCELLED' ||
    errorEvents.length > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <Link
            to="/executions"
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Executions
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold text-zinc-100">
              {agentSummary.taskTitle ?? agentSummary.agentId}
            </h1>
            <StatusBadge status={agentSummary.currentStatus} />
            {agentSummary.health?.isStale && (
              <span className="inline-flex items-center gap-1 rounded border border-amber-700/70 bg-amber-950/40 px-2 py-0.5 text-xs text-amber-300">
                <HeartPulse className="h-3.5 w-3.5" />
                Heartbeat Stale
              </span>
            )}
          </div>
          <p className="font-mono text-xs text-zinc-400">{agentSummary.agentId}</p>
        </div>

        <Button variant="outline" size="sm" onClick={refreshHistorical}>
          <RefreshCw className="h-3.5 w-3.5" />
          Sync History
        </Button>
      </div>

      {streamWaiting && !streamError && (
        <div className="rounded-md border border-sky-800/70 bg-sky-950/30 px-3 py-2 text-xs text-sky-200">
          {streamWaiting}
        </div>
      )}

      {streamError && (
        <div className="rounded-md border border-amber-800/80 bg-amber-950/30 px-3 py-2 text-xs text-amber-200">
          Live stream notice: {streamError}. Use Sync History to fetch persisted events.
        </div>
      )}

      {/* A. Execution Overview */}
      <Card>
        <CardHeader>
          <CardTitle>Execution Overview</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {agentSummary.taskDescription && (
            <p className="text-sm leading-relaxed text-zinc-300">{agentSummary.taskDescription}</p>
          )}
          <div className="grid grid-cols-1 gap-4 border-t border-zinc-800 pt-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p className="text-xs text-zinc-500">Repository</p>
              <p className="mt-1 font-mono text-xs text-zinc-200">
                {agentSummary.repositoryFullName ?? agentSummary.repositoryId ?? '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Target Branch</p>
              <p className="mt-1 inline-flex items-center gap-1 font-mono text-xs text-zinc-200">
                <GitBranch className="h-3.5 w-3.5 text-zinc-500" />
                {agentSummary.branchName ?? '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-zinc-500">Started / Completed</p>
              <p className="mt-1 text-xs text-zinc-200">
                {formatTimestamp(agentSummary.startedAt ?? agentSummary.createdAt)}
              </p>
              {agentSummary.completedAt && (
                <p className="text-xs text-zinc-400">
                  Finished: {formatTimestamp(agentSummary.completedAt)}
                </p>
              )}
            </div>
            <div>
              <p className="text-xs text-zinc-500">Duration & Heartbeat</p>
              <p className="mt-1 inline-flex items-center gap-1 font-mono text-xs text-zinc-200">
                <Clock className="h-3.5 w-3.5 text-zinc-500" />
                {formatDuration(agentSummary.durationMs)}
              </p>
              {agentSummary.health?.lastHeartbeatAt && (
                <p className="text-xs text-zinc-400">
                  Last beat: {formatTimestamp(agentSummary.health.lastHeartbeatAt)}
                </p>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* B. Progress + E. Numeric/Text Progress + F. Pull Request */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Execution Progress</CardTitle>
          </CardHeader>
          <CardContent>
            <ProgressStepper
              currentStatus={agentSummary.currentStatus}
              events={mergedEvents}
              timeline={mergedTimeline}
            />
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Current Status Signal</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-zinc-200">{agentSummary.latestMessage || 'Awaiting events'}</p>
              {typeof agentSummary.progress === 'number' && (
                <div>
                  <div className="mb-1 flex justify-between text-xs text-zinc-400">
                    <span>Reported progress</span>
                    <span className="font-mono">{agentSummary.progress}%</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                    <div
                      className="h-full bg-sky-500 transition-all"
                      style={{ width: `${Math.min(100, Math.max(0, agentSummary.progress))}%` }}
                    />
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {agentSummary.pullRequestUrl && (
            <Card className="border-emerald-900/60">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-emerald-300">
                  <GitPullRequest className="h-4 w-4" />
                  Pull Request
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="font-medium text-zinc-100">
                  {agentSummary.taskTitle ?? `Pull Request #${agentSummary.pullRequestNumber ?? ''}`}
                </p>
                {agentSummary.branchName && (
                  <p className="font-mono text-xs text-zinc-400">Branch: {agentSummary.branchName}</p>
                )}
                <div className="pt-1">
                  <a
                    href={agentSummary.pullRequestUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-700/70 bg-emerald-950/50 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-900/50"
                  >
                    Open PR {agentSummary.pullRequestNumber ? `#${agentSummary.pullRequestNumber}` : 'on GitHub'}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* G. Errors */}
      {isFailureState && (
        <Card className="border-red-900/70">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-red-300">
              <AlertTriangle className="h-4 w-4" />
              Failure & Error Details
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {agentSummary.failureSummary && (
              <div className="rounded-md border border-red-900/60 bg-red-950/30 p-3 text-red-200">
                {agentSummary.failureSummary}
              </div>
            )}
            {errorEvents.length > 0 && (
              <ul className="space-y-2">
                {errorEvents.map((errEvt) => (
                  <li
                    key={errEvt.eventId}
                    className="rounded border border-zinc-800 bg-zinc-950/70 px-3 py-2 text-xs text-zinc-300"
                  >
                    <div className="flex items-center justify-between text-zinc-500">
                      <span className="font-mono">{errEvt.eventType}</span>
                      <span>{formatTimestamp(errEvt.eventTimestamp)}</span>
                    </div>
                    <p className="mt-1 text-red-300">{errEvt.message}</p>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {/* D. Live Logs */}
      <Card>
        <CardHeader>
          <CardTitle>Live Logs</CardTitle>
        </CardHeader>
        <CardContent>
          <LiveLogViewer
            logs={mergedLogs}
            isStreaming={isStreaming}
            paused={paused}
            onTogglePause={handleTogglePause}
          />
        </CardContent>
      </Card>

      {/* C. Event Timeline */}
      <Card>
        <CardHeader>
          <CardTitle>Event Timeline</CardTitle>
        </CardHeader>
        <CardContent>
          <EventTimeline
            timeline={mergedTimeline}
            hasMore={hasMoreEvents}
            isLoadingMore={eventsQuery.isFetching}
            onLoadMore={() => setEventsLimit((prev) => prev + 100)}
          />
        </CardContent>
      </Card>
    </div>
  );
}
