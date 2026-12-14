# Four questions — food-delivery

| Question | orders | payments | notifications |
|---|---|---|---|
| **1. Build** (command) | | | |
| **2. Artifact** (what ships) | | | |
| **3. Runtime needs** (runtime + version, env vars, port) | | | |
| **4. Connections** (talks to / is called by) | | | |

{
  "start": "node index.js"
}
{
  "node": ">=26"
}
{
  "amqplib": "2.4.4",
  "express": "5.3.0"
}
{
  "start": "node index.js"
}
{
  "amqplib": "2.4.4",
  "express": "5.3.0"
}
module payments

go 1.27.5

require github.com/rabbitmq/amqp091-go v1.17.0
3:# Every published port is bound to 127.0.0.1 only.
7:    image: rabbitmq:4.4.1-management
9:      - "127.0.0.1:15672:15672" # management UI, login guest / guest
18:    image: node:26-alpine
23:      PORT: "3001"
24:      RABBITMQ_URL: amqp://guest:guest@rabbitmq:5672
29:      - "127.0.0.1:3001:3001"
34:      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3001/health"]
41:    image: golang:1.27.5-alpine
48:      PORT: "3002"
49:      RABBITMQ_URL: amqp://guest:guest@rabbitmq:5672
54:      - "127.0.0.1:3002:3002"
59:      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3002/health"]
66:    image: node:26-alpine
70:      PORT: "3003"
71:      RABBITMQ_URL: amqp://guest:guest@rabbitmq:5672
76:      - "127.0.0.1:3003:3003"
81:      test: ["CMD", "wget", "-q", "-O", "/dev/null", "http://127.0.0.1:3003/health"]


**Event flow:** 