# syntax=docker/dockerfile:1
FROM node:22-alpine

WORKDIR /app

# Зависимостей нет — копируем только исходники
COPY package.json ./
COPY src ./src
COPY public ./public
COPY scripts ./scripts
COPY config.example.json ./

ENV PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/data

RUN mkdir -p /data && chown -R node:node /data /app
USER node

VOLUME ["/data"]
EXPOSE 3000

# config.json пробрасывается томом; без него сервер работает в демо-режиме
CMD ["node", "src/server.js"]
