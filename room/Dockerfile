# syntax=docker/dockerfile:1
# Two images with Archipelago (MIT):
# - room, with only its server. Each room runs one.
# - generator, with all of it. Makes the games.

FROM python:3.13-slim AS source
ARG ARCHIPELAGO_VERSION=0.6.8
ADD https://github.com/ArchipelagoMW/Archipelago/archive/refs/tags/${ARCHIPELAGO_VERSION}.tar.gz /source.tar.gz
WORKDIR /archipelago
RUN tar -xzf /source.tar.gz --strip-components=1

# The faster way to look up items, for making games and for the server.
FROM python:3.13 AS speedups
WORKDIR /archipelago
COPY --from=source /archipelago/requirements.txt /archipelago/_speedups.pyx /archipelago/intset.h ./
RUN grep -E '^(cython|cymem)==' requirements.txt > needed.txt \
  && pip install --no-cache-dir "setuptools<81" -r needed.txt \
  && cythonize -i _speedups.pyx

# What the games need to be generated. Some of it has to be compiled.
FROM python:3.13 AS packages
WORKDIR /archipelago
COPY --from=source /archipelago ./
# Some games use these without saying so.
RUN python -m venv /packages && /packages/bin/pip install --no-cache-dir \
  cython requests "setuptools<81"
# One list at a time, as some have checksums and others can't have them. Without the
# parts that only talk to running games.
RUN set -e; for list in requirements.txt worlds/*/requirements.txt; do \
    grep -vE '^(PyMemoryEditor|Pymem|dolphin-memory-engine|kivy|kivymd)' "$list" > /needed.txt || continue; \
    /packages/bin/pip install --no-cache-dir --disable-pip-version-check -q -r /needed.txt; \
  done
COPY --from=speedups /archipelago/_speedups*.so ./

FROM python:3.13-slim AS generator
WORKDIR /archipelago
ENV PYTHONUNBUFFERED=1 SKIP_REQUIREMENTS_UPDATE=1 HOME=/tmp \
  PATH=/packages/bin:$PATH
# Some games go through sets of names. The same seed then makes the same game again.
ENV PYTHONHASHSEED=0
COPY --from=packages /packages /packages
COPY --from=packages /archipelago ./
COPY generator.py ./
RUN python -m compileall -q . || true
# Tries every game, so that players only see the ones that work.
RUN python generator.py try && rm -rf /tmp/*
COPY analyze.py reach.py ./
ENV PYTHONDONTWRITEBYTECODE=1
USER 1000
CMD ["python", "generator.py", "generate"]

FROM python:3.13-slim AS room
WORKDIR /archipelago
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 SKIP_REQUIREMENTS_UPDATE=1
# Only what the server needs, in the versions that Archipelago asks for.
COPY --from=source /archipelago/requirements.txt ./
RUN grep -E '^(colorama|websockets|PyYAML|jellyfish|jinja2|schema|platformdirs|certifi|typing_extensions|pathspec|orjson|cymem)==' requirements.txt > needed.txt \
  && pip install --no-cache-dir -r needed.txt
COPY --from=source /archipelago/LICENSE /archipelago/MultiServer.py /archipelago/ModuleUpdate.py \
  /archipelago/NetUtils.py /archipelago/Utils.py /archipelago/BaseClasses.py \
  /archipelago/Options.py /archipelago/settings.py ./
COPY --from=source /archipelago/apmw ./apmw
COPY --from=speedups /archipelago/_speedups*.so ./
COPY serve.py read_game.py goals.py activity.py progress.py reach.py \
  slot_passwords.py watching.py ./
RUN python -m compileall -q .
# The part of the system that may be written to is in memory.
ENV HOME=/tmp
# Tells the runner that watching.py is there.
ENV CAN_WATCH=1
USER 1000
EXPOSE 38281
CMD ["python", "serve.py"]
