FROM node:22-alpine
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

ENV NODE_ENV=production
ENV STORAGE=json
ENV PORT=3000
ENV KITCHEN_PIN=1984

RUN mkdir -p /app/server && chown -R node:node /app
USER node

EXPOSE 3000
CMD ["node", "server/index.js"]
