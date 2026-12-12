FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node src/shared/design-system/foundation.css ./src/shared/design-system/foundation.css
COPY --chown=node:node src/shared/design-system/dialog.js ./src/shared/design-system/dialog.js
COPY --chown=node:node src/shared/design-system/search.js ./src/shared/design-system/search.js
COPY --chown=node:node src/shared/design-system/select.css ./src/shared/design-system/select.css
COPY --chown=node:node src/shared/design-system/themes.css ./src/shared/design-system/themes.css
COPY --chown=node:node src/shared/design-system/select.js ./src/shared/design-system/select.js
COPY --chown=node:node src/shared/design-system/chart.js ./src/shared/design-system/chart.js
COPY --chown=node:node src/admin-console/backend/server.mjs ./src/admin-console/backend/server.mjs
COPY --chown=node:node src/admin-console/ui/ ./src/admin-console/ui/
COPY --chown=node:node src/shared/theme-catalog.json ./src/shared/theme-catalog.json
COPY --chown=node:node src/shared/icons/notestream-128.png ./src/shared/icons/notestream-128.png
USER node
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "src/admin-console/backend/server.mjs"]
