FROM node:26-bookworm-slim@sha256:4a5807762790d6e489c993634938788d597859e636be4c5219f4f3690119ba2f AS build

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .
RUN npm ci --workspace=@netball-trials/api --workspace=@netball-trials/types --include-workspace-root
RUN npm exec --workspace=@netball-trials/api -- prisma generate
RUN npm run build --workspace=@netball-trials/api

# Migration jobs retain the Prisma CLI and run one migration command per manual promotion.
FROM build AS api-migrate
ENV NODE_ENV=production
CMD ["npm", "exec", "--workspace=@netball-trials/api", "--", "prisma", "migrate", "deploy"]

# The long-running API image keeps only production dependencies.
FROM build AS api-runtime
# Prisma's optional peer reintroduces the CLI; the runtime only needs its generated client.
RUN npm prune --omit=dev \
  && npm uninstall --no-save --workspace=@netball-trials/api prisma \
  && test ! -e node_modules/.bin/prisma
ENV NODE_ENV=production
WORKDIR /app
EXPOSE 3000
USER node
# Not `npm run start`: npm does not pass SIGTERM on, so in-flight work would never drain.
CMD ["sh", "-c", "cd apps/api && exec node --import tsx src/index.ts"]
