# API and worker images, built from the monorepo root:
#   docker build -f docker/Dockerfile --target api .
FROM node:24-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /repo

FROM base AS build
COPY . .
# Behind a proxy that inspects TLS, pass its CA: --secret id=extra_ca,src=ca.crt
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi; \
    pnpm install --frozen-lockfile --filter api... --filter worker...
RUN pnpm --filter @ope/jobs build && pnpm --filter api build && pnpm --filter worker build
RUN pnpm --filter api deploy --prod --legacy /out/api \
 && pnpm --filter worker deploy --prod --legacy /out/worker

FROM base AS api
ENV NODE_ENV=production
COPY --from=build --chown=node:node /out/api /app
WORKDIR /app
USER node
EXPOSE 4000
CMD ["node", "--enable-source-maps", "dist/main.js"]

FROM base AS worker
ENV NODE_ENV=production HOME=/tmp
COPY --from=build --chown=node:node /out/worker /app
WORKDIR /app
USER node
CMD ["node", "--enable-source-maps", "dist/index.js"]

# LibreOffice on Ubuntu LTS (security updates for LibreOffice for five years),
# with metric-compatible fonts (Carlito for Calibri, Caladea for Cambria,
# Liberation for Arial / Times / Courier) and Noto for other scripts, Arabic
# included. Node comes from the official image.
FROM ubuntu:24.04 AS libreoffice
RUN apt-get update \
 && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
      libreoffice-writer-nogui fonts-crosextra-carlito fonts-crosextra-caladea \
      fonts-liberation2 fonts-dejavu-core fonts-noto-core ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY --from=base /usr/local/bin/node /usr/local/bin/node

FROM libreoffice AS worker-convert
ENV NODE_ENV=production HOME=/tmp
COPY --from=build --chown=1000:1000 /out/worker /app
WORKDIR /app
# uid 1000 ("ubuntu" in this image, "node" in the others)
USER 1000
CMD ["node", "--enable-source-maps", "dist/index.js"]
