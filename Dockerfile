# syntax=docker/dockerfile:1

# -----------------------------------------------------------------------------
# Étape 1 : deps — Installation reproductible des dépendances
# -----------------------------------------------------------------------------
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat
WORKDIR /app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
  NODE_OPTIONS="--dns-result-order=ipv4first" \
  npm ci --maxsockets=2 --fetch-retries=8 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 --fetch-timeout=600000

# -----------------------------------------------------------------------------
# Étape 2 : builder — Build Next.js (App Router) avec variables publiques uniquement
# -----------------------------------------------------------------------------
FROM node:22-alpine AS builder
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Variables publiques uniquement : inlinées dans le bundle lors de `npm run build`.
# SÉCURITÉ : Ne jamais déclarer d'ARG ni d'ENV pour des secrets (ex: SUPABASE_SERVICE_ROLE_KEY).
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SITE_URL

ENV NEXT_PUBLIC_SUPABASE_URL=${NEXT_PUBLIC_SUPABASE_URL}
ENV NEXT_PUBLIC_SUPABASE_ANON_KEY=${NEXT_PUBLIC_SUPABASE_ANON_KEY}
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

# -----------------------------------------------------------------------------
# Étape 3 : seed — Image autonome pour le provisionnement (`npm run db:seed:users`)
# -----------------------------------------------------------------------------
FROM node:22-alpine AS seed
WORKDIR /app

ENV NODE_ENV=production
ENV CFC_SEED_TARGET=local
ENV SEED_TARGET=local
ENV npm_config_cache=/tmp/.npm
ENV npm_config_update_notifier=false

COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY scripts ./scripts
COPY src/domain ./src/domain

USER node

CMD ["npm", "run", "db:seed:users"]

# -----------------------------------------------------------------------------
# Étape 4 : runner — Image de production minimale, sans secrets et non-root
# -----------------------------------------------------------------------------
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 nextjs

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
