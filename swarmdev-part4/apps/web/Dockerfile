FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/package.json
COPY apps/bff/package.json apps/bff/package.json
COPY apps/web/package.json apps/web/package.json

RUN npm install --workspaces --include-workspace-root=false --ignore-scripts

COPY packages/contracts packages/contracts
COPY apps/web apps/web

RUN npm run build --workspace=@swarmdev/contracts && npm run build --workspace=@swarmdev/web

FROM nginx:1.27-alpine AS runner
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /app/apps/web/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
