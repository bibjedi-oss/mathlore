FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node server.js tasks-seed.json ./
COPY --chown=node:node privacy ./privacy
COPY --chown=node:node public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
