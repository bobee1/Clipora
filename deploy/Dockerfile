# Clipora as one container: builds the editor, places the AI model files beside it and serves both with nginx.
#
#   docker build -f deploy/Dockerfile -t clipora .
#   docker run -d -p 8080:8080 --name clipora clipora
#
# Build options:
#   --build-arg MODELS=speech,tts,cutout,vocals,depth,erase   which models to place in the image (default; "none" for none)
#   --build-arg PAIRS=en-es,es-en                 translation pairs to place too (all: MODELS=...,translate)
#   --build-arg VITE_MODELS_URL=https://...       load models from another address instead (then MODELS=none)

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/web/package.json apps/web/
RUN npm ci --no-audit --no-fund
COPY packages packages
COPY apps apps
COPY scripts scripts
ARG VITE_MODELS_URL=
ENV VITE_MODELS_URL=${VITE_MODELS_URL}
# The build stamp shown on the crash screen and in Settings (the image has no .git): pass the commit, for example
#   --build-arg CLIPORA_BUILD="$(git rev-parse --short HEAD) $(date -u +%F)"
ARG CLIPORA_BUILD=
ENV CLIPORA_BUILD=${CLIPORA_BUILD}
RUN npm test && npm run build

FROM build AS models
ARG MODELS=speech,tts,cutout,vocals,depth,erase
ARG PAIRS=
RUN mkdir -p apps/web/dist/models && \
    if [ "$MODELS" != "none" ] || [ -n "$PAIRS" ]; then \
      node scripts/fetch-models.mjs --out apps/web/dist/models \
        $( [ "$MODELS" != "none" ] && echo --only "$MODELS" || echo --only none ) \
        $( [ -n "$PAIRS" ] && echo --pairs "$PAIRS" ); \
    fi

FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=models /app/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
