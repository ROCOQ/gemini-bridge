FROM node:22-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
ENV MCP_TRANSPORT=http PORT=8080
EXPOSE 8080
USER node
CMD ["node", "src/index.js", "--http"]
