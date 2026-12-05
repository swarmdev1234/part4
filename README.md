# SwarmDev Monorepo

Combined monorepo for the **SwarmDev** Autonomous Software Engineering Platform, uniting both repositories with full Git history preserved.

## Repository Structure

```text
.
├── core-backend/           # Part 1: swarmdev-core (Core Backend, GitHub App Integration & BullMQ Command Dispatcher)
├── agent-orchestration/    # Part 2: @swarmdev/aol (Agent Orchestration Layer & Kubernetes Job Provisioning)
│   └── agent/              # @swarmdev/agent-worker (Isolated Containerized Agent Worker)
├── README.md
└── .gitignore
```

## Components

### 1. `core-backend/` (`swarmdev-core`)
- **Role:** Core Backend, GitHub App integration, webhooks, project/user/agent state management, and BullMQ command dispatcher.
- **Tech Stack:** TypeScript, Fastify, MongoDB, BullMQ / Redis, Octokit, Zod, Vitest.
- **Documentation:** See [`core-backend/README.md`](./core-backend/README.md) and [`core-backend/INTEGRATION.md`](./core-backend/INTEGRATION.md).

### 2. `agent-orchestration/` (`@swarmdev/aol` & `@swarmdev/agent-worker`)
- **Role:** Agent Orchestration Layer (AOL), execution admission control, Kubernetes job provisioning, monitoring, and the containerized agent worker in `agent-orchestration/agent/`.
- **Tech Stack:** TypeScript, Fastify, BullMQ / Redis, Kubernetes Client, Octokit, Pino, Zod, Vitest.
- **Documentation:** See [`agent-orchestration/README.md`](./agent-orchestration/README.md), [`agent-orchestration/INTEGRATION.md`](./agent-orchestration/INTEGRATION.md), and [`agent-orchestration/SECURITY.md`](./agent-orchestration/SECURITY.md).

## Getting Started

Install dependencies, build, and run tests in each service directory:

```bash
# Core Backend
cd core-backend
npm install
npm run build
npm test

# Agent Orchestration Layer & Agent Worker
cd ../agent-orchestration
npm install
npm run build
npm test

cd agent
npm install
npm run build
npm test
```
