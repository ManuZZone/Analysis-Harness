FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 git ripgrep
WORKDIR /workspace
CMD ["sleep", "infinity"]
