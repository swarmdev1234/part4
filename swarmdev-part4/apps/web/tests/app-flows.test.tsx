import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/app/App';
import { apiClient, ApiClientError } from '@/lib/api-client';
import { useUiStore } from '@/lib/store';
import type {
  AgentExecutionSummary,
  DashboardSummary,
  RepositoryItem,
  SessionInfoResponse,
} from '@swarmdev/contracts';

const mockUser = {
  id: 'user_mock_octocat',
  githubId: 900001,
  githubUsername: 'octocat-demo',
  displayName: 'Octocat Demo',
  avatarUrl: '',
  email: 'octocat@swarmdev.local',
};

const mockRepo: RepositoryItem = {
  id: 'repo_mock_api',
  githubRepositoryId: 1001,
  owner: 'mock-org',
  name: 'api-gateway',
  fullName: 'mock-org/api-gateway',
  defaultBranch: 'main',
  primaryLanguage: 'TypeScript',
  installationId: 777,
  private: true,
  connected: true,
  projectId: 'proj_1',
};

const mockExecution: AgentExecutionSummary = {
  agentId: 'agent_1',
  executionId: 'exec_1',
  projectId: 'proj_1',
  repositoryId: 'repo_mock_api',
  repositoryFullName: 'mock-org/api-gateway',
  taskTitle: 'Fix authentication timeout bug',
  taskDescription: 'Investigate and fix timeout in session verification.',
  branchName: 'swarmdev/agent_1',
  currentStatus: 'COMPLETED',
  progress: 100,
  latestMessage: 'Pull Request #88 opened successfully',
  latestSeverity: 'info',
  pullRequestUrl: 'https://github.com/mock-org/api-gateway/pull/88',
  pullRequestNumber: 88,
  createdAt: '2026-01-01T00:00:00.000Z',
  startedAt: '2026-01-01T00:00:05.000Z',
  completedAt: '2026-01-01T00:01:05.000Z',
  updatedAt: '2026-01-01T00:01:05.000Z',
  durationMs: 60000,
};

