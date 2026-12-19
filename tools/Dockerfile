# Dev container for Dev Kit: Node for the engine and viewer, CMake + Ninja for the firmware sample,
# Playwright + Chromium for the viewer's browser checks, CBMC for formal verify envs (TST-11).
FROM node:22-bookworm
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/pw
RUN apt-get update && apt-get install -y --no-install-recommends cmake ninja-build python3 python3-pip \
 && pip install --break-system-packages --no-cache-dir playwright \
 && playwright install --with-deps chromium && chmod -R a+rX /opt/pw \
 && rm -rf /var/lib/apt/lists/*
# CBMC (bounded model checker for C). Debian bookworm has no cbmc package, so the pinned upstream
# release .deb is used, checked by sha256. Bump both lines together.
ARG CBMC_VERSION=6.11.0
ARG CBMC_SHA256=de9fa1cc4cf51c493e708a1c7608b192ad4956717b684d9c4501e22fd22d88a0
RUN curl -fsSL -o /tmp/cbmc.deb "https://github.com/diffblue/cbmc/releases/download/cbmc-${CBMC_VERSION}/ubuntu-22.04-cbmc-${CBMC_VERSION}-Linux.deb" \
 && echo "${CBMC_SHA256}  /tmp/cbmc.deb" | sha256sum -c - \
 && apt-get update && apt-get install -y --no-install-recommends /tmp/cbmc.deb \
 && rm -rf /tmp/cbmc.deb /var/lib/apt/lists/* && cbmc --version
