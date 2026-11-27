# ==========================================
# STAGE 1: Build & Bundle
# ==========================================
FROM node:20-alpine AS builder

WORKDIR /app

# Install build dependencies
COPY package*.json ./
RUN npm ci

# Copy all source files
COPY . .

# Compile Vite client assets and esbuild server bundle to dist/
RUN npm run build

# ==========================================
# STAGE 2: Production Minimal Runtime
# ==========================================
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

# Install production-only dependencies
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy compiled artifacts from builder stage
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/metadata.json ./metadata.json

# Security: Run as unprivileged non-root user
USER node

EXPOSE 3000

# Health check to ensure the container is responsive
HEALTHCHECK --interval=20s --timeout=5s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://127.0.0.1:3000/health || exit 1

# Start the optimized bundled CommonJS server
CMD ["node", "dist/server.cjs"]
