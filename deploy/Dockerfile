FROM node:22-alpine
WORKDIR /app
COPY --chown=node:node shared/design-system/foundation.css ./shared/design-system/foundation.css
COPY --chown=node:node shared/design-system/dialog.js ./shared/design-system/dialog.js
COPY --chown=node:node shared/design-system/search.js ./shared/design-system/search.js
COPY --chown=node:node shared/design-system/select.css ./shared/design-system/select.css
COPY --chown=node:node shared/design-system/themes.css ./shared/design-system/themes.css
COPY --chown=node:node shared/design-system/select.js ./shared/design-system/select.js
COPY --chown=node:node shared/design-system/chart.js ./shared/design-system/chart.js
COPY --chown=node:node backend/server.mjs ./backend/server.mjs
COPY --chown=node:node console/ ./console/
COPY --chown=node:node icons/notestream-128.png ./icons/notestream-128.png
USER node
ENV NODE_ENV=production PORT=8787
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"
CMD ["node", "backend/server.mjs"]
