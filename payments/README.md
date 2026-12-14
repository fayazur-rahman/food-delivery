# payments

Consumes `order.created` events from RabbitMQ and records a payment `{"orderId", "status": "paid"}` in memory for each one.

Stack: Go 1.27, standard library `net/http`, `github.com/rabbitmq/amqp091-go`. State is in memory and is lost on restart.

## Environment variables

| Variable | Required | Default | Example |
|---|---|---|---|
| `PORT` | no | `3002` | `3002` |
| `RABBITMQ_URL` | yes | none (exits 1 if missing) | `amqp://guest:guest@rabbitmq:5672` |

## Port

`3002`

## Endpoints

| Method | Path | Responses |
|---|---|---|
| `GET` | `/payments` | `200` with the list, e.g. `[{"orderId":"…","status":"paid"}]` |
| `GET` | `/health` | `200 {"status":"ok"}` while connected to RabbitMQ, `503 {"status":"unavailable"}` when not |

## Messaging

- Declares the durable topic exchange `orders` and its own durable queue `payments`, bound with routing key `order.created`. It gets its own copy of every event.
- Manual acks: a message is acked only after the payment is recorded. Unacked messages go back to the queue if the service stops or the connection drops.
- If an event arrives twice (redelivery), the second copy is acked without recording a second payment.
- A message that is not valid JSON or has no `orderId` is logged and dropped (nack without requeue).
- Prefetch 10.

## Behaviour

- RabbitMQ unreachable at startup or lost later: logs `rabbitmq unavailable, retrying` and retries every 3 s. `/health` returns 503 until reconnected.
- `SIGTERM` (or `SIGINT`): closes the HTTP server, then the RabbitMQ connection, then exits 0.
- Logs: one JSON object per line on stdout (`log/slog`) with `time`, `level`, `msg`, `service` and, where relevant, `orderId`. Key messages: `connected to rabbitmq`, `rabbitmq unavailable, retrying`, `payment processed`.

## Run

```sh
CGO_ENABLED=0 go build -o payments .
PORT=3002 RABBITMQ_URL=amqp://guest:guest@localhost:5672 ./payments
```

`go run .` also works for a quick try, but `go run` does not pass `SIGTERM` on to the program, so it will not shut down cleanly. Build and run the binary wherever signals matter (the compose file does).
