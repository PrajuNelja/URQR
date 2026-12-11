FROM node:22-alpine AS build
WORKDIR /workspace

ARG VITE_API_BASE_URL=/api/v1
ARG VITE_CENTRIFUGO_WS_URL=wss://admin.neljatech.in/connection/websocket
ARG VITE_CUSTOMER_WEB_ORIGIN=https://order.neljatech.in
ARG VITE_ENABLE_MOCKS=false
ARG VITE_SENTRY_DSN=

ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_CENTRIFUGO_WS_URL=$VITE_CENTRIFUGO_WS_URL
ENV VITE_CUSTOMER_WEB_ORIGIN=$VITE_CUSTOMER_WEB_ORIGIN
ENV VITE_ENABLE_MOCKS=$VITE_ENABLE_MOCKS
ENV VITE_SENTRY_DSN=$VITE_SENTRY_DSN
ENV RAYON_NUM_THREADS=1

RUN corepack enable && corepack prepare pnpm@10.21.0 --activate

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/types/package.json ./packages/types/package.json
COPY apps/admin-web/package.json ./apps/admin-web/package.json
COPY apps/customer-web/package.json ./apps/customer-web/package.json
COPY manager-pos/package.json ./manager-pos/package.json

RUN pnpm install --frozen-lockfile --filter admin-web... --ignore-scripts
COPY packages/types/tsconfig.json ./packages/types/tsconfig.json
COPY packages/types/ZodSchema ./packages/types/ZodSchema
COPY apps/admin-web/index.html apps/admin-web/eslint.config.js apps/admin-web/vite.config.ts ./apps/admin-web/
COPY apps/admin-web/tsconfig.json apps/admin-web/tsconfig.app.json apps/admin-web/tsconfig.node.json ./apps/admin-web/
COPY apps/admin-web/src ./apps/admin-web/src
COPY apps/admin-web/public ./apps/admin-web/public
RUN pnpm --filter admin-web build

FROM nginx:1.27-alpine
COPY apps/admin-web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/admin-web/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
