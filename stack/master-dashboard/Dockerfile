# ── Build stage ───────────────────────────────────────────────
FROM node:24.23.0-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54 AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
RUN npm run build

# ── Runtime stage ─────────────────────────────────────────────
FROM node:24.23.0-alpine@sha256:c20202e30389495313c0525dea9595a486ff2b09dda6bdf40bf95706e2498a54

WORKDIR /app

RUN addgroup -S openclaw && adduser -S openclaw -G openclaw \
    && chown openclaw:openclaw /app

# Set ownership as the files are copied to avoid a second layer of app files.
COPY --from=builder --chown=openclaw:openclaw /app/.next/standalone ./
COPY --from=builder --chown=openclaw:openclaw /app/.next/static ./.next/static
COPY --from=builder --chown=openclaw:openclaw /app/public ./public

USER openclaw

ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV NEXT_TELEMETRY_DISABLED=1

HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/healthz || exit 1

EXPOSE 3000
CMD ["node", "server.js"]
