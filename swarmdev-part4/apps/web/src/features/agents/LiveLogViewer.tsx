import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Pause, Play, Terminal } from 'lucide-react';
import type { AgentLogItem } from '@swarmdev/contracts';
import { cn, formatTimestamp } from '@/lib/utils';
import { useUiStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/input';
import { EmptyState } from '@/components/EmptyState';

interface LiveLogViewerProps {
  logs: AgentLogItem[];
  isStreaming: boolean;
  paused: boolean;
  onTogglePause: () => void;
}

const SEVERITY_STYLES: Record<string, string> = {
  error: 'border-l-2 border-red-500 bg-red-950/20 text-red-200',
  warn: 'border-l-2 border-amber-500 bg-amber-950/15 text-amber-200',
  info: 'border-l-2 border-zinc-700 text-zinc-200',
  debug: 'border-l-2 border-zinc-800 text-zinc-400',
};

const SEVERITY_BADGE_STYLES: Record<string, string> = {
  error: 'text-red-400',
  warn: 'text-amber-400',
  info: 'text-sky-400',
  debug: 'text-zinc-500',
};

export function LiveLogViewer({
  logs,
  isStreaming,
  paused,
  onTogglePause,
}: LiveLogViewerProps) {
  const { autoScrollLogs, setAutoScrollLogs } = useUiStore();
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);

  const filteredLogs = useMemo(() => {
    if (severityFilter === 'all') return logs;
    return logs.filter((log) => log.severity === severityFilter);
  }, [logs, severityFilter]);

  useEffect(() => {
    if (!autoScrollLogs || paused || !containerRef.current) return;
    containerRef.current.scrollTop = containerRef.current.scrollHeight;
  }, [filteredLogs, autoScrollLogs, paused]);

  const toggleExpand = (eventId: string) => {
    setExpandedIds((prev) => ({ ...prev, [eventId]: !prev[eventId] }));
  };

  return (
    <div className="space-y-3" data-testid="live-log-viewer">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium',
              paused
                ? 'border-amber-800/80 bg-amber-950/40 text-amber-300'
                : isStreaming
                  ? 'border-emerald-800/80 bg-emerald-950/40 text-emerald-300'
                  : 'border-zinc-800 bg-zinc-900 text-zinc-400'
            )}
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                paused
                  ? 'bg-amber-400'
                  : isStreaming
                    ? 'animate-pulse bg-emerald-400'
                    : 'bg-zinc-500'
              )}
            />
            {paused ? 'Stream Paused' : isStreaming ? 'Live' : 'Disconnected'}
          </span>
          <span className="text-xs text-zinc-500">{filteredLogs.length} entries</span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="w-32">
            <Select
              id="logSeverityFilter"
              name="severity"
              aria-label="Filter log severity"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
            >
              <option value="all">All levels</option>
              <option value="error">Errors</option>
              <option value="warn">Warnings</option>
              <option value="info">Info</option>
              <option value="debug">Debug</option>
            </Select>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onTogglePause}
            aria-label={paused ? 'Resume live updates' : 'Pause live updates'}
          >
            {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            {paused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            type="button"
            variant={autoScrollLogs ? 'secondary' : 'outline'}
            size="sm"
            onClick={() => setAutoScrollLogs(!autoScrollLogs)}
            aria-pressed={autoScrollLogs}
          >
            <ArrowDownToLine className="h-3.5 w-3.5" />
            Auto-scroll: {autoScrollLogs ? 'On' : 'Off'}
          </Button>
        </div>
      </div>

      {filteredLogs.length === 0 ? (
        <EmptyState
          icon={Terminal}
          title="No log entries available"
          description={
            severityFilter === 'all'
              ? 'Agent execution logs will stream here as events arrive.'
              : `No ${severityFilter} logs recorded for this execution.`
          }
        />
      ) : (
        <div
          ref={containerRef}
          className="max-h-[420px] overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950 font-mono text-xs"
        >
          <div className="divide-y divide-zinc-900">
            {filteredLogs.map((log) => {
              const isLong = log.message.length > 180;
              const isExpanded = Boolean(expandedIds[log.eventId]);
              const hasMetadata = log.metadata && Object.keys(log.metadata).length > 0;
              const displayedMessage =
                isLong && !isExpanded ? `${log.message.slice(0, 180)}...` : log.message;

              return (
                <div
                  key={log.eventId}
                  className={cn(
                    'px-3 py-2',
                    SEVERITY_STYLES[log.severity] ?? SEVERITY_STYLES.info
                  )}
                >
                  <div className="flex flex-wrap items-start gap-2">
                    <span className="shrink-0 text-[11px] text-zinc-500">
                      {formatTimestamp(log.timestamp)}
                    </span>
                    <span
                      className={cn(
                        'w-12 shrink-0 text-[11px] font-semibold uppercase',
                        SEVERITY_BADGE_STYLES[log.severity] ?? 'text-zinc-400'
                      )}
                    >
                      {log.severity}
                    </span>
                    <span className="shrink-0 text-[11px] text-zinc-500">[{log.source}]</span>
                    <span className="min-w-0 flex-1 whitespace-pre-wrap break-words leading-relaxed">
                      {displayedMessage}
                    </span>
                    {(isLong || hasMetadata) && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(log.eventId)}
                        className="shrink-0 text-[11px] text-sky-400 hover:underline"
                      >
                        {isExpanded ? 'Collapse' : 'Inspect'}
                      </button>
                    )}
                  </div>
                  {isExpanded && hasMetadata && (
                    <pre className="mt-2 overflow-x-auto rounded border border-zinc-800 bg-zinc-900/90 p-2 text-[11px] text-zinc-300">
                      {JSON.stringify(log.metadata, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
