FROM node:24.23.0-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f

WORKDIR /app

RUN npm install -g @tobilu/qmd@2.9.0

COPY server.js ./server.js

ENV PORT=4318
ENV QMD_HOME=/var/lib/qmd

RUN addgroup --system openclaw && \
    adduser --system --ingroup openclaw openclaw && \
    mkdir -p /var/lib/qmd && \
    chown -R openclaw:openclaw /var/lib/qmd /app

USER openclaw

EXPOSE 4318

CMD ["node", "server.js"]
