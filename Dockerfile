# Stage 1: Build Vite + React + TypeScript app
FROM node:20-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install

COPY . .
RUN npm run build

# Stage 2: Serve static bundle via Nginx with HTTP Basic Auth & ENV injection
FROM nginx:1.27-alpine
RUN apk add --no-cache apache2-utils
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/40-plandraft-auth.sh /docker-entrypoint.d/40-plandraft-auth.sh
RUN chmod +x /docker-entrypoint.d/40-plandraft-auth.sh
COPY --from=builder /app/dist /usr/share/nginx/html

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
