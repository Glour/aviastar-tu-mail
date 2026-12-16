FROM python:3.12-slim AS base
WORKDIR /service
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package*.json .
RUN npm ci
COPY web .
RUN npm run build
FROM base
COPY app app
COPY tests tests
COPY --from=web /web/dist static
RUN mkdir /data && chown 10001 /data
USER 10001
ENV DATA_DIR=/data
CMD ["uvicorn","app.main:api","--host","0.0.0.0","--port","8000"]