function renderWithRoute(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppRoutes />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('SwarmDev Frontend Feature & UI Flow Tests', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useUiStore.setState({
      csrfToken: null,
      autoScrollLogs: true,
      mobileNavOpen: false,
    });
  });

  it('shows GitHub OAuth-only login page when unauthenticated and renders mock indicator', async () => {
    vi.spyOn(apiClient, 'getSession').mockResolvedValue({
      authenticated: false,
      mockMode: true,
      csrfToken: null,
      user: null,
    } satisfies SessionInfoResponse);

    renderWithRoute('/login');

    expect(await screen.findByText(/Continue with Mock GitHub/i)).toBeInTheDocument();
    expect(screen.getByText(/Mock OAuth Mode/i)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/password/i)).not.toBeInTheDocument();
  });

  it('renders Dashboard empty states truthfully without fabricated analytics', async () => {
    vi.spyOn(apiClient, 'getSession').mockResolvedValue({
      authenticated: true,
      mockMode: false,
      csrfToken: 'csrf_123',
      user: mockUser,
    });

    const emptyDashboard: DashboardSummary = {
      stats: {
        totalTasks: 0,
        activeExecutions: 0,
        completedTasks: 0,
        failedTasks: 0,
        successRatePercent: null,
      },
      recentExecutions: [],
      repositories: [],
      recentPullRequests: [],
      recentActivity: [],
      installationStatus: {
        installed: false,
        appName: 'SwarmDev GitHub App',
        appSlug: 'swarmdev-app',
        installUrl: 'https://github.com/apps/swarmdev-app/installations/new',
        isMockMode: false,
      },
    };
    vi.spyOn(apiClient, 'getDashboard').mockResolvedValue(emptyDashboard);

    renderWithRoute('/');

    expect((await screen.findAllByText(/Create New Task/i)).length).toBeGreaterThanOrEqual(1);
    expect(await screen.findByText(/No agent executions yet/i)).toBeInTheDocument();
    expect(screen.getByText(/Insufficient data/i)).toBeInTheDocument();
  });

  it('renders Repositories search, installation missing banner, and task launch link', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getSession').mockResolvedValue({
      authenticated: true,
      mockMode: false,
      csrfToken: 'csrf_123',
      user: mockUser,
    });
    vi.spyOn(apiClient, 'listRepositories').mockResolvedValue({
      repositories: [
        mockRepo,
        {
          ...mockRepo,
          id: 'repo_2',
          name: 'billing-worker',
          fullName: 'mock-org/billing-worker',
          connected: false,
        },
      ],
      installationStatus: {
        installed: false,
        appName: 'SwarmDev GitHub App',
        appSlug: 'swarmdev-app',
        installUrl: 'https://github.com/apps/swarmdev-app/installations/new',
        isMockMode: false,
      },
    });

    renderWithRoute('/repositories');

    expect(await screen.findByText('api-gateway')).toBeInTheDocument();
    expect(screen.getByText('billing-worker')).toBeInTheDocument();
    expect(screen.getByText(/SwarmDev GitHub App Not Installed/i)).toBeInTheDocument();

    const searchBox = screen.getByLabelText(/Search repositories/i);
    await user.type(searchBox, 'gateway');
    expect(screen.getByText('api-gateway')).toBeInTheDocument();
    expect(screen.queryByText('billing-worker')).not.toBeInTheDocument();
  });

  it('validates New Task form inputs and navigates cleanly on successful submission', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getSession').mockResolvedValue({
      authenticated: true,
      mockMode: true,
      csrfToken: 'csrf_123',
      user: mockUser,
    });
    vi.spyOn(apiClient, 'listRepositories').mockResolvedValue({
      repositories: [mockRepo],
      installationStatus: {
        installed: true,
        appName: 'SwarmDev Mock',
        appSlug: 'swarmdev-mock',
        installUrl: 'https://github.com/apps/swarmdev-app/installations/new',
        isMockMode: true,
      },
    });

    const createTaskSpy = vi.spyOn(apiClient, 'createTask').mockResolvedValue({
      task: {
        taskId: 'task_1',
        agentId: 'agent_1',
        executionId: 'exec_1',
        projectId: 'proj_1',
        repositoryId: 'repo_mock_api',
        repositoryFullName: 'mock-org/api-gateway',
        title: 'Fix authentication timeout bug',
        description: 'Investigate and fix timeout in session verification.',
        taskType: 'PROMPT',
        baseBranch: 'main',
        targetBranch: 'swarmdev/agent_1',
        status: 'QUEUED',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    });

    vi.spyOn(apiClient, 'getAgent').mockResolvedValue({ agent: mockExecution });
    vi.spyOn(apiClient, 'getAgentEvents').mockResolvedValue({
      agentId: 'agent_1',
      events: [],
      pagination: { page: 1, limit: 100, total: 0, totalPages: 0 },
    });
    vi.spyOn(apiClient, 'getAgentLogs').mockResolvedValue({
      agentId: 'agent_1',
      logs: [],
      pagination: { page: 1, limit: 200, total: 0, totalPages: 0 },
    });
    vi.spyOn(apiClient, 'getAgentTimeline').mockResolvedValue({
      agentId: 'agent_1',
      currentStatus: 'COMPLETED',
      timeline: [],
    });

    renderWithRoute('/tasks/new');

    await screen.findByText('mock-org/api-gateway (main)');
    // Submit empty form triggers validation error
    await user.click(screen.getByRole('button', { name: /Submit & Launch Agent/i }));
    expect(await screen.findByText(/Task title must be at least 3 characters/i)).toBeInTheDocument();
    expect(createTaskSpy).not.toHaveBeenCalled();

    // Fill valid fields
    await user.type(screen.getByLabelText(/Task Title/i), 'Fix authentication timeout bug');
    await user.type(
      screen.getByLabelText(/Task Description/i),
      'Investigate the authentication timeout issue and add tests.'
    );
    await user.click(screen.getByRole('button', { name: /Submit & Launch Agent/i }));

    await waitFor(() => expect(createTaskSpy).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Execution Overview')).toBeInTheDocument();
  });

  it('renders Execution Details with timeline, log filtering, pause toggle, PR link, and error handling', async () => {
    const user = userEvent.setup();
    vi.spyOn(apiClient, 'getSession').mockResolvedValue({
      authenticated: true,
      mockMode: true,
      csrfToken: 'csrf_123',
      user: mockUser,
    });
    vi.spyOn(apiClient, 'getAgent').mockResolvedValue({ agent: mockExecution });
    vi.spyOn(apiClient, 'getAgentEvents').mockResolvedValue({
      agentId: 'agent_1',
      events: [
        {
          eventId: 'evt_1',
          eventType: 'AGENT_CREATED',
          agentId: 'agent_1',
          source: 'aol',
          severity: 'info',
          message: 'Task queued',
          eventTimestamp: '2026-01-01T00:00:00.000Z',
          metadata: {},
        },
        {
          eventId: 'evt_2',
          eventType: 'PULL_REQUEST_CREATED',
          agentId: 'agent_1',
          source: 'agent-worker',
          severity: 'info',
          message: 'Opened Pull Request #88',
          eventTimestamp: '2026-01-01T00:01:00.000Z',
          metadata: { pullRequestNumber: 88 },
        },
      ],
      pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
    });
    vi.spyOn(apiClient, 'getAgentLogs').mockResolvedValue({
      agentId: 'agent_1',
      logs: [
        {
          eventId: 'log_1',
          timestamp: '2026-01-01T00:00:20.000Z',
          severity: 'info',
          source: 'agent-worker',
          eventType: 'AGENT_LOG',
          stream: 'stdout',
          message: 'Running unit test suite',
          metadata: {},
        },
        {
          eventId: 'log_2',
          timestamp: '2026-01-01T00:00:25.000Z',
          severity: 'warn',
          source: 'agent-worker',
          eventType: 'AGENT_WARNING',
          stream: 'stderr',
          message: 'Retrying transient npm cache read',
          metadata: { attempt: 2 },
        },
      ],
      pagination: { page: 1, limit: 200, total: 2, totalPages: 1 },
    });
    vi.spyOn(apiClient, 'getAgentTimeline').mockResolvedValue({
      agentId: 'agent_1',
      currentStatus: 'COMPLETED',
      timeline: [
        {
          eventId: 'evt_1',
          eventType: 'AGENT_CREATED',
          title: 'AGENT CREATED',
          message: 'Task queued',
          source: 'aol',
          severity: 'info',
          timestamp: '2026-01-01T00:00:00.000Z',
          metadata: {},
        },
      ],
    });

    renderWithRoute('/executions/agent_1');

    expect(
      await screen.findByRole('heading', { name: 'Fix authentication timeout bug' })
    ).toBeInTheDocument();
    expect(screen.getByText(/Open PR #88/i)).toBeInTheDocument();
    expect(screen.getByText('Running unit test suite')).toBeInTheDocument();

    // Filter logs to warn only
    await user.selectOptions(screen.getByLabelText(/Filter log severity/i), 'warn');
    expect(screen.queryByText('Running unit test suite')).not.toBeInTheDocument();
    expect(screen.getByText('Retrying transient npm cache read')).toBeInTheDocument();

    // Toggle pause
    await user.click(screen.getByRole('button', { name: /Pause live updates/i }));
    expect(screen.getByText('Stream Paused')).toBeInTheDocument();
  });

  it('displays clear error state when execution cannot be loaded', async () => {
    vi.spyOn(apiClient, 'getSession').mockResolvedValue({
      authenticated: true,
      mockMode: true,
      csrfToken: 'csrf_123',
      user: mockUser,
    });
    vi.spyOn(apiClient, 'getAgent').mockRejectedValue(
      new ApiClientError('Execution not found', 404, 'RESOURCE_NOT_FOUND')
    );

    renderWithRoute('/executions/missing_agent');
    expect(await screen.findByText(/Unable to load agent execution/i)).toBeInTheDocument();
    expect(screen.getByText('Execution not found')).toBeInTheDocument();
  });
});
