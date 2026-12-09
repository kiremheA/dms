FROM node:22.20.0-alpine
WORKDIR /app
COPY package.json ./
COPY package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY mongo ./mongo
CMD ["node", "src/http-server.mjs"]
