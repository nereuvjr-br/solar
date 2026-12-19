# ─── Stage 1: dependências ───────────────────────────────────────────────────
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
# package-lock.json não é versionado; usa npm ci apenas quando ele existir
RUN if [ -f package-lock.json ]; then npm ci; else npm install --no-audit --no-fund; fi

# ─── Stage 2: build ───────────────────────────────────────────────────────────
FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Todas as variáveis abaixo são injetadas em BUILD TIME (next.config.ts é avaliado durante o build)
ARG PYTHON_API_URL=http://api:8000
ARG NEXT_PUBLIC_WS_URL=ws://localhost:8765/ws/dashboard
ARG NEXT_PUBLIC_USE_MOCK=false

ENV PYTHON_API_URL=$PYTHON_API_URL
ENV NEXT_PUBLIC_WS_URL=$NEXT_PUBLIC_WS_URL
ENV NEXT_PUBLIC_USE_MOCK=$NEXT_PUBLIC_USE_MOCK
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

# ─── Stage 3: runtime mínimo ─────────────────────────────────────────────────
FROM node:20-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Usuário não-root
RUN addgroup --system --gid 1001 nodejs \
 && adduser  --system --uid 1001 nextjs

COPY --from=builder /app/public           ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static     ./.next/static

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

CMD ["node", "server.js"]
