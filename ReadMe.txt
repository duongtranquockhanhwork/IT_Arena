===============================================================================

                                 C O D E A R E N A

        A self-hostable programming judge that marks every submission
                    inside its own sealed Docker container

    Web Programming with Node.js (502070)  |  Mid-term Essay: Docker

===============================================================================

TEAM
----
  No.  Full name                Student ID   GitHub
  ---  -----------------------  ----------   ------------------------------
  1    Nguyễn Thanh Tùng        523H0192     https://github.com/weamon17
  2    Dương Trần Quốc Khánh    523H0040     https://github.com/duongtranquockhanhwork
  3    Nguyễn Nam Phong         523H0168     https://github.com/namphong10

  Repository    https://github.com/weamon17/codearena
  Contributors  https://github.com/weamon17/codearena/graphs/contributors


CONTENTS
--------
   1. What is CodeArena?
   2. Requirements
   3. Quick start (3 steps)
   4. Where to go: URLs and accounts
   5. Guided tour: test every feature
   6. Scaling and benchmarks
   7. Level 3: Docker Swarm
   8. Configuration (.env)
   9. Architecture
  10. Project structure
  11. Stop, reset and update
  12. Troubleshooting
  13. Command cheat sheet


===============================================================================
 1. WHAT IS CODEARENA?
===============================================================================

  Students pick a problem, write an answer in Python, C++ or JavaScript and
  hand it in. The answer is queued, run against hidden tests in a throw-away
  container (no network, read-only disk, strict CPU / memory / process
  limits) and the verdict is pushed back to the browser in real time.

  How the project covers the three levels of the assignment:

  Level  Requirement                          How CodeArena meets it
  -----  -----------------------------------  --------------------------------
  1      Front-end + Node.js back-end +       HTML/JS SPA, Express API,
         database, one network, started       PostgreSQL. Everything starts
         with "docker compose up -d"          with one command, no npm install

  2      Replicated service + load            3 API replicas behind Nginx.
         balancing + decoupling through       RabbitMQ queues for judging and
         RabbitMQ / Redis                     e-mail, Redis pub/sub for live
                                              updates

  3      Deployment on an orchestrator        Docker Swarm stack with rolling
                                              updates, self-healing and a
                                              queue-based autoscaler


===============================================================================
 2. REQUIREMENTS
===============================================================================

  You only need Docker. No Node.js, no database, no "npm install".

  Windows    Docker Desktop with the WSL 2 backend
  macOS      Docker Desktop
  Linux      Docker Engine + the Docker Compose plugin

  Tested with Docker 29.x and Docker Compose v5.x.

  Before you start, check that Docker is running:

      docker version

  You must see BOTH a "Client" and a "Server" section. If "Server" is
  missing, start Docker Desktop and wait until it says "Engine running".

  Also needed:
    - Internet access on the first run (to download the base images).
    - Free ports: 8080, 8025 and 15672 (plus 8081 for the Swarm demo).


===============================================================================
 3. QUICK START (3 STEPS)
===============================================================================

  STEP 1  Open a terminal in this folder (the one with docker-compose.yml).

  STEP 2  Start everything:

              docker compose up -d

          The first run downloads 4 images and builds 8 others.
          Expect 3 to 6 minutes. Later starts take a few seconds.

  STEP 3  Open the application:

              http://localhost:8080

  To check that it is healthy:

      docker compose ps

  Expected result:
    - api-1, api-2, api-3 ............. Up (healthy)
    - postgres, redis, rabbitmq ........ Up (healthy)
    - gateway, frontend, worker-1/2,
      mailer, mailpit ................... Up
    - runner-python, runner-cpp,
      runner-javascript ................. Exited (0)   <- this is normal

  Why are the runners "Exited"? They only build the sandbox images. For every
  submission, a worker starts a new short-lived container from those images.

  If the page shows an error right after start-up, wait 10-20 seconds for the
  API to finish booting, then refresh.


===============================================================================
 4. WHERE TO GO: URLS AND ACCOUNTS
