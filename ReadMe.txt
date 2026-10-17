===============================================================================
 CodeArena - Self-hostable auto-grading platform judged in Docker sandboxes
 Web Programming with Node.js (502070) - Mid-term Essay - Docker
===============================================================================

Team members
------------
  No.  Full name                Student ID   GitHub
  ---  -----------------------  ----------   ------------------------------
  1    Nguyễn Thanh Tùng        523H0192     https://github.com/weamon17
  2    Dương Trần Quốc Khánh    523H0040     https://github.com/<username>
  3    Nguyễn Nam Phong         523H0168     https://github.com/<username>

Lecturer: Mai Van Manh

Source code
-----------
  Repository:    https://github.com/weamon17/codearena
  Contributors:  https://github.com/weamon17/codearena/graphs/contributors

-------------------------------------------------------------------------------
 1. REQUIREMENTS
-------------------------------------------------------------------------------
  - Docker Desktop (Windows / macOS) or Docker Engine + Compose plugin (Linux)
    Tested with Docker 29.x and Docker Compose v5.x.
  - Free ports: 8080 (web app), 8025 (mail inbox), 15672 (RabbitMQ UI),
    8081 (Swarm visualizer)
  - Internet access on the first run (to pull base images). The Monaco code
    editor is loaded from a CDN; without Internet a plain text editor is used.

  Nothing else is needed: no "npm install", no database setup. Dependencies,
  database schema, demo data and the admin account are created automatically.

-------------------------------------------------------------------------------
 2. QUICK START (Level 1 + Level 2: Docker Compose)
-------------------------------------------------------------------------------
  Open a terminal in this folder (the one containing docker-compose.yml) and run:

      docker compose up -d

  The first run builds 10 images and may take 3-6 minutes. Then open:

      http://localhost:8080

  Check that everything is up:

      docker compose ps

  Note: runner-python, runner-cpp and runner-javascript show "Exited (0)".
  This is expected: they only build the sandbox images. The judge workers start
  a new short-lived container from these images for every submission.

-------------------------------------------------------------------------------
 3. ACCOUNTS
-------------------------------------------------------------------------------
  Role      Username   E-mail                    Password
  -------   --------   -----------------------   -----------
  Admin     admin      admin@codearena.local     Admin@123
  Student   alice      alice@codearena.local     Student@123
  Student   bob        bob@codearena.local       Student@123
  Student   charlie    charlie@codearena.local   Student@123

  You can sign in with the username OR the e-mail. The admin can use
  "Send burst" on the System page. New accounts can be created on the
  "Log in" page.

  Mail inbox (Mailpit, catches every e-mail sent by the app):
      http://localhost:8025

  RabbitMQ management UI: http://localhost:15672   user: codearena / codearena

-------------------------------------------------------------------------------
 4. HOW TO TEST THE APPLICATION
-------------------------------------------------------------------------------
  a) Judge a solution
     - Log in as alice, open "Sum of Two Numbers", choose Python and submit:
           a, b = map(int, input().split())
           print(a + b)
     - The verdict goes QUEUED -> Judging... -> Accepted in real time.

  b) Sandbox security (Docker isolation)
     On any problem page, use the "Sandbox lab" drop-down and submit:
       - Infinite loop        -> Time Limit Exceeded
       - Memory bomb          -> Memory Limit Exceeded  (cgroup memory limit)
       - Fork bomb            -> blocked                (pids limit)
       - Network access       -> Runtime Error          (no network namespace)
       - Modify system files  -> Runtime Error          (read-only filesystem)
       - Inspect the sandbox  -> shows uid, cgroup limits, network interfaces

  c) Load balancing (3 API replicas behind Nginx)
     - The "api: ..." badge in the top bar changes colour on every request:
       each request is answered by a different replica.
     - System page -> "Load balancing" chart shows the distribution.

  d) Asynchronous processing + worker scaling (RabbitMQ)
     - Log in as admin, open the System page, press "Send burst" (e.g. 60).
     - Watch the queue depth rise and the workers drain it.
     - Scale the workers and send another burst:
           docker compose up -d --scale worker=4
     - Benchmark from the host (Node.js 18+ required on the host):
           node loadtest/drain-benchmark.js 100

  e) E-mail + password reset (second async pipeline: API -> RabbitMQ -> mailer)
     - Register a new account with any e-mail: a welcome e-mail appears in
       the Mailpit inbox (http://localhost:8025).
     - Log out, click "Forgot your password?" on the sign-in page and enter
       alice@codearena.local. Open the inbox, copy the 6-digit code, type it
       with a new password: you are logged in with the new password.
     - Security rules: the code expires after 10 minutes, works once, is
       destroyed after 5 wrong attempts, and a new code can be requested only
       once per minute. The answer never reveals whether an e-mail exists.
     - Resilience: "docker compose stop mailpit", ask for a code, then
       "docker compose start mailpit": the e-mail waits in RabbitMQ and is
       delivered as soon as the SMTP server is back.
     - Real e-mails: set SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER,
       SMTP_PASS and MAIL_FROM before "docker compose up -d".

  f) API load test (optional, k6 runs inside a container)
           docker run --rm -i -e BASE_URL=http://host.docker.internal:8080 grafana/k6:0.54.0 run - < loadtest/api-load.js

