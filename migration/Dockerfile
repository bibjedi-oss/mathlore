FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --chown=node:node server.js tasks-seed.json ./
COPY --chown=node:node privacy ./privacy
COPY --chown=node:node public ./public
RUN npm install --prefix /tmp/math --ignore-scripts --no-audit --no-fund katex@0.16.9 && mkdir -p public/vendor && cp -R /tmp/math/node_modules/katex/dist public/vendor/katex && cp /tmp/math/node_modules/katex/LICENSE public/vendor/katex/ && rm -rf /tmp/math
RUN npm install --prefix /tmp/geometry --ignore-scripts --no-audit --no-fund three@0.160.0 && \
    cd public && mkdir -p vendor/three/build vendor/three/examples/jsm/controls vendor/three/examples/jsm/renderers && \
    cp /tmp/geometry/node_modules/three/build/three.module.js vendor/three/build/ && \
    cp /tmp/geometry/node_modules/three/LICENSE vendor/three/ && \
    cp /tmp/geometry/node_modules/three/examples/jsm/controls/OrbitControls.js vendor/three/examples/jsm/controls/ && \
    cp /tmp/geometry/node_modules/three/examples/jsm/renderers/CSS2DRenderer.js vendor/three/examples/jsm/renderers/ && \
    sed -i 's|https://cdn.jsdelivr.net/npm/three@0.160.0/|/vendor/three/|g' *cube*.html && \
    rm -rf /tmp/geometry
RUN install -d -o node -g node -m 0700 /var/lib/archi-keys /var/lib/archi-audit
USER node
EXPOSE 3000
CMD ["node", "server.js"]