===============================================================================

  Address                    What it is
  -------------------------  ----------------------------------------------
  http://localhost:8080      CodeArena web application
  http://localhost:8025      Mail inbox (Mailpit): every e-mail sent by the app
  http://localhost:15672     RabbitMQ dashboard   user: codearena / codearena
  http://localhost:8081      Swarm visualizer (Swarm mode only, section 7)

  Demo accounts (created automatically):

  Role     Username  E-mail                    Password
  -------  --------  ------------------------  -----------
  Admin    admin     admin@codearena.local     Admin@123
  Student  alice     alice@codearena.local     Student@123
  Student  bob       bob@codearena.local       Student@123
  Student  charlie   charlie@codearena.local   Student@123

  - Sign in with the username OR the e-mail address.
  - On the sign-in page, click "use" next to an account to fill the form.
  - Only the admin can create load with "Send burst" on the System page.
  - Anyone can register a new account on the sign-in page.


===============================================================================
 5. GUIDED TOUR: TEST EVERY FEATURE
===============================================================================

  Each scenario lists what to do and what you should see.

  A. Hand in an answer
  --------------------
    1. Sign in as alice.
    2. Open "Sum of Two Numbers", choose Python and paste:

           a, b = map(int, input().split())
           print(a + b)

    3. Press Ctrl + Enter (or click "Hand in").

    You should see: the stamp changes "In queue" -> "Marking" -> ACCEPTED,
    with a red "6/6" mark and the name of the worker that judged it.

  B. Sandbox security (Docker isolation)
  --------------------------------------
    On any problem page, open the "Sandbox lab..." menu, pick a demo and
    hand it in:

    Demo                              Result            Docker feature shown
    --------------------------------  ----------------  ---------------------
    Look inside the sandbox           Wrong (expected): uid 65534, cgroup
                                      open "compare     limits, only the "lo"
                                      output" on test 1 network interface
    Infinite loop (time limit)        Too slow (TLE)    time limit
    Memory bomb (cgroup memory)       Over memory       cgroup memory limit
    Reach the Internet (no network)   Crashed           network namespace
    Edit system files (read-only)     Crashed           read-only filesystem
    Fork bomb (pids limit)            Crashed or slow   cgroup pids limit

    Tip: run the fork bomb last, it can keep one worker busy for ~30 s.

  C. Load balancing across 3 API replicas
  ---------------------------------------
    Look at the thin strip under the menu: "Answered by api@..." shows which
    replica served the last request. It changes as you click around.
    The System page ("Lab report") draws the distribution in a bar chart.

  D. Asynchronous judging through RabbitMQ
  ----------------------------------------
    1. Sign in as admin and open "System".
    2. Type 60 next to "Send burst" and click it.

    You should see: the queue depth jumps up, the workers drain it, and the
    "Examiners" chart shows how the jobs were shared between workers.

  E. Welcome e-mail and password reset by OTP
  -------------------------------------------
    1. Register a new account with any e-mail address.
       -> A welcome e-mail appears at http://localhost:8025.
    2. Sign out, click "Forgot your password?" and enter
       alice@codearena.local.
    3. Open http://localhost:8025, copy the 6-digit code from the newest
       e-mail, type it with a new password.
       -> You are signed in with the new password.

    Security rules: a code is valid for 10 minutes, works only once, is
    destroyed after 5 wrong attempts, and only one code per minute can be
    requested. The page never reveals whether an e-mail has an account.

    Resilience test (the e-mail is queued, never lost):

        docker compose stop mailpit
        (ask for a code in the browser)
        docker compose start mailpit

    The e-mail waits in RabbitMQ and arrives as soon as Mailpit is back.

  F. Real-time leaderboard
  ------------------------
    Open "Leaderboard" in a second browser window. Each time someone solves
    a new problem, the ranking updates and a note pops up, without refresh.

  Keyboard shortcuts:  Ctrl + K  jump to a problem or page
                       Ctrl + Enter  hand in the current answer


===============================================================================
 6. SCALING AND BENCHMARKS
