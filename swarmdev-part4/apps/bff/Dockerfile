FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/package.json
COPY apps/bff/package.json apps/bff/package.json
COPY apps/web/package.json apps/web/package.json

RUN npm install --workspaces --include-workspace-root=false --ignore-scripts

COPY packages/contracts packages/contracts
COPY apps/bff apps/bff

RUN npm run build --workspace=@swarmdev/contracts && npm run build --workspace=@swarmdev/bff

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY package.json ./
COPY packages/contracts/package.json packages/contracts/package.json
COPY apps/bff/package.json apps/bff/package.json

RUN npm install --omit=dev --workspaces --include-workspace-root=false --ignore-scripts

COPY --from=builder /app/packages/contracts/dist packages/contracts/dist
COPY --from=builder /app/apps/bff/dist apps/bff/dist

USER node
EXPOSE 3004

CMD ["node", "apps/bff/dist/server.js"]
