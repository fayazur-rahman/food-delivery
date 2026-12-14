'use strict';

const express = require('express');
const amqp = require('amqplib');
const { randomUUID } = require('node:crypto');

const SERVICE = 'orders';
const PORT = Number(process.env.PORT || 3001);
const RABBITMQ_URL = process.env.RABBITMQ_URL;
const EXCHANGE = 'orders';
const ROUTING_KEY = 'order.created';
const RETRY_MS = 3000;
const PUBLISH_TIMEOUT_MS = 5000;

function log(level, msg, fields = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, service: SERVICE, msg, ...fields }));
}

if (!RABBITMQ_URL) {
  log('ERROR', 'missing required env var RABBITMQ_URL');
  process.exit(1);
}

const orders = new Map(); // in-memory store: id -> order
let conn = null;
let channel = null;
let retryTimer = null;
let stopping = false;

function scheduleRetry(err) {
  conn = null;
  channel = null;
  if (stopping || retryTimer) return;
  log('WARN', 'rabbitmq unavailable, retrying', err ? { error: err.message } : {});
  retryTimer = setTimeout(() => { retryTimer = null; connect(); }, RETRY_MS);
}

async function connect() {
  let c;
  try {
    c = await amqp.connect(RABBITMQ_URL);
    c.on('error', () => {}); // a 'close' event always follows; handled there
    c.on('close', (err) => scheduleRetry(err));
    const ch = await c.createConfirmChannel(); // confirms: we only answer 201 once the broker has the event
    ch.on('error', () => {});
    ch.on('close', () => c.close().catch(() => {})); // a dead channel means: drop the connection and reconnect
    await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
    conn = c;
    channel = ch;
    log('INFO', 'connected to rabbitmq');
  } catch (err) {
    if (c) c.close().catch(() => {}); // its 'close' event schedules the retry
    else scheduleRetry(err);
  }
}

function publish(event) {
  return new Promise((resolve, reject) => {
    if (!channel) return reject(new Error('not connected'));
    const timer = setTimeout(() => reject(new Error('publish confirm timeout')), PUBLISH_TIMEOUT_MS);
    channel.publish(EXCHANGE, ROUTING_KEY, Buffer.from(JSON.stringify(event)),
      { persistent: true, contentType: 'application/json' },
      (err) => { clearTimeout(timer); err ? reject(err) : resolve(); });
  });
}

const app = express();
app.use(express.json());

app.post('/orders', async (req, res) => {
  const { item, quantity } = req.body || {};
  if (typeof item !== 'string' || item.trim() === '' || !Number.isInteger(quantity) || quantity <= 0) {
    return res.status(400).json({ error: 'body must be {"item": non-empty string, "quantity": integer > 0}' });
  }
  const order = { id: randomUUID(), item, quantity, status: 'created', createdAt: new Date().toISOString() };
  try {
    await publish({ orderId: order.id, item, quantity, createdAt: order.createdAt });
  } catch (err) {
    log('ERROR', 'event publish failed', { orderId: order.id, error: err.message });
    return res.status(503).json({ error: 'message broker unavailable' });
  }
  log('INFO', 'event published', { orderId: order.id });
  orders.set(order.id, order);
  log('INFO', 'order created', { orderId: order.id });
  res.status(201).json(order);
});

app.get('/orders/:id', (req, res) => {
  const order = orders.get(req.params.id);
  if (!order) return res.status(404).json({ error: 'order not found' });
  res.json(order);
});

app.get('/health', (req, res) => {
  if (channel) return res.json({ status: 'ok' });
  res.status(503).json({ status: 'unavailable' });
});

// Malformed JSON and other request errors: 400 instead of Express's HTML error page.
app.use((err, req, res, next) => {
  res.status(err.status && err.status < 500 ? err.status : 500).json({ error: err.message });
});

const server = app.listen(PORT, () => log('INFO', 'listening', { port: PORT }));
connect();

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log('INFO', 'shutting down', { signal });
  clearTimeout(retryTimer);
  await new Promise((resolve) => server.close(resolve));
  if (conn) await conn.close().catch(() => {});
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
