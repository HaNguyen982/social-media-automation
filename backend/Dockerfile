# syntax=docker/dockerfile:1.14

FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:24-bookworm-slim AS production-dependencies
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

FROM node:24-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends espeak-ng ffmpeg fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node -m 0700 /app/var/media
COPY --from=production-dependencies --chown=node:node --chmod=u+rX /app/node_modules ./node_modules
COPY --from=build --chown=node:node --chmod=u+rX /app/dist ./dist
COPY --chown=node:node --chmod=644 package.json ./
USER node
EXPOSE 3000
CMD ["npm", "run", "start:prod"]
