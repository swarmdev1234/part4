import { useState } from 'react';
import { ChevronDown, ChevronRight, History } from 'lucide-react';
import type { AgentTimelineItem } from '@swarmdev/contracts';
import { formatTimestamp } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/EmptyState';

interface EventTimelineProps {
  timeline: AgentTimelineItem[];
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onLoadMore?: () => void;
}

const SEVERITY_VARIANT: Record<string, 'default' | 'info' | 'warning' | 'danger'> = {
  debug: 'default',
  info: 'info',
  warn: 'warning',
  error: 'danger',
};

export function EventTimeline({
  timeline,
  hasMore,
  isLoadingMore,
  onLoadMore,
}: EventTimelineProps) {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  if (timeline.length === 0) {
    return (
      <EmptyState
        icon={History}
        title="No timeline events recorded yet"
        description="Observed lifecycle and GitHub activity events will appear here in chronological order."
      />
    );
  }

  const toggleExpand = (eventId: string) => {
    setExpandedIds((prev) => ({ ...prev, [eventId]: !prev[eventId] }));
  };

  return (
    <div className="space-y-3" data-testid="event-timeline">
      <ol className="relative space-y-3 border-l border-zinc-800 pl-4">
        {timeline.map((item) => {
          const hasMetadata = item.metadata && Object.keys(item.metadata).length > 0;
          const isExpanded = Boolean(expandedIds[item.eventId]);

          return (
            <li key={item.eventId} className="relative rounded-md border border-zinc-800/80 bg-zinc-950/60 p-3">
              <span className="absolute -left-[21px] top-4 h-2.5 w-2.5 rounded-full border border-zinc-950 bg-zinc-600" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-zinc-100">{item.title}</span>
                  <Badge variant={SEVERITY_VARIANT[item.severity] ?? 'default'}>
                    {item.severity}
                  </Badge>
                  <span className="font-mono text-[11px] text-zinc-500">{item.eventType}</span>
                  <span className="font-mono text-[11px] text-zinc-600">[{item.source}]</span>
                </div>
                <span className="font-mono text-[11px] text-zinc-500">
                  {formatTimestamp(item.timestamp)}
                </span>
              </div>
              <p className="mt-1.5 text-sm text-zinc-300">{item.message}</p>

              {hasMetadata && (
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => toggleExpand(item.eventId)}
                    className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200"
                  >
                    {isExpanded ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    Metadata
                  </button>
                  {isExpanded && (
                    <pre className="mt-1.5 overflow-x-auto rounded border border-zinc-800 bg-zinc-900/90 p-2 font-mono text-[11px] text-zinc-300">
                      {JSON.stringify(item.metadata, null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>

      {hasMore && onLoadMore && (
        <div className="flex justify-center pt-1">
          <Button variant="outline" size="sm" onClick={onLoadMore} disabled={isLoadingMore}>
            {isLoadingMore ? 'Loading history...' : 'Load older events'}
          </Button>
        </div>
      )}
    </div>
  );
}