-------------------------------------------------------------------------------
 5. LEVEL 3: DOCKER SWARM (orchestration + autoscaling)
-------------------------------------------------------------------------------
  Stop the Compose deployment first (ports and network names are shared):

      docker compose down

  Build all images, including the autoscaler:

      docker compose --profile swarm build

  Turn this machine into a single-node Swarm and deploy the stack:

      docker swarm init
      docker stack deploy -c docker-stack.yml codearena

  Wait about 30-60 s, then open:
      Web app           http://localhost:8080
      Mail inbox        http://localhost:8025
      Swarm visualizer  http://localhost:8081

  Useful commands for the demo:
      docker stack services codearena                 # replicas per service
      docker service ps codearena_api                 # tasks of a service
      docker service scale codearena_api=5            # manual scaling
      docker service logs -f codearena_autoscaler     # autoscaler decisions
      docker rm -f <id of an api container>           # self-healing: Swarm recreates it
      docker service update --force codearena_api     # rolling update, zero downtime

  Autoscaling: log in as admin -> System page -> "Send burst" with 150.
  The autoscaler reads the RabbitMQ queue depth and scales codearena_worker
  from 1 up to 8 replicas, then back down when the queue is empty.

  Remove the stack / leave Swarm mode:
      docker stack rm codearena
      docker swarm leave --force

-------------------------------------------------------------------------------
 6. STOP / RESET
-------------------------------------------------------------------------------
      docker compose down          # stop, keep the database
      docker compose down -v       # stop and delete all data (fresh start)

-------------------------------------------------------------------------------
 7. PROJECT STRUCTURE
-------------------------------------------------------------------------------
  docker-compose.yml     Level 1 + 2 deployment (Compose)
  docker-stack.yml       Level 3 deployment (Swarm)
  gateway/               Nginx reverse proxy + load balancer (single entry point)
  frontend/              Static SPA (HTML/CSS/JS) served by Nginx
  api/                   Node.js / Express REST API + Socket.IO (stateless, x3)
  worker/                Judge worker: RabbitMQ consumer, starts sandbox containers
  mailer/                E-mail worker: RabbitMQ consumer, sends mail over SMTP
  runners/               Sandbox images (Python, C++, Node.js) + harness script
  autoscaler/            Queue-based autoscaler for the Swarm worker service
  loadtest/              Benchmark scripts (drain benchmark, k6 API load test)

-------------------------------------------------------------------------------
 8. TROUBLESHOOTING
-------------------------------------------------------------------------------
  - "port is already allocated": change the port, e.g.
        set WEB_PORT=9090 (Windows cmd) / $env:WEB_PORT=9090 (PowerShell)
        then docker compose up -d
  - Submissions stay "System Error": make sure the runner images exist
        docker images codearena/runner-*
    and rebuild them if needed: docker compose build
  - Fresh start: docker compose down -v && docker compose up -d --build
