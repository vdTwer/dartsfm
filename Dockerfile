FROM denoland/deno:2.9.8

WORKDIR /app
RUN mkdir /data && chown deno:deno /app /data
USER deno

COPY --chown=deno:deno deno.json deno.lock main.ts ./
COPY --chown=deno:deno src ./src
COPY --chown=deno:deno static ./static
RUN deno task bundle && deno cache main.ts

ENV DARTS_DB=/data/darts.db
VOLUME /data
EXPOSE 8000
CMD ["run", "--allow-net", "--allow-env", "--allow-read", "--allow-write=/data", "main.ts"]
