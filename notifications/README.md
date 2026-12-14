# notifications

Consumes `order.created` events from RabbitMQ and records a notification `{"orderId", "message": "Order <id> confirmed"}` in memory for each one.

Stack: Node.js 26 LTS, Express 5, amqplib. State is in memory and is lost on restart.

## Environment variables

| Variable | Required | Default | Example |
|---|---|---|---|
| `PORT` | no | `3003` | `3003` |
| `RABBITMQ_URL` | yes | none (exits 1 if missing) | `amqp://guest:guest@rabbitmq:5672` |

## Port

`3003`

## Endpoints

| Method | Path | Responses |
|---|---|---|
| `GET` | `/notifications` | `200` with the list, e.g. `[{"orderId":"…","message":"Order … confirmed"}]` |
| `GET` | `/health` | `200 {"status":"ok"}` while connected to RabbitMQ, `503 {"status":"unavailable"}` when not |

## Messaging

- Declares the durable topic exchange `orders` and its own durable queue `notifications`, bound with routing key `order.created`. It gets its own copy of every event.
- Manual acks: a message is acked only after the notification is recorded. Unacked messages go back to the queue if the service stops or the connection drops.
- If an event arrives twice (redelivery), the second copy is acked without recording a second notification.
- A message that is not valid JSON or has no `orderId` is logged and dropped (nack without requeue).
- Prefetch 10.

## Behaviour

- RabbitMQ unreachable at startup or lost later: logs `rabbitmq unavailable, retrying` and retries every 3 s. `/health` returns 503 until reconnected.
- `SIGTERM` (or `SIGINT`): closes the HTTP server, then the RabbitMQ connection, then exits 0.
- Logs: one JSON object per line on stdout with `time`, `level`, `service`, `msg` and, where relevant, `orderId`. Key messages: `connected to rabbitmq`, `rabbitmq unavailable, retrying`, `notification sent`.

## Run

```sh
npm ci
PORT=3003 RABBITMQ_URL=amqp://guest:guest@localhost:5672 npm start
```
