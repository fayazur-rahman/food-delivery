# k8s — food-delivery on a local kind cluster

Manifests: `rabbitmq.yaml` (temporary, replaced by the Helm chart), `orders.yaml`, `payments.yaml`, `notifications.yaml` (Deployment + Service each; Service port 80 → container 300x).

Images: `689330778407.dkr.ecr.us-east-1.amazonaws.com/food-delivery/<service>:186c341`.

## Run it
1. `kind create cluster --config ~/projects/devops-foundations/k8s/kind-lab.yaml`
2. Secrets (**not in Git**):
   - `PASS=$(openssl rand -hex 16)` then `kubectl create secret generic rabbitmq --from-literal=username=food --from-literal=password="$PASS" --from-literal=url="amqp://food:$PASS@rabbitmq:5672"`
   - `kubectl create secret docker-registry ecr-pull --docker-server=689330778407.dkr.ecr.us-east-1.amazonaws.com --docker-username=AWS --docker-password="$(aws ecr get-login-password --region us-east-1)"` (the token lasts 12 h)
3. `kubectl apply -f k8s/rabbitmq.yaml`, wait for `kubectl rollout status deployment/rabbitmq`, then `kubectl apply -f k8s/orders.yaml -f k8s/payments.yaml -f k8s/notifications.yaml`.

Probes: readiness = `/health` (connected to RabbitMQ), liveness = TCP on the app's port. `replicas: 1`: state is in memory.
