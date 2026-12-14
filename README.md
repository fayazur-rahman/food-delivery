# food-delivery: microservices demo

A small event-driven food-delivery system for practising deployment and operations. Three services talk through RabbitMQ; all state is in memory (no databases, no auth).

| Service | Folder | Stack | Port | What it does |
|---|---|---|---|---|
| orders | [`orders/`](orders/README.md) | Node.js 26 LTS, Express 5, amqplib | 3001 | Accepts orders over HTTP and publishes `order.created` |
| payments | [`payments/`](payments/README.md) | Go 1.27, net/http, amqp091-go | 3002 | Consumes `order.created`, records a payment |
| notifications | [`notifications/`](notifications/README.md) | Node.js 26 LTS, Express 5, amqplib | 3003 | Consumes `order.created`, records a notification |
| rabbitmq | (image) | RabbitMQ 4.4.1 + management | 5672 (internal), 15672 (UI) | Message broker |

## Event flow

```
client ──POST /orders──▶ orders ──publish "order.created"──▶ exchange "orders" (topic, durable)
                           │  (stores the order only after                │
                           │   RabbitMQ confirms the event)    ┌──────────┴──────────┐
                           ▼                                   ▼                     ▼
                     201 + order                       queue "payments"     queue "notifications"
                                                        (durable)            (durable)
                                                           │                     │
                                                           ▼                     ▼
                                                       payments            notifications
                                                  {"orderId","status":"paid"}   {"orderId","message"}
```

1. `POST /orders` on **orders** validates the body, publishes a persistent `order.created` message to the `orders` exchange and waits for the broker's confirm. Only then is the order stored and `201` returned. If the broker is unavailable it returns `503` and stores nothing.
2. The exchange copies the message into both bound queues, `payments` and `notifications`, so each consumer gets its own copy.
3. **payments** and **notifications** each process the message, record it in memory, and only then ack it. If a consumer is down, its messages wait in its queue and are processed when it comes back.

Event body: `{"orderId": "<uuid>", "item": "pizza", "quantity": 2, "createdAt": "<ISO 8601>"}`

## Common contract (all three services)

- Config only from `PORT` and `RABBITMQ_URL`. No `.env` files.
- RabbitMQ unreachable at startup or lost later: log `rabbitmq unavailable, retrying` and retry every 3 s; never crash.
- `GET /health`: `200 {"status":"ok"}` while connected to RabbitMQ, `503 {"status":"unavailable"}` when not.
- Logs: one JSON object per line on stdout, with `service`, `msg` and, when relevant, `orderId`.
- `SIGTERM`: close the HTTP server, close the RabbitMQ connection, exit 0.

## Run with docker compose

Requirements: Docker Engine with the Compose plugin. The first start downloads npm packages and Go modules, so it needs internet access and takes a minute or two.

```sh
docker compose up -d
docker compose ps          # wait until all four show (healthy)
```

Try the flow:

```sh
curl -i -X POST localhost:3001/orders -H 'content-type: application/json' -d '{"item":"pizza","quantity":2}'
curl -i localhost:3001/orders/<id from the response>
curl -s localhost:3002/payments
curl -s localhost:3003/notifications
```

Watch it:

```sh
docker compose logs -f orders payments notifications
```

RabbitMQ management UI: http://127.0.0.1:15672 (guest / guest). The queues `payments` and `notifications` are under Queues and Streams.

Stop and clean up:

```sh
docker compose down        # stop and remove containers (each service exits 0 on SIGTERM)
docker compose down -v     # also remove the Go module cache and node_modules volumes
```

### How the compose file runs the services

- No Dockerfiles: services run from the official `node:26-alpine` and `golang:1.27.5-alpine` images with their folder bind-mounted at `/app` (`:z` for SELinux hosts).
- Node services run `npm ci`, then `exec node index.js`. `node_modules` lives in an anonymous volume, so packages are not written into the host folder. Docker still creates an empty `node_modules/` directory in the host folder as the mount point; it is git-ignored.
- payments is compiled to `/tmp/payments` and exec'd, rather than `go run .`. `go run` stays as the parent process and does not pass `SIGTERM` to the program, so the service would exit 143 without shutting down cleanly. The Go module cache is in the named volume `go-mod-cache`.
- `exec` makes each service PID 1 in its container, so `docker compose stop` delivers `SIGTERM` straight to it.
- Every service waits for RabbitMQ's healthcheck (`rabbitmq-diagnostics -q ping`) and has its own healthcheck on `/health`, with a 120 s start period to cover the install or compile on first start.
- All published ports are bound to `127.0.0.1` only. Port 5672 is not published; services reach the broker on the compose network as `rabbitmq:5672`.