===============================================================================

  Scale the judge workers (Compose):

      docker compose up -d --scale worker=4

  Scale the API replicas:

      docker compose up -d --scale api=5

  New API replicas join the load balancer automatically within ~5 seconds.

  Queue drain benchmark (needs Node.js 18+ on your computer):

      node loadtest/drain-benchmark.js 100

  It enqueues 100 answers and prints the drain time and the throughput.
  Run it with different worker counts to compare. Our results:

      2 workers ... 3.35 submissions/s
      6 workers ... 5.94 submissions/s

  HTTP load test with k6 (runs inside a container, nothing to install).

  Windows PowerShell:

      Get-Content loadtest/api-load.js | docker run --rm -i -e BASE_URL=http://host.docker.internal:8080 grafana/k6:0.54.0 run -

  macOS / Linux / Git Bash:

      docker run --rm -i -e BASE_URL=http://host.docker.internal:8080 grafana/k6:0.54.0 run - < loadtest/api-load.js

  It simulates 50 users for 45 seconds. Our result with 3 API replicas:
  92,842 requests, 0% errors, ~2,060 requests/s, p95 latency 41 ms.

  Go back to the default sizes:

      docker compose up -d --scale worker=2 --scale api=3


===============================================================================
 7. LEVEL 3: DOCKER SWARM
===============================================================================

  The same images run as a Swarm stack with 2-3 replicas per service,
  rolling updates, automatic restarts and an autoscaler for the workers.

  STEP 1  Stop the Compose version (both use port 8080):

              docker compose down

  STEP 2  Build every image, including the autoscaler:

              docker compose --profile swarm build

  STEP 3  Turn this computer into a Swarm manager (only once):

              docker swarm init

  STEP 4  Deploy the stack:

              docker stack deploy -c docker-stack.yml codearena

  STEP 5  Wait 30-60 seconds until every service shows N/N replicas:

              docker stack services codearena

          Then open http://localhost:8080 and the visualizer at
          http://localhost:8081.

  Things to try:

  What to show            Command / action
  ----------------------  -----------------------------------------------
  Manual scaling          docker service scale codearena_api=5
  Autoscaling             Admin -> System -> "Send burst" 150, then watch:
                          docker service logs -f codearena_autoscaler
                          (workers go from 1 up to 8, then back to 1)
  Self-healing            docker ps        (copy the ID of an api container)
                          docker rm -f <container id>
                          docker service ps codearena_api
                          (Swarm starts a replacement in a few seconds)
  Zero-downtime update    docker service update --force codearena_api
                          (replicas are replaced one by one)

  Leave Swarm and return to Compose:

      docker stack rm codearena
      docker swarm leave --force
      docker compose up -d


===============================================================================
 8. CONFIGURATION (.env)
===============================================================================

  Nothing needs to be configured. To change a default, copy .env.example to
  .env in this folder, edit it, then run "docker compose up -d" again.

  Variable            Default                       Purpose
  ------------------  ----------------------------  ------------------------
  WEB_PORT            8080                          port of the web app
  MAIL_UI_PORT        8025                          port of the mail inbox
  RABBITMQ_UI_PORT    15672                         port of RabbitMQ UI
  ADMIN_USERNAME      admin                         first admin account
  ADMIN_PASSWORD      Admin@123                     its password
  JWT_SECRET          (development value)           token signing key
  SMTP_HOST / PORT    mailpit / 1025                where e-mails are sent
  SMTP_SECURE         false                         true for port 465
  SMTP_USER / PASS    (empty)                       SMTP login
  MAIL_FROM           CodeArena <no-reply@...>      sender name and address

  Sending real e-mails (example with Gmail):
    1. Turn on 2-Step Verification for the Gmail account.
    2. Create an App Password at https://myaccount.google.com/apppasswords
    3. In .env set:
           SMTP_HOST=smtp.gmail.com
           SMTP_PORT=465
           SMTP_SECURE=true
           SMTP_USER=your.address@gmail.com
           SMTP_PASS=your-16-character-app-password
           MAIL_FROM=CodeArena <your.address@gmail.com>
    4. Restart the mailer:  docker compose up -d mailer
       Its log must show "[smtp] connected":  docker compose logs mailer

  Never share or commit the .env file: it contains your passwords.


===============================================================================
 9. ARCHITECTURE
