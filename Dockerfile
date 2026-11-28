FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ENV NEXT_PUBLIC_BASE_PATH="" NEXT_TELEMETRY_DISABLED=1 WORKSPACE_SEPARATE_WORKER=true
RUN npm run build && ./node_modules/.bin/esbuild worker.js --bundle --platform=node --format=cjs --packages=external --outfile=worker.cjs

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 NEXT_PUBLIC_BASE_PATH="" WORKSPACE_SEPARATE_WORKER=true HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/LICENSE ./LICENSE
COPY --from=build /app/provision ./provision
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/worker.cjs ./worker.cjs
COPY --from=build /app/harness/AGENTS.md /app/harness/ANALYSIS-CONTRACT.md /app/harness/knowledge.mjs ./harness/
COPY --from=build /app/lib/generation-dashboard.js ./lib/generation-dashboard.js
USER node
CMD ["node","server.js"]
