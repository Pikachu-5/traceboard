FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --ignore-scripts
COPY index.html vite.config.js ./
COPY src src
RUN npm run build && npm prune --omit=dev --ignore-scripts
FROM node:22-bookworm-slim
WORKDIR /app
COPY --from=build /app /app
COPY server server
COPY judge-portal/site judge-portal/site
COPY tests tests
USER node
EXPOSE 4140
CMD ["node","server/index.js"]
