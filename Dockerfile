FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server.mjs ai.mjs background.mjs first-level.mjs jobcopy.mjs listed.mjs official-channels.mjs research.mjs second-level.mjs ./
COPY public ./public
RUN mkdir -p /app/.data
ENV HOST=0.0.0.0
ENV PORT=4180
EXPOSE 4180
CMD ["node", "server.mjs"]
