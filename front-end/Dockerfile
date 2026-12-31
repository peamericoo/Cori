FROM node:22-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --no-fund --no-audit
COPY . .
ARG EXPO_PUBLIC_API_URL
ARG EXPO_PUBLIC_JOURNAL_MODE=temporary
ENV EXPO_PUBLIC_JOURNAL_MODE=$EXPO_PUBLIC_JOURNAL_MODE
ENV EXPO_PUBLIC_SESSION_PROXY=1 EXPO_OFFLINE=1 EXPO_PUBLIC_API_URL=$EXPO_PUBLIC_API_URL
RUN test -n "$EXPO_PUBLIC_API_URL" && npm run build

FROM node:22-slim
WORKDIR /app
ARG EXPO_PUBLIC_API_URL
ENV HOST=0.0.0.0 EXPO_PUBLIC_API_URL=$EXPO_PUBLIC_API_URL
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node server.mjs ./
USER node
EXPOSE 8090
CMD ["node", "server.mjs"]
