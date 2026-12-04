FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev
COPY server.js fiabilite.js chatbot.js corpus.json ./
COPY public ./public
ENV PORT=3000
# Tas JavaScript plafonné : le ramasse-miettes travaille plus tôt au lieu de laisser grossir la mémoire
ENV NODE_OPTIONS=--max-old-space-size=64
EXPOSE 3000
USER node
CMD ["node", "server.js"]
