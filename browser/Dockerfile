FROM node:24-bookworm-slim
WORKDIR /worker
RUN apt-get update && apt-get install -y --no-install-recommends chromium fonts-noto-cjk ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && npm install --no-save --ignore-scripts playwright-core@1.66.1 \
    && mkdir -p /run/dashboard /profiles \
    && chown node:node /run/dashboard /profiles
COPY app/server/src/lib/subscription-fetch.ts ./app/server/src/lib/
COPY browser/session.mjs browser/worker.mjs ./browser/
USER node
ENV BROWSER_SOCKET=/run/dashboard/browser.sock BROWSER_PROFILES=/profiles CHROMIUM_PATH=/usr/bin/chromium
CMD ["node", "browser/worker.mjs"]
