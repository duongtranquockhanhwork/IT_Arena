FROM node:22-alpine

WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY src ./src

# Needs /var/run/docker.sock of a Swarm manager to update the worker service.
CMD ["node", "src/index.js"]
