'use strict';

const express = require('express');
const amqp = require('amqplib');

const SERVICE = 'notifications';
const PORT = Number(process.env.PORT || 3003);
const RABBITMQ_URL = process.env.RABBITMQ_URL;
const EXCHANGE = 'orders';
const ROUTING_KEY = 'order.created';
const QUEUE = 'notifications';
const RETRY_MS = 3000;

function log(level, msg, fields = {}) {
  console.log(JSON.stringify({ time: new Date().toISOString(), level, service: SERVICE, msg, ...fields }));
}

if (!RABBITMQ_URL) {
  log('ERROR', 'missing required env var RABBITMQ_URL');
  process.exit(1);
}

const notifications = []; // in-memory store
let conn = null;
let connected = false;
let retryTimer = null;
let stopping = false;

function handle(ch, msg) {
  if (msg === null) return ch.close().catch(() => {}); // broker cancelled us (e.g. queue deleted): reconnect and redeclare
  let event;
  try {
    event = JSON.parse(msg.content.toString());
  } catch {
    event = null;
  }
  if (!event || typeof event.orderId !== 'string') {
    log('ERROR', 'invalid event, discarding', { body: msg.content.toString().slice(0, 200) });
    return ch.nack(msg, false, false); // no requeue: a broken message would loop forever
  }
  // At-least-once delivery: a redelivered event must not create a second notification.
  if (!notifications.some((n) => n.orderId === event.orderId)) {
    notifications.push({ orderId: event.orderId, message: `Order ${event.orderId} confirmed` });
    log('INFO', 'notification sent', { orderId: event.orderId });
  }
  ch.ack(msg); // ack only after the notification is recorded
}

function scheduleRetry(err) {
  conn = null;
  connected = false;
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
    const ch = await c.createChannel();
    ch.on('error', () => {});
    ch.on('close', () => c.close().catch(() => {})); // a dead channel means: drop the connection and reconnect
    await ch.assertExchange(EXCHANGE, 'topic', { durable: true });
    await ch.assertQueue(QUEUE, { durable: true });
    await ch.bindQueue(QUEUE, EXCHANGE, ROUTING_KEY);
    await ch.prefetch(10);
    await ch.consume(QUEUE, (msg) => handle(ch, msg), { noAck: false });
    conn = c;
    connected = true;
    log('INFO', 'connected to rabbitmq');
  } catch (err) {
    if (c) c.close().catch(() => {}); // its 'close' event schedules the retry
    else scheduleRetry(err);
  }
}

const app = express();

app.get('/notifications', (req, res) => res.json(notifications));

app.get('/health', (req, res) => {
  if (connected) return res.json({ status: 'ok' });
  res.status(503).json({ status: 'unavailable' });
});

const server = app.listen(PORT, () => log('INFO', 'listening', { port: PORT }));
connect();

async function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log('INFO', 'shutting down', { signal });
  clearTimeout(retryTimer);
  await new Promise((resolve) => server.close(resolve));
  if (conn) await conn.close().catch(() => {}); // unacked messages go back to the queue
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
