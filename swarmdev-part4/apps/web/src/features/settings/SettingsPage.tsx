import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, FolderGit2, LogOut, Save, Shield } from 'lucide-react';
import { apiClient } from '@/lib/api-client';
import { useUiStore } from '@/lib/store';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';

export function SettingsPage({ onLoggedOut }: { onLoggedOut: () => void }) {
  const queryClient = useQueryClient();
  const { setAutoScrollLogs, setCsrfToken } = useUiStore();

  const { data, isLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: apiClient.getSettings,
  });

  const [autoScroll, setAutoScroll] = useState(true);
  const [defaultBaseBranch, setDefaultBaseBranch] = useState('main');
  const [compactTables, setCompactTables] = useState(false);

  useEffect(() => {
    if (data?.preferences) {
      setAutoScroll(data.preferences.autoScrollLogs);
      setDefaultBaseBranch(data.preferences.defaultBaseBranch);
      setCompactTables(data.preferences.compactTables);
    }
  }, [data?.preferences]);

  const saveMutation = useMutation({
    mutationFn: () =>
      apiClient.updateSettings({
        autoScrollLogs: autoScroll,
        defaultBaseBranch: defaultBaseBranch.trim() || 'main',
        compactTables,
      }),
    onSuccess: (res) => {
      setAutoScrollLogs(res.preferences.autoScrollLogs);
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
  });

  const handleLogout = async () => {
    await apiClient.logout();
    setCsrfToken(null);
    onLoggedOut();
  };

  if (isLoading || !data) {
    return <div className="h-48 animate-pulse rounded-lg border border-zinc-800 bg-zinc-900/60" />;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-xs text-zinc-400">
          GitHub OAuth identity, GitHub App authorization, and console preferences.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>GitHub Account</CardTitle>
          <CardDescription>Authenticated via GitHub OAuth (HTTP-only session cookie)</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {data.user.avatarUrl && (
              <img
                src={data.user.avatarUrl}
                alt={data.user.githubUsername}
                className="h-10 w-10 rounded-full border border-zinc-700"
              />
            )}
            <div>
              <div className="text-sm font-medium text-zinc-100">{data.user.displayName}</div>
              <div className="text-xs text-zinc-400">
                @{data.user.githubUsername} • GitHub ID {data.user.githubId}
              </div>
              {data.user.email && (
                <div className="text-xs text-zinc-500">{data.user.email}</div>
              )}
            </div>
          </div>
          <Button variant="destructive" size="sm" onClick={() => void handleLogout()}>
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>SwarmDev GitHub App</CardTitle>
              <CardDescription>
                Separate from OAuth login — authorizes SwarmDev to clone code and open PRs.
              </CardDescription>
            </div>
            <Badge variant={data.installationStatus.installed ? 'success' : 'warning'}>
              {data.installationStatus.installed ? 'Connected' : 'Not Installed'}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-zinc-800 bg-zinc-950/60 p-3 text-xs">
            <div className="flex items-center gap-2 text-zinc-300">
              <Shield className="h-4 w-4 text-sky-400" />
              <span>App: {data.installationStatus.appName}</span>
            </div>
            <a
              href={data.installationStatus.installUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-sky-400 hover:underline"
            >
              {data.installationStatus.installed ? 'Configure Repositories' : 'Install GitHub App'}
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          <div>
            <div className="mb-2 text-xs font-medium text-zinc-300">
              Connected Repositories ({data.connectedRepositories.length})
            </div>
            {data.connectedRepositories.length === 0 ? (
              <p className="text-xs text-zinc-500">No repositories connected yet.</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.connectedRepositories.map((repo) => (
                  <li
                    key={repo.id}
                    className="flex items-center justify-between rounded border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs"
                  >
                    <span className="flex items-center gap-2 truncate text-zinc-200">
                      <FolderGit2 className="h-3.5 w-3.5 text-zinc-500" />
                      {repo.fullName}
                    </span>
                    <Badge variant="muted">{repo.defaultBranch}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Application Preferences</CardTitle>
          <CardDescription>Stored in your server-side BFF session</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <label className="flex items-center gap-2.5 text-xs text-zinc-200">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
            Auto-scroll live log viewer by default
          </label>

          <label className="flex items-center gap-2.5 text-xs text-zinc-200">
            <input
              type="checkbox"
              checked={compactTables}
              onChange={(e) => setCompactTables(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-700 bg-zinc-950"
            />
            Use compact row spacing in execution tables
          </label>

          <div className="max-w-xs">
            <label htmlFor="defaultBranch" className="mb-1 block text-xs text-zinc-300">
              Default Base Branch
            </label>
            <Input
              id="defaultBranch"
              value={defaultBaseBranch}
              onChange={(e) => setDefaultBaseBranch(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-3">
            <Button
              size="sm"
              disabled={saveMutation.isPending}
              onClick={() => saveMutation.mutate()}
            >
              <Save className="h-3.5 w-3.5" />
              Save Preferences
            </Button>
            {saveMutation.isSuccess && (
              <span className="text-xs text-emerald-400">Preferences saved</span>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
