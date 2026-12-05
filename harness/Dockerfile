FROM docker:28-cli AS dockercli
FROM oven/bun:1.4.4-debian@sha256:93d5032fe06d163427822dc1598f420363759bb18155c9cc90eb1be05a64a19e AS omp
WORKDIR /opt/omp
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts

FROM node:22-bookworm-slim
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=omp /usr/local/bin/bun /usr/local/bin/bun
COPY --from=omp /opt/omp /opt/omp
WORKDIR /service
COPY agent-service.mjs turn-result.mjs docker.mjs omp-rpc.mjs terminal.mjs workspace.mjs workspace-ops.mjs image-mime.mjs AGENTS.md ./
CMD ["node", "/service/agent-service.mjs"]
