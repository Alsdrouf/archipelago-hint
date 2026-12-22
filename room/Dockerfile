# syntax=docker/dockerfile:1
# One room, with the server part of Archipelago (MIT).

FROM python:3.13-slim AS source
ARG ARCHIPELAGO_VERSION=0.6.8
ADD https://github.com/ArchipelagoMW/Archipelago/archive/refs/tags/${ARCHIPELAGO_VERSION}.tar.gz /source.tar.gz
WORKDIR /archipelago
RUN tar -xzf /source.tar.gz --strip-components=1

FROM python:3.13-slim
WORKDIR /archipelago
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 SKIP_REQUIREMENTS_UPDATE=1
# Only what the server needs, in the versions that Archipelago asks for.
COPY --from=source /archipelago/requirements.txt ./
RUN grep -E '^(colorama|websockets|PyYAML|jellyfish|jinja2|schema|platformdirs|certifi|typing_extensions|pathspec|orjson)==' requirements.txt > needed.txt \
  && pip install --no-cache-dir -r needed.txt
COPY --from=source /archipelago/LICENSE /archipelago/MultiServer.py /archipelago/ModuleUpdate.py \
  /archipelago/NetUtils.py /archipelago/Utils.py /archipelago/BaseClasses.py \
  /archipelago/Options.py /archipelago/settings.py ./
COPY --from=source /archipelago/apmw ./apmw
COPY serve.py read_game.py ./
RUN python -m compileall -q .
# The part of the system that may be written to is in memory.
ENV HOME=/tmp
USER 1000
EXPOSE 38281
CMD ["python", "serve.py"]
