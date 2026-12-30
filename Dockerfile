FROM node:26-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS build

RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .
RUN npm ci --workspace=@netball-trials/api --workspace=@netball-trials/types --include-workspace-root
RUN npm exec --workspace=@netball-trials/api -- prisma generate
RUN npm run build --workspace=@netball-trials/api
# Compiling TypeScript as it runs costs the API about 60 MB. Jobs are short, so they still run from source.
RUN npm run bundle --workspace=@netball-trials/api

# Migration jobs retain the Prisma CLI and run one migration command per manual promotion.
FROM build AS api-migrate
ENV NODE_ENV=production
CMD ["npm", "exec", "--workspace=@netball-trials/api", "--", "prisma", "migrate", "deploy"]

# The long-running API image keeps only production dependencies.
FROM build AS api-runtime
RUN apt-get update && apt-get upgrade -y \
  && rm -rf /var/lib/apt/lists/*
# Prisma's optional peer reintroduces the CLI; the runtime only needs its generated client.
RUN npm prune --omit=dev \
  && npm uninstall --no-save --workspace=@netball-trials/api prisma \
  && test ! -e node_modules/.bin/prisma \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production
WORKDIR /app
EXPOSE 3000
USER node
# Not `npm run start`: npm does not pass SIGTERM on, so in-flight work would never drain.
CMD ["sh", "-c", "cd apps/api && exec node dist/index.js"]
