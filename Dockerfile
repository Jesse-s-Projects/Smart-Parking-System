FROM node:24-alpine AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
COPY kiosk/package.json kiosk/package-lock.json ./kiosk/
RUN npm ci && npm --prefix kiosk ci
COPY index.html vite.config.js ./
COPY src/ ./src/
COPY ui/ ./ui/
COPY kiosk/index.html kiosk/vite.config.js ./kiosk/
COPY kiosk/src/ ./kiosk/src/
ENV VITE_API_URL=""
RUN npm run build && npm --prefix kiosk run build -- --base=/kiosk/

FROM node:24-alpine
WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/*.js ./
COPY database/ /app/database/
COPY --from=frontend /app/dist/ /app/dist/
COPY --from=frontend /app/kiosk/dist/ /app/kiosk/dist/
USER node
EXPOSE 5000
CMD ["sh", "-c", "node setup-demo.js && exec node server.js"]
