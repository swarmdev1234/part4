import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Menu,
  PlusSquare,
  Settings,
  Terminal,
  X,
} from 'lucide-react';
import type { AuthenticatedUser } from '@swarmdev/contracts';
import { apiClient } from '@/lib/api-client';
import { useUiStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/repositories', label: 'Repositories', icon: FolderGit2 },
  { to: '/tasks/new', label: 'New Task', icon: PlusSquare },
  { to: '/executions', label: 'Agent Executions', icon: Activity },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Layout({
  user,
  mockMode,
  onLoggedOut,
}: {
  user: AuthenticatedUser;
  mockMode: boolean;
  onLoggedOut: () => void;
}) {
  const navigate = useNavigate();
  const { mobileNavOpen, setMobileNavOpen, setCsrfToken } = useUiStore();

  const handleLogout = async () => {
    try {
      await apiClient.logout();
    } finally {
      setCsrfToken(null);
      onLoggedOut();
      navigate('/login');
    }
  };

  const navContent = (
    <div className="flex h-full flex-col justify-between p-3">
      <div>
        <div className="mb-6 flex items-center gap-2.5 px-2 pt-1">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-sky-500/20 text-sky-400 border border-sky-500/30">
            <Terminal className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-zinc-100">SwarmDev</div>
            <div className="text-[11px] text-zinc-500">Engineering Control</div>
          </div>
        </div>

        <nav className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileNavOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm transition-colors',
                    isActive
                      ? 'bg-zinc-800/90 text-zinc-100 font-medium'
                      : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-zinc-800 pt-3">
        <div className="mb-2 flex items-center gap-2.5 px-2">
          {user.avatarUrl ? (
            <img
              src={user.avatarUrl}
              alt={user.githubUsername}
              className="h-7 w-7 rounded-full border border-zinc-700"
            />
          ) : (
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-zinc-800 text-xs font-semibold">
              {user.githubUsername.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-medium text-zinc-200">{user.displayName}</div>
            <div className="truncate text-[11px] text-zinc-500">@{user.githubUsername}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-rose-300"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {mockMode && (
        <div
          role="status"
          className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-200"
        >
          Development Mock Mode Enabled — displaying simulated GitHub OAuth, repositories, and agent lifecycles.
        </div>
      )}

      <div className="flex min-h-[calc(100vh-30px)]">
        {/* Desktop Sidebar */}
        <aside className="hidden w-60 shrink-0 border-r border-zinc-800 bg-zinc-950 md:block">
          {navContent}
        </aside>

        {/* Mobile Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 flex md:hidden">
            <div
              className="fixed inset-0 bg-black/70"
              onClick={() => setMobileNavOpen(false)}
            />
            <aside className="relative z-10 w-64 border-r border-zinc-800 bg-zinc-950">
              <div className="flex justify-end p-2">
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileNavOpen(false)}
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-800"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {navContent}
            </aside>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Mobile Header */}
          <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-2.5 md:hidden">
            <button
              type="button"
              aria-label="Open navigation"
              onClick={() => setMobileNavOpen(true)}
              className="rounded p-1.5 text-zinc-300 hover:bg-zinc-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Terminal className="h-4 w-4 text-sky-400" />
              <span>SwarmDev</span>
            </div>
            <Badge variant={mockMode ? 'warning' : 'muted'}>
              {mockMode ? 'Mock' : `@${user.githubUsername}`}
            </Badge>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
