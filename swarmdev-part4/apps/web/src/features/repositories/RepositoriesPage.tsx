import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ExternalLink,
  FolderGit2,
  GitBranch,
  Lock,
  PlusSquare,
  Search,
} from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { EmptyState } from '@/components/EmptyState';

export function RepositoriesPage() {
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [visibilityFilter, setVisibilityFilter] = useState<'all' | 'private' | 'public'>('all');

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['repositories'],
    queryFn: apiClient.listRepositories,
  });

  const filteredRepos = useMemo(() => {
    const list = data?.repositories ?? [];
    const term = search.trim().toLowerCase();
    return list.filter((repo) => {
      if (visibilityFilter === 'private' && !repo.private) return false;
      if (visibilityFilter === 'public' && repo.private) return false;
      if (!term) return true;
      return (
        repo.fullName.toLowerCase().includes(term) ||
        repo.owner.toLowerCase().includes(term) ||
        (repo.primaryLanguage ?? '').toLowerCase().includes(term)
      );
    });
  }, [data?.repositories, search, visibilityFilter]);

  if (isLoading) {
    return (
      <div className="space-y-3">
        <div className="h-8 w-52 animate-pulse rounded bg-zinc-800" />
        <div className="h-40 animate-pulse rounded-lg border border-zinc-800 bg-zinc-900/60" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-rose-500/30 bg-rose-950/20">
        <CardContent className="flex items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-2 text-sm text-rose-300">
            <AlertCircle className="h-4 w-4" />
            <span>{error instanceof Error ? error.message : 'Failed to load repositories'}</span>
          </div>
          <Button variant="secondary" size="sm" onClick={() => void refetch()}>
            Retry
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { installationStatus } = data;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Repositories</h1>
          <p className="text-xs text-zinc-400">
            Repositories authorized through your SwarmDev GitHub App installation.
          </p>
        </div>
        <a href={installationStatus.installUrl} target="_blank" rel="noreferrer">
          <Button variant="outline" size="sm">
            Manage GitHub App <ExternalLink className="h-3.5 w-3.5" />
          </Button>
        </a>
      </div>

      {!installationStatus.installed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <div>
            <div className="font-semibold">SwarmDev GitHub App Not Installed</div>
            <div className="mt-0.5 text-amber-200/80">
              Install {installationStatus.appName} on your GitHub account or organization to authorize repositories.
            </div>
          </div>
          <a href={installationStatus.installUrl} target="_blank" rel="noreferrer">
            <Button size="sm">Install GitHub App</Button>
          </a>
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[240px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-500" />
          <Input
            aria-label="Search repositories"
            placeholder="Search by owner, repository name, or language..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="w-44">
          <Select
            aria-label="Filter repository visibility"
            value={visibilityFilter}
            onChange={(e) =>
              setVisibilityFilter(e.target.value as 'all' | 'private' | 'public')
            }
          >
            <option value="all">All Repositories</option>
            <option value="private">Private Only</option>
            <option value="public">Public Only</option>
          </Select>
        </div>
      </div>

      {filteredRepos.length === 0 ? (
        <EmptyState
          icon={FolderGit2}
          title="No matching repositories"
          description={
            data.repositories.length === 0
              ? 'Connect repositories through the SwarmDev GitHub App to start dispatching tasks.'
              : 'No repositories match your current search or filter criteria.'
          }
          action={
            data.repositories.length === 0 ? (
              <a href={installationStatus.installUrl} target="_blank" rel="noreferrer">
                <Button size="sm">Install GitHub App</Button>
              </a>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {filteredRepos.map((repo) => (
            <Card key={repo.id} className="flex flex-col justify-between">
              <CardHeader>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="truncate text-sm">{repo.name}</CardTitle>
                    <CardDescription className="truncate">{repo.owner}</CardDescription>
                  </div>
                  <Badge variant={repo.connected ? 'success' : 'muted'}>
                    {repo.connected ? 'Connected' : 'Unavailable'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span className="inline-flex items-center gap-1 rounded bg-zinc-950 px-2 py-0.5 font-mono text-[11px] border border-zinc-800">
                    <GitBranch className="h-3 w-3" />
                    {repo.defaultBranch}
                  </span>
                  {repo.primaryLanguage && (
                    <Badge variant="default">{repo.primaryLanguage}</Badge>
                  )}
                  {repo.private && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                      <Lock className="h-3 w-3" /> Private
                    </span>
                  )}
                </div>

                <Button
                  size="sm"
                  className="w-full"
                  disabled={!repo.connected}
                  onClick={() => navigate(`/tasks/new?repositoryId=${encodeURIComponent(repo.id)}`)}
                >
                  <PlusSquare className="h-3.5 w-3.5" />
                  Create Task
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
