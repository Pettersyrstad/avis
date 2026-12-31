FROM node:24-slim

WORKDIR /app

# Install dependencies first so Docker can cache this layer.
COPY package.json package-lock.json ./
RUN npm ci

# Copy only what the build and server need (never the host node_modules/.cache).
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY tests ./tests
COPY public ./public

RUN npm run build

ENV NODE_ENV=production
ENV PORT=8080
ENV SERVE_STATIC=1
EXPOSE 8080

# One Node process serves both /api/* and the static files in dist/.
CMD ["node", "--import", "tsx", "src/server/index.ts", "--static"]
