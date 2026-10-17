FROM python:3.12-alpine

# coreutils: GNU timeout/date/base64 used by the harness.
RUN apk add --no-cache coreutils && mkdir -p /box && chmod 1777 /box

COPY harness.sh /usr/local/bin/harness.sh
# Strip Windows CRLF line endings just in case, then make it executable.
RUN sed -i 's/\r$//' /usr/local/bin/harness.sh && chmod 755 /usr/local/bin/harness.sh

ENV LANG_ID=python SRC_FILE=/box/main.py PYTHONDONTWRITEBYTECODE=1

USER nobody
WORKDIR /box
CMD ["/usr/local/bin/harness.sh"]
