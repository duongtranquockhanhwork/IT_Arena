FROM alpine:3.20

# g++ compiler + GNU coreutils for the harness.
RUN apk add --no-cache g++ coreutils && mkdir -p /box && chmod 1777 /box

COPY harness.sh /usr/local/bin/harness.sh
RUN sed -i 's/\r$//' /usr/local/bin/harness.sh && chmod 755 /usr/local/bin/harness.sh

ENV LANG_ID=cpp SRC_FILE=/box/main.cpp TMPDIR=/tmp

USER nobody
WORKDIR /box
CMD ["/usr/local/bin/harness.sh"]
