FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

# Runs as root on purpose: it needs /var/run/docker.sock to start sandbox containers.
# The untrusted user code never runs here - it runs in separate, locked-down containers.
CMD ["node", "src/index.js"]
