import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, ExternalLink, Loader2, Play } from 'lucide-react';
import { CreateTaskRequestSchema } from '@swarmdev/contracts';
import { apiClient, ApiClientError } from '@/lib/api-client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Select, Textarea } from '@/components/ui/input';

export function NewTaskPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialRepoId = searchParams.get('repositoryId') ?? '';

  const [repositoryId, setRepositoryId] = useState(initialRepoId);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [taskType, setTaskType] = useState<'PROMPT' | 'GITHUB_ISSUE' | 'CUSTOM'>('PROMPT');
  const [issueNumber, setIssueNumber] = useState('');
  const [targetBranch, setTargetBranch] = useState('');
  const [additionalInstructions, setAdditionalInstructions] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `task_${Date.now()}_${Math.random().toString(36).slice(2)}`
  );

  const reposQuery = useQuery({
    queryKey: ['repositories'],
    queryFn: apiClient.listRepositories,
  });

  const repositories = reposQuery.data?.repositories ?? [];
  const installationStatus = reposQuery.data?.installationStatus;

  useEffect(() => {
    if (!repositoryId && repositories.length > 0) {
      setRepositoryId(repositories[0].id);
    }
  }, [repositoryId, repositories]);

  const selectedRepo = useMemo(
    () => repositories.find((r) => r.id === repositoryId),
    [repositories, repositoryId]
  );

  const mutation = useMutation({
    mutationFn: async () => {
      const payload = {
        repositoryId,
        title: title.trim(),
        description: description.trim(),
        taskType,
        ...(issueNumber.trim() ? { issueNumber: Number(issueNumber.trim()) } : {}),
        ...(selectedRepo?.defaultBranch ? { baseBranch: selectedRepo.defaultBranch } : {}),
        ...(targetBranch.trim() ? { targetBranch: targetBranch.trim() } : {}),
        ...(additionalInstructions.trim()
          ? { additionalInstructions: additionalInstructions.trim() }
          : {}),
      };

      const parsed = CreateTaskRequestSchema.safeParse(payload);
      if (!parsed.success) {
        const errs: Record<string, string> = {};
        for (const issue of parsed.error.issues) {
          const key = String(issue.path[0] ?? 'form');
          if (!errs[key]) errs[key] = issue.message;
        }
        setFieldErrors(errs);
        throw new Error('Please fix the highlighted validation errors.');
      }

      setFieldErrors({});
      return apiClient.createTask(parsed.data, idempotencyKey);
    },
    onSuccess: (res) => {
      navigate(`/executions/${encodeURIComponent(res.task.agentId)}`);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mutation.isPending) return;
    mutation.mutate();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Create New Task</h1>
        <p className="text-xs text-zinc-400">
          Describe a coding task in natural language. SwarmDev Core dispatches an isolated agent execution to implement, test, and open a pull request.
        </p>
      </div>

      {installationStatus && !installationStatus.installed && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <span>Connect at least one repository via the SwarmDev GitHub App before creating a task.</span>
          <a
            href={installationStatus.installUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium underline"
          >
            Install GitHub App <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Task Specification</CardTitle>
          <CardDescription>
            Submitted through BFF to Core Backend for validation and queue dispatch.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} noValidate className="space-y-4">
            <div>
              <label htmlFor="repositoryId" className="mb-1.5 block text-xs font-medium text-zinc-300">
                Target Repository *
              </label>
              <Select
                id="repositoryId"
                value={repositoryId}
                onChange={(e) => setRepositoryId(e.target.value)}
                disabled={reposQuery.isLoading || repositories.length === 0}
              >
                {repositories.length === 0 ? (
                  <option value="">No repositories available</option>
                ) : (
                  repositories.map((repo) => (
                    <option key={repo.id} value={repo.id}>
                      {repo.fullName} ({repo.defaultBranch})
                    </option>
                  ))
                )}
              </Select>
              {fieldErrors.repositoryId && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.repositoryId}</p>
              )}
            </div>

            <div>
              <label htmlFor="taskTitle" className="mb-1.5 block text-xs font-medium text-zinc-300">
                Task Title *
              </label>
              <Input
                id="taskTitle"
                placeholder="Fix authentication timeout bug"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              {fieldErrors.title && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.title}</p>
              )}
            </div>

            <div>
              <label htmlFor="taskDescription" className="mb-1.5 block text-xs font-medium text-zinc-300">
                Task Description *
              </label>
              <Textarea
                id="taskDescription"
                placeholder="Investigate the authentication timeout issue in the API. Identify the root cause, implement a fix, add relevant tests, and create a pull request."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={5}
              />
              {fieldErrors.description && (
                <p className="mt-1 text-xs text-rose-400">{fieldErrors.description}</p>
              )}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="taskType" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Task Type
                </label>
                <Select
                  id="taskType"
                  value={taskType}
                  onChange={(e) =>
                    setTaskType(e.target.value as 'PROMPT' | 'GITHUB_ISSUE' | 'CUSTOM')
                  }
                >
                  <option value="PROMPT">Prompt</option>
                  <option value="GITHUB_ISSUE">GitHub Issue</option>
                  <option value="CUSTOM">Custom</option>
                </Select>
              </div>

              <div>
                <label htmlFor="issueNumber" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Issue Number (Optional)
                </label>
                <Input
                  id="issueNumber"
                  type="number"
                  min={1}
                  placeholder="42"
                  value={issueNumber}
                  onChange={(e) => setIssueNumber(e.target.value)}
                />
              </div>

              <div>
                <label htmlFor="targetBranch" className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Target Branch (Optional)
                </label>
                <Input
                  id="targetBranch"
                  placeholder="swarmdev/fix-auth-timeout"
                  value={targetBranch}
                  onChange={(e) => setTargetBranch(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="additionalInstructions"
                className="mb-1.5 block text-xs font-medium text-zinc-300"
              >
                Additional Execution Instructions (Optional)
              </label>
              <Textarea
                id="additionalInstructions"
                placeholder="Run full Vitest suite and update documentation if API behavior changes."
                value={additionalInstructions}
                onChange={(e) => setAdditionalInstructions(e.target.value)}
                className="min-h-[75px]"
              />
            </div>

            {mutation.isError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-rose-500/30 bg-rose-950/30 p-3 text-xs text-rose-300"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>
                  {mutation.error instanceof ApiClientError
                    ? mutation.error.message
                    : mutation.error instanceof Error
                      ? mutation.error.message
                      : 'Failed to create task'}
                </span>
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => navigate('/executions')}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={mutation.isPending || repositories.length === 0}>
                {mutation.isPending ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Dispatching Agent...
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    Submit & Launch Agent
                  </>
                )}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