===============================================================================

    Browser
       |  HTTP + WebSocket
       v
    gateway (Nginx) ---- "/" ----------------> frontend (Nginx, static SPA)
       |  "/api", "/socket.io"  (round-robin)
       v
    api x3 (Node.js, stateless) ---------------> PostgreSQL (source of truth)
       |  publish                                       ^
       v                                                | verdicts
    RabbitMQ --"submissions"--> worker xN --> sandbox container per answer
       |                           |
       |                           +--> Redis pub/sub --> api --> WebSocket
       +------"emails"-----------> mailer --> SMTP (Mailpit or real server)

    Redis also stores the leaderboard, rate limits and password-reset codes.

  Service      Image                          Role                   Replicas
  -----------  -----------------------------  ---------------------  --------
  gateway      codearena/gateway              entry point + LB       1 (2*)
  frontend     codearena/frontend             web pages              1 (2*)
  api          codearena/api                  REST + WebSocket       3
  worker       codearena/worker               judges submissions     2 (1-8*)
  mailer       codearena/mailer               sends e-mails          1
  postgres     postgres:16-alpine             database               1
  redis        redis:7-alpine                 cache + pub/sub        1
  rabbitmq     rabbitmq:3.13-management       message broker         1
  mailpit      axllent/mailpit                demo mail inbox        1
  runner-*     codearena/runner-{python,      sandbox images         -
               cpp,javascript}
  autoscaler   codearena/autoscaler           scales workers         1*
  visualizer   dockersamples/visualizer       Swarm view             1*

  (*) values in Swarm mode.

  Networks: "frontend" (gateway, frontend, api) and "backend" (api, worker,
  mailer, databases). The API joins both and is the only bridge, so the
  database is never reachable from the public side.


===============================================================================
 10. PROJECT STRUCTURE
===============================================================================

  codearena/
  |-- docker-compose.yml    Levels 1-2: local deployment
  |-- docker-stack.yml      Level 3: Swarm deployment
  |-- .env.example          optional settings (copy to .env)
  |-- gateway/              Nginx reverse proxy and load balancer
  |-- frontend/             web pages (HTML, CSS, JavaScript)
  |-- api/                  Express REST API, Socket.IO, schema, seed data
  |-- worker/               judge worker: queue consumer, sandbox launcher
  |-- runners/              sandbox images and the test harness script
  |-- mailer/               e-mail worker and e-mail templates
  |-- autoscaler/           queue-based autoscaler for Swarm
  `-- loadtest/             benchmark scripts


===============================================================================
 11. STOP, RESET AND UPDATE
===============================================================================

  Stop, keep the data:

      docker compose down

  Stop and delete ALL data (accounts, submissions) for a fresh start:

      docker compose down -v

  After changing the source code, rebuild and restart:

      docker compose up -d --build


===============================================================================
 12. TROUBLESHOOTING
===============================================================================

  Problem                              Solution
  -----------------------------------  ----------------------------------------
  "failed to connect to the docker     Docker Desktop is not running. Start it
  API" / "Cannot connect to the        and wait for "Engine running".
  Docker daemon"

  Docker Desktop "unable to start",    In PowerShell as Administrator:
  WSL error on Windows                     wsl --update
                                       then restart the computer. Also check
                                       Task Manager > Performance > CPU >
                                       Virtualization: Enabled (BIOS).

  "port is already allocated"          Another program uses the port. Pick
                                       another one, e.g. in PowerShell:
                                           $env:WEB_PORT=9090
                                           docker compose up -d
                                       then open http://localhost:9090

  Error page or "502" right after      The API is still booting. Wait 20 s
  start-up                             and refresh.

  Every answer gets "System error"     The sandbox images are missing:
                                           docker compose build
                                           docker compose up -d

  "network ... already exists" when    The Compose version is still running:
  deploying the Swarm stack                docker compose down

  The code editor is a plain text box  The Monaco editor is loaded from the
                                       Internet. Without Internet a simple
                                       editor is used; judging still works.

  No e-mail in the inbox               Check the mailer log:
                                           docker compose logs mailer

  See what a service is doing:

      docker compose logs -f api
      docker compose logs -f worker

  Full clean restart (run the lines one by one):

      docker compose down -v
      docker compose up -d --build


===============================================================================
 13. COMMAND CHEAT SHEET
===============================================================================

  docker compose up -d                       start everything
  docker compose ps                          status of all containers
  docker compose logs -f <service>           follow the logs of a service
  docker compose up -d --scale worker=4      run 4 judge workers
  docker compose down                        stop (keep data)
  docker compose down -v                     stop and delete all data
  docker compose up -d --build               rebuild after a code change

  docker stack deploy -c docker-stack.yml codearena   deploy on Swarm
  docker stack services codearena                     Swarm service status
  docker stack rm codearena                           remove the stack

===============================================================================
