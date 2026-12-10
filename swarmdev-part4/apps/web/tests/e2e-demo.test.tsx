import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '@/app/App';
import { useUiStore } from '@/lib/store';
import { buildBffApp } from '../../bff/src/app';
import { MockPlatformAdapter } from '../../bff/src/integrations/mock/mock-platform.adapter';
import { sessionStore } from '../../bff/src/shared/auth/session';

/**
 * End-to-End Demo Journey Test:
 * Drives the React SPA against a live Fastify BFF instance in Mock Mode:
 *   1. User logs in via BFF GitHub OAuth mock flow
 *   2. User inspects repositories
 *   3. User creates a new autonomous coding task
 *   4. Execution Details opens and streams live SSE events
 *   5. Timeline, live logs, PR link, and COMPLETED terminal status render end-to-end
 */
describe('SwarmDev Part 4 End-to-End User Journey', () => {
  let bffApp: Awaited<ReturnType<typeof buildBffApp>> | null = null;
  let bffBaseUrl = '';
  let mockAdapter: MockPlatformAdapter | null = null;
  let sessionCookie = '';

  const OriginalFetch = globalThis.fetch;
  const OriginalEventSource = globalThis.EventSource;

  beforeEach(async () => {
    process.env.MOCK_MODE = 'true';
    sessionStore.clearAll();
    useUiStore.setState({ csrfToken: null, autoScrollLogs: true, mobileNavOpen: false });

    mockAdapter = new MockPlatformAdapter(25);
    bffApp = await buildBffApp({
      coreAdapter: mockAdapter,
      monitoringAdapter: mockAdapter,
      oauthExchange: async () => ({
        githubId: 900001,
        githubUsername: 'octocat-demo',
        displayName: 'Octocat Demo',
        avatarUrl: 'https://avatars.githubusercontent.com/u/583231?v=4',
        email: 'octocat@swarmdev.local',
      }),
    });

    bffBaseUrl = await bffApp.listen({ port: 0, host: '127.0.0.1' });

    // Perform OAuth login cookie handshake once against real BFF
    const initRes = await OriginalFetch(`${bffBaseUrl}/api/v1/auth/github`, { redirect: 'manual' });
    const stateCookies = initRes.headers.getSetCookie?.() ?? [initRes.headers.get('set-cookie') ?? ''];
    const stateCookiePair =
      stateCookies.map((c) => c.split(';')[0]?.trim() ?? '').find((c) => c.startsWith('swarmdev_oauth_state=')) ?? '';
    const location = new URL(initRes.headers.get('location') ?? '', bffBaseUrl);
    const state = location.searchParams.get('state')!;

    const cbRes = await OriginalFetch(
      `${bffBaseUrl}/api/v1/auth/github/callback?code=e2e_demo&state=${state}`,
      {
        headers: { cookie: stateCookiePair },
        redirect: 'manual',
      }
    );
    const sidCookies = cbRes.headers.getSetCookie?.() ?? [cbRes.headers.get('set-cookie') ?? ''];
    sessionCookie =
      sidCookies.map((c) => c.split(';')[0]?.trim() ?? '').find((c) => c.startsWith('swarmdev_sid=')) ?? '';
    expect(sessionCookie).toMatch(/^swarmdev_sid=/);

    // Route browser fetch('/api/...') to real Fastify BFF with session cookie attached
    globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const target = url.startsWith('/') ? `${bffBaseUrl}${url}` : url;
      const headers = new Headers(init?.headers);
      if (sessionCookie) {
        headers.set('cookie', sessionCookie);
      }
      return OriginalFetch(target, { ...init, headers });
    };

    // Bridge EventSource to live Fastify BFF SSE endpoint over fetch ReadableStream
    class BridgedEventSource {
      public onopen: ((ev: Event) => void) | null = null;
      public onerror: ((ev: Event) => void) | null = null;
      private listeners = new Map<string, Set<EventListener>>();
      private closed = false;
      private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;

      constructor(url: string) {
        const target = url.startsWith('/') ? `${bffBaseUrl}${url}` : url;
        void this.connect(target);
      }

      addEventListener(type: string, listener: EventListener) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(listener);
      }

      removeEventListener(type: string, listener: EventListener) {
        this.listeners.get(type)?.delete(listener);
      }

      close() {
        this.closed = true;
        void this.reader?.cancel().catch(() => {});
      }

      private dispatch(type: string, data?: string) {
        const event = new MessageEvent(type, { data });
        if (type === 'open' && this.onopen) this.onopen(event);
        for (const fn of this.listeners.get(type) ?? []) {
          fn(event);
        }
      }

      private async connect(target: string) {
        try {
          const res = await OriginalFetch(target, {
            headers: sessionCookie ? { cookie: sessionCookie } : {},
          });
          if (!res.ok || !res.body) {
            this.onerror?.(new Event('error'));
            return;
          }
          this.dispatch('open');

          const reader = res.body.getReader();
          this.reader = reader;
          const decoder = new TextDecoder();
          let buffer = '';

          while (!this.closed) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split('\n\n');
            buffer = blocks.pop() ?? '';

            for (const block of blocks) {
              if (!block.trim() || block.startsWith(':')) continue;
              let eventName = 'message';
              let data = '';
              for (const line of block.split('\n')) {
                if (line.startsWith('event:')) eventName = line.slice(6).trim();
                if (line.startsWith('data:')) data += line.slice(5).trim();
              }
              if (data) this.dispatch(eventName, data);
            }
          }
        } catch (err) {
          if (!this.closed) {
            console.error('BridgedEventSource connect error:', err);
          }
        }
      }
    }

    vi.stubGlobal('EventSource', BridgedEventSource);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    globalThis.fetch = OriginalFetch;
    globalThis.EventSource = OriginalEventSource;
    sessionStore.clearAll();
    mockAdapter?.dispose();
    if (bffApp) await bffApp.close();
  });

  it('walks through dashboard -> repositories -> create task -> live SSE updates -> PR -> COMPLETED', async () => {
    const user = userEvent.setup();
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </QueryClientProvider>
    );

    // 1. Dashboard renders signed-in GitHub user and seeded stats from real BFF
    expect(await screen.findByText(/octocat-demo/i)).toBeInTheDocument();
    expect((await screen.findAllByText(/Create New Task/i)).length).toBeGreaterThanOrEqual(1);

    // 2. Navigate to Repositories via sidebar
    await user.click(screen.getByRole('link', { name: 'Repositories' }));
    expect(await screen.findByText('auth-gateway')).toBeInTheDocument();

    // 3. Click Create Task from repository row
    const createLinks = await screen.findAllByRole('link', { name: /New Task/i });
    await user.click(createLinks[createLinks.length - 1]!);

    // 4. Submit coding task through real BFF /api/v1/tasks (with CSRF token synced into Zustand)
    await user.type(await screen.findByLabelText(/Task Title/i), 'Add distributed trace correlation ID');
    await user.type(
      screen.getByLabelText(/Task Description/i),
      'Propagate X-Correlation-Id header through gateway middleware and add regression tests.'
    );
    await user.click(screen.getByRole('button', { name: /Submit & Launch Agent/i }));

    // 5. Execution Details loads and receives live SSE updates through to Pull Request & COMPLETED
    expect(
      await screen.findByText('Add distributed trace correlation ID', {}, { timeout: 4000 })
    ).toBeInTheDocument();

    await waitFor(
      () => {
        expect(screen.getByText('COMPLETED')).toBeInTheDocument();
        expect(screen.getByText(/Open PR #92/i)).toBeInTheDocument();
        expect(
          screen.getAllByText(/Analyzed source files and implemented requested changes/i).length
        ).toBeGreaterThanOrEqual(2);
      },
      { timeout: 5000 }
    );
  });
});
