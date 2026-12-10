import { Github, ShieldCheck, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

export function LoginPage({ mockMode }: { mockMode: boolean }) {
  const handleContinueWithGitHub = () => {
    window.location.assign('/api/v1/auth/github?returnTo=/');
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-4 text-zinc-100">
      <div className="w-full max-w-md">
        <div className="mb-6 flex items-center justify-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/30 bg-sky-500/15 text-sky-400">
            <Terminal className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold tracking-tight">SwarmDev</h1>
            <p className="text-xs text-zinc-400">Autonomous Software Engineering Platform</p>
          </div>
        </div>

        <Card className="border-zinc-800 bg-zinc-900/70">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="text-base">Sign in to SwarmDev</CardTitle>
              {mockMode && <Badge variant="warning">Mock OAuth Mode</Badge>}
            </div>
            <CardDescription>
              GitHub OAuth is the exclusive authentication method. Repository access is authorized separately through the SwarmDev GitHub App.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Button
              type="button"
              size="lg"
              className="w-full"
              onClick={handleContinueWithGitHub}
            >
              <Github className="h-4 w-4" />
              {mockMode ? 'Continue with Mock GitHub (Demo)' : 'Continue with GitHub'}
            </Button>

            {mockMode && (
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
                Development mock mode is active. Clicking above signs into a clearly labelled demo GitHub profile without external OAuth credentials.
              </div>
            )}

            <div className="flex items-start gap-2 rounded-md border border-zinc-800 bg-zinc-950/70 p-3 text-xs text-zinc-400">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" />
              <span>
                Sessions use signed HTTP-only cookies with CSRF protection. OAuth tokens are never stored in browser storage.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
