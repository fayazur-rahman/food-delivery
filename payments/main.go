package main

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	amqp "github.com/rabbitmq/amqp091-go"
)

const (
	exchange   = "orders"
	routingKey = "order.created"
	queue      = "payments"
	retryDelay = 3 * time.Second
)

type Payment struct {
	OrderID string `json:"orderId"`
	Status  string `json:"status"`
}

var (
	log       = slog.New(slog.NewJSONHandler(os.Stdout, nil)).With("service", "payments")
	mu        sync.Mutex
	payments  = []Payment{} // in-memory store
	connected bool
)

func setConnected(v bool) { mu.Lock(); connected = v; mu.Unlock() }

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

// handle records a payment, then acks. A redelivered event is acked without a second payment.
func handle(m amqp.Delivery) {
	var ev struct {
		OrderID string `json:"orderId"`
	}
	if err := json.Unmarshal(m.Body, &ev); err != nil || ev.OrderID == "" {
		log.Error("invalid event, discarding", "body", string(m.Body))
		m.Nack(false, false) // no requeue: a broken message would loop forever
		return
	}
	mu.Lock()
	seen := false
	for _, p := range payments {
		seen = seen || p.OrderID == ev.OrderID
	}
	if !seen {
		payments = append(payments, Payment{OrderID: ev.OrderID, Status: "paid"})
	}
	mu.Unlock()
	if !seen {
		log.Info("payment processed", "orderId", ev.OrderID)
	}
	m.Ack(false)
}

// consume declares the topology and processes messages until the connection drops or ctx ends.
func consume(ctx context.Context, conn *amqp.Connection) error {
	ch, err := conn.Channel()
	if err != nil {
		return err
	}
	if err := ch.ExchangeDeclare(exchange, "topic", true, false, false, false, nil); err != nil {
		return err
	}
	if _, err := ch.QueueDeclare(queue, true, false, false, false, nil); err != nil {
		return err
	}
	if err := ch.QueueBind(queue, routingKey, exchange, false, nil); err != nil {
		return err
	}
	if err := ch.Qos(10, 0, false); err != nil {
		return err
	}
	msgs, err := ch.Consume(queue, "", false, false, false, false, nil)
	if err != nil {
		return err
	}
	setConnected(true)
	log.Info("connected to rabbitmq")
	for {
		select {
		case <-ctx.Done():
			return nil
		case m, ok := <-msgs:
			if !ok {
				return errors.New("channel closed")
			}
			handle(m)
		}
	}
}

// run connects, consumes, and reconnects every 3s until ctx ends. It closes the connection on exit.
func run(ctx context.Context, url string) {
	for ctx.Err() == nil {
		conn, err := amqp.DialConfig(url, amqp.Config{Dial: amqp.DefaultDial(5 * time.Second)})
		if err == nil {
			err = consume(ctx, conn)
			setConnected(false)
			conn.Close() // unacked messages go back to the queue
		}
		if ctx.Err() != nil {
			return
		}
		log.Warn("rabbitmq unavailable, retrying", "error", err)
		select {
		case <-ctx.Done():
		case <-time.After(retryDelay):
		}
	}
}

func main() {
	url := os.Getenv("RABBITMQ_URL")
	if url == "" {
		log.Error("missing required env var RABBITMQ_URL")
		os.Exit(1)
	}
	port := os.Getenv("PORT")
	if port == "" {
		port = "3002"
	}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /payments", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		writeJSON(w, http.StatusOK, payments)
	})
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		ok := connected
		mu.Unlock()
		if ok {
			writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
		} else {
			writeJSON(w, http.StatusServiceUnavailable, map[string]string{"status": "unavailable"})
		}
	})
	srv := &http.Server{Addr: ":" + port, Handler: mux}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGTERM, os.Interrupt)
	defer stop()

	consumerDone := make(chan struct{})
	go func() { run(ctx, url); close(consumerDone) }()
	go func() {
		log.Info("listening", "port", port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("http server failed", "error", err.Error())
			os.Exit(1)
		}
	}()

	<-ctx.Done()
	log.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	srv.Shutdown(shutdownCtx)
	<-consumerDone // run() has closed the RabbitMQ connection
}
