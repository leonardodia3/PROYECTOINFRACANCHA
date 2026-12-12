FROM node:22-bookworm-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS node
FROM jenkins/jenkins:lts-jdk21@sha256:161ec15b027ea80911256552191034bf2aaede1aa39dd06ca1fef60d9b585be5
USER root
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s /usr/local/lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
    && apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv curl unzip ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ARG TERRAFORM_VERSION=1.10.5
RUN curl --fail --silent --show-error --location "https://releases.hashicorp.com/terraform/${TERRAFORM_VERSION}/terraform_${TERRAFORM_VERSION}_linux_amd64.zip" -o /tmp/terraform.zip \
    && curl --fail --silent --show-error --location "https://releases.hashicorp.com/terraform/${TERRAFORM_VERSION}/terraform_${TERRAFORM_VERSION}_SHA256SUMS" -o /tmp/SHA256SUMS \
    && cd /tmp \
    && grep " terraform_${TERRAFORM_VERSION}_linux_amd64.zip$" SHA256SUMS | sed 's@terraform_.*_linux_amd64.zip@terraform.zip@' | sha256sum -c - \
    && unzip terraform.zip terraform -d /usr/local/bin \
    && rm terraform.zip SHA256SUMS
RUN curl --fail --silent --show-error --location https://awscli.amazonaws.com/awscli-exe-linux-x86_64-2.43.6.zip -o /tmp/aws.zip \
    && unzip -q /tmp/aws.zip -d /tmp \
    && /tmp/aws/install \
    && rm -rf /tmp/aws /tmp/aws.zip
COPY requirements-security.txt /tmp/requirements-security.txt
RUN python3 -m venv /opt/checkov \
    && /opt/checkov/bin/pip install --no-cache-dir -r /tmp/requirements-security.txt \
    && rm /tmp/requirements-security.txt
ENV PATH="/opt/checkov/bin:${PATH}"
COPY jenkins/plugins.txt /usr/share/jenkins/ref/plugins.txt
RUN jenkins-plugin-cli --plugin-file /usr/share/jenkins/ref/plugins.txt
USER jenkins
HEALTHCHECK --interval=30s --timeout=5s --start-period=180s CMD curl --fail --silent http://localhost:8080/login > /dev/null || exit 1
