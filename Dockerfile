# Discoverify, self-hosted. One container: API + web UI + daily cron job.
FROM node:22-bookworm-slim AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/yarn.lock ./
RUN yarn install --frozen-lockfile --ignore-engines --network-timeout 600000
COPY frontend/ ./
# Baked into the web UI at build time
ARG REACT_APP_DISCOVER_DAILY_API_CLIENT_ID
ARG REACT_APP_REDIRECT_URI
ENV REACT_APP_DISCOVER_DAILY_API_CLIENT_ID=$REACT_APP_DISCOVER_DAILY_API_CLIENT_ID \
    REACT_APP_REDIRECT_URI=$REACT_APP_REDIRECT_URI \
    SKIP_PREFLIGHT_CHECK=true \
    NODE_OPTIONS=--openssl-legacy-provider \
    CI=false
RUN yarn build

FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    DB_PATH=/data/discoverify.db \
    PORT=8081 \
    TZ=Europe/Berlin
WORKDIR /app/backend
COPY backend/package.json backend/yarn.lock ./
RUN yarn install --frozen-lockfile --production --ignore-engines && yarn cache clean
COPY backend/ ./
COPY --from=frontend /src/frontend/build /app/frontend/deployedBuild
RUN mkdir -p /data && chown -R node:node /data
USER node
VOLUME /data
EXPOSE 8081
CMD ["node", "--disable-warning=ExperimentalWarning", "app.js"]
