FROM node:22-alpine

WORKDIR /app

COPY server/package.json server/package-lock.json* ./server/
RUN npm --prefix server ci --omit=dev --ignore-scripts

COPY server/src ./server/src
COPY client ./client

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3091
ENV BASE_PATH=/

EXPOSE 3091

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3091) + (process.env.BASE_PATH || '/') + 'health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/src/server.js"]
