FROM node:22-alpine

RUN apk add --no-cache coreutils && mkdir -p /box && chmod 1777 /box

COPY harness.sh /usr/local/bin/harness.sh
RUN sed -i 's/\r$//' /usr/local/bin/harness.sh && chmod 755 /usr/local/bin/harness.sh

ENV LANG_ID=javascript SRC_FILE=/box/main.js

USER nobody
WORKDIR /box
CMD ["/usr/local/bin/harness.sh"]
