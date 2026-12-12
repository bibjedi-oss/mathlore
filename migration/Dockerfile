FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node server.js tasks-seed.json ./
COPY --chown=node:node privacy ./privacy
COPY --chown=node:node public ./public
RUN npm install --prefix /tmp/math --ignore-scripts --no-audit --no-fund katex@0.16.9 && mkdir -p public/vendor && cp -R /tmp/math/node_modules/katex/dist public/vendor/katex && cp /tmp/math/node_modules/katex/LICENSE public/vendor/katex/ && rm -rf /tmp/math
USER node
EXPOSE 3000
CMD ["node", "server.js"]
