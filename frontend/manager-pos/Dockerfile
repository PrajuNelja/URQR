FROM node:22-alpine AS build
WORKDIR /workspace

ARG VITE_API_BASE_URL=/api/v1
ARG VITE_CENTRIFUGO_WS_URL=wss://pos.neljatech.in/connection/websocket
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

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json ./
COPY packages/types/package.json ./packages/types/package.json
COPY apps/admin-web/package.json ./apps/admin-web/package.json
COPY apps/customer-web/package.json ./apps/customer-web/package.json
COPY manager-pos/package.json ./manager-pos/package.json

RUN pnpm install --frozen-lockfile --filter manager-pos... --filter urqr-frontend --ignore-scripts
COPY packages/types/tsconfig.json ./packages/types/tsconfig.json
COPY packages/types/ZodSchema ./packages/types/ZodSchema
COPY manager-pos/index.html manager-pos/eslint.config.js manager-pos/vite.config.ts ./manager-pos/
COPY manager-pos/tsconfig.json manager-pos/tsconfig.app.json manager-pos/tsconfig.node.json ./manager-pos/
COPY manager-pos/src-tauri/tauri.conf.json ./manager-pos/src-tauri/tauri.conf.json
COPY manager-pos/src ./manager-pos/src
COPY manager-pos/public ./manager-pos/public
RUN pnpm --filter manager-pos build

FROM nginx:1.27-alpine
COPY manager-pos/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/manager-pos/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
