# syntax=docker/dockerfile:1.7

ARG NODE_VERSION=26.13.1
ARG ALPINE_VERSION=3.24

FROM node:${NODE_VERSION}-alpine${ALPINE_VERSION} AS build

ARG PNPM_VERSION=11.15.1

RUN apk upgrade --no-cache \
    && apk add --no-cache bash

WORKDIR /app
COPY . .
RUN npm install --global pnpm@${PNPM_VERSION}
RUN pnpm install --frozen-lockfile
RUN pnpm run test:dependency-compat
RUN pnpm run lint
RUN pnpm run build
RUN pnpm prune --prod
RUN node node_modules/prisma/build/index.js generate \
    && node node_modules/prisma/build/index.js generate --schema=prisma/challenge-schema.prisma \
    && node node_modules/prisma/build/index.js generate --schema=prisma/resource-schema.prisma \
    && node node_modules/prisma/build/index.js generate --schema=prisma/member-schema.prisma

FROM alpine:${ALPINE_VERSION} AS runtime

ARG NODE_VERSION
RUN apk upgrade --no-cache \
    && apk add --no-cache 'sqlite-libs>=3.54.1-r0' 'libcrypto3>=3.5.9-r1' 'libssl3>=3.5.9-r1' bash 'nodejs-current~26.13.1' "zlib>=1.4-r0" \
    && test "$(node -p 'process.versions.node')" = "${NODE_VERSION}" \
    && addgroup -S app \
    && adduser -S -D -H -u 10001 -G app app

ARG SEED_DATA_ARG=""
ENV SEED_DATA=$SEED_DATA_ARG
ENV PRISMA_CLI_BINARY_TARGETS=linux-musl-openssl-3.0.x

WORKDIR /app
COPY --chown=app:app --from=build /app/dist ./dist
COPY --chown=app:app --from=build /app/node_modules ./node_modules
COPY --chown=app:app --from=build /app/prisma ./prisma
COPY --chown=app:app --from=build /app/prisma.config.ts ./prisma.config.ts
COPY --chown=app:app --from=build /app/package.json ./package.json
COPY --chown=app:app --from=build /app/appStartUp.sh ./appStartUp.sh
RUN chmod +x appStartUp.sh
# Public RDS roots for verified PostgreSQL connections.
ADD --checksum=sha256:b1711d12bae51838581281e23b6cb97b1074016873b4dafc80ed14002462dd77 --chmod=0444 \
    https://truststore.pki.rds.amazonaws.com/us-east-1/us-east-1-bundle.pem /etc/ssl/certs/rds-us-east-1.pem

USER app
HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD ["node", "-e", "const r=require('node:http').get('http://127.0.0.1:3000/v6/reviews/healthcheck',r=>{r.resume();process.exit(r.statusCode>=200&&r.statusCode<300?0:1)});r.setTimeout(4000,()=>{r.destroy();process.exit(1)});r.on('error',()=>process.exit(1))"]
CMD ["./appStartUp.sh"]
