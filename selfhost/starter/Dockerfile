# The starter's sample app, results dashboard and traffic generator (one image, two services).
FROM python:3.12-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir --root-user-action=ignore -r requirements.txt
RUN useradd --system --uid 10001 starter && mkdir -p /var/lib/starter && chown starter /var/lib/starter
COPY experiment.json registration.md ./
COPY starter ./starter
USER starter
EXPOSE 8080
CMD ["python", "-m", "starter.app"]
