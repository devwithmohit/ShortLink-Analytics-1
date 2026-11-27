# ==========================================
# STAGE 1: Build & Bundle
# ==========================================
FROM node:24-alpine AS builder

WORKDIR /app

# Install build dependencies reliably without audit/fund bottlenecks or lockfile strictness
COPY package*.json ./
RUN npm install --no-audit --no-fund

# Copy all source files
COPY . .

# Compile Vite client assets and esbuild server bundle to dist/
RUN npm run build

# ==========================================
# STAGE 2: Production Minimal Runtime
# ==========================================
FROM node:24-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production

# Install production-only dependencies reliably without lockfile strictness crashes
COPY package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

# Copy compiled artifacts from builder stage
COPY --chown=node:node --from=builder /app/dist ./dist
COPY --chown=node:node --from=builder /app/metadata.json ./metadata.json

# Copy geoip-lite lookup database from builder stage to ensure offline availability
COPY --chown=node:node --from=builder /app/node_modules/geoip-lite/data ./node_modules/geoip-lite/data

# Security: Run as unprivileged non-root user
USER node

EXPOSE 3000

# Health check to ensure the container is responsive using dynamic port fallback
HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:${PORT:-3000}/health || exit 1

# Start the optimized bundled CommonJS server
CMD ["node", "dist/server.cjs"]
