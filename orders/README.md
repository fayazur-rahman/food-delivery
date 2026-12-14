# orders

Accepts new orders over HTTP, keeps them in memory, and publishes an `order.created` event to RabbitMQ for every order it accepts.

An order is stored only after RabbitMQ has confirmed it received the event (publisher confirms). If the broker is down or does not confirm within 5 seconds, the request gets `503` and nothing is stored.

Stack: Node.js 26 LTS, Express 5, amqplib. State is in memory and is lost on restart.

## Environment variables

| Variable | Required | Default | Example |
|---|---|---|---|
| `PORT` | no | `3001` | `3001` |
| `RABBITMQ_URL` | yes | none (exits 1 if missing) | `amqp://guest:guest@rabbitmq:5672` |

## Port

`3001`

## Endpoints

| Method | Path | Responses |
|---|---|---|
| `POST` | `/orders` | Body `{"item": "pizza", "quantity": 2}`. `201` with the order `{"id", "item", "quantity", "status": "created", "createdAt"}`; `400` if `item` is not a non-empty string or `quantity` is not an integer > 0, or the body is not valid JSON; `503` if RabbitMQ is unavailable |
| `GET` | `/orders/:id` | `200` with the order, `404` if unknown |
| `GET` | `/health` | `200 {"status":"ok"}` while connected to RabbitMQ, `503 {"status":"unavailable"}` when not |

## Messaging

- Declares the durable topic exchange `orders`.
- Publishes persistent JSON messages with routing key `order.created` and body `{"orderId", "item", "quantity", "createdAt"}`.

## Behaviour

- RabbitMQ unreachable at startup or lost later: logs `rabbitmq unavailable, retrying` and retries every 3 s. The HTTP server keeps running; `/health` returns 503 until reconnected.
- `SIGTERM` (or `SIGINT`): closes the HTTP server, then the RabbitMQ connection, then exits 0.
- Logs: one JSON object per line on stdout with `time`, `level`, `service`, `msg` and, where relevant, `orderId`. Key messages: `connected to rabbitmq`, `rabbitmq unavailable, retrying`, `event published`, `order created`.

## Run

```sh
npm ci
PORT=3001 RABBITMQ_URL=amqp://guest:guest@localhost:5672 npm start
```

Try it:

```sh
curl -i -X POST localhost:3001/orders -H 'content-type: application/json' -d '{"item":"pizza","quantity":2}'
curl -i localhost:3001/orders/<id>
```
