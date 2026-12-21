# A Linux userland for running the repository's checks from a Mac (scripts/linux/verify.sh).
# The daemon's isolation rests on Linux tools (getfacl/setfacl) and on a temp directory that is
# not behind a symlink; macOS has neither, so some unit tests can only pass here or in CI.
# Same base as the mission and control-plane images (Debian bookworm, Node 22, Python 3.11).
FROM node:22-slim@sha256:e9f565d32859f0cbfb52125eafe8be39390f24dac302dc3cdf566e8ba3ab21ee

RUN apt-get update \
	&& apt-get install -y --no-install-recommends acl git python3 python3-venv procps ca-certificates \
	&& rm -rf /var/lib/apt/lists/*

# Non-root, like CI's runner: tests that expect a permission to be refused must not run as root.
# The node image's own user (uid 1000) is reused; /work is the copy of the repository, kept in a
# named volume so node_modules survives between runs.
RUN mkdir -p /work && chown node:node /work
COPY --chmod=755 in-container.sh /usr/local/bin/magi-linux-run

USER node
WORKDIR /work
HEALTHCHECK NONE
ENTRYPOINT ["/usr/local/bin/magi-linux-run"]
CMD ["npm", "run", "verify"]
