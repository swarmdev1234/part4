import { useEffect } from 'react';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { apiClient } from '@/lib/api-client';
import { useUiStore } from '@/lib/store';
import { Layout } from './Layout';
import { LoginPage } from '@/features/auth/LoginPage';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { RepositoriesPage } from '@/features/repositories/RepositoriesPage';
import { NewTaskPage } from '@/features/tasks/NewTaskPage';
import { ExecutionsPage } from '@/features/agents/ExecutionsPage';
import { ExecutionDetailsPage } from '@/features/agents/ExecutionDetailsPage';
import { SettingsPage } from '@/features/settings/SettingsPage';

export function AppRoutes() {
  const queryClient = useQueryClient();
  const setCsrfToken = useUiStore((s) => s.setCsrfToken);

  const sessionQuery = useQuery({
    queryKey: ['session'],
    queryFn: apiClient.getSession,
    retry: false,
  });

  useEffect(() => {
    setCsrfToken(sessionQuery.data?.csrfToken ?? null);
  }, [sessionQuery.data?.csrfToken, setCsrfToken]);

  const handleLoggedOut = () => {
    setCsrfToken(null);
    queryClient.clear();
    void queryClient.invalidateQueries({ queryKey: ['session'] });
  };

  if (sessionQuery.isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 text-sm text-zinc-400">
        Checking SwarmDev session...
      </div>
    );
  }

  const session = sessionQuery.data;
  const isAuthenticated = Boolean(session?.authenticated && session.user);

  return (
    <Routes>
      <Route
        path="/login"
        element={
          isAuthenticated ? (
            <Navigate to="/" replace />
          ) : (
            <LoginPage mockMode={Boolean(session?.mockMode)} />
          )
        }
      />
      <Route
        path="/"
        element={
          isAuthenticated && session?.user ? (
            <Layout
              user={session.user}
              mockMode={session.mockMode}
              onLoggedOut={handleLoggedOut}
            />
          ) : (
            <Navigate to="/login" replace />
          )
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="repositories" element={<RepositoriesPage />} />
        <Route path="tasks/new" element={<NewTaskPage />} />
        <Route path="executions" element={<ExecutionsPage />} />
        <Route path="executions/:agentId" element={<ExecutionDetailsPage />} />
        <Route path="settings" element={<SettingsPage onLoggedOut={handleLoggedOut} />} />
      </Route>
      <Route path="*" element={<Navigate to={isAuthenticated ? '/' : '/login'} replace />} />
    </Routes>
  );
}

const defaultQueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: false,
    },
  },
});

export function App() {
  return (
    <QueryClientProvider client={defaultQueryClient}>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
