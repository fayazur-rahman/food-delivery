# Dockerfile (notifications): build stage installs production dependencies; final stage = Node + the app, run as user node.
FROM node:26-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM node:26-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json index.js ./
USER node
EXPOSE 3003
CMD ["node", "index.js"]