# The app: one process that serves the API and the web page. `setup` prepares its
# database. See docs/architecture/README.md#hosting.
FROM node:22.23.5-alpine AS build
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build && node data/synthetic/generate-company.mjs
# Keep only what the API needs to run.
RUN rm -rf node_modules apps/*/node_modules packages/*/node_modules \
  && pnpm install --prod --offline --frozen-lockfile --filter '@executive-bi/api...'

FROM postgres:16-alpine AS setup
COPY infra/postgres /workspace
COPY --from=build /app/data/synthetic/company.json /fixtures/
USER postgres
CMD ["sh", "/workspace/setup.sh"]

FROM node:22.23.5-alpine AS app
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3001 WEB_DIRECTORY=/app/apps/web/dist
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/packages packages
COPY --from=build /app/apps/api apps/api
COPY --from=build /app/apps/web/dist apps/web/dist
COPY data/synthetic data/synthetic
USER node
EXPOSE 3001
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s CMD wget -qO /dev/null "http://127.0.0.1:$PORT/health/ready"
CMD ["node", "apps/api/dist/main.js"]
