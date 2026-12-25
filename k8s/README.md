# k8s — food-delivery on a local kind cluster

- RabbitMQ: the CloudPirates Helm chart (official `rabbitmq:4.4.1-management` image), our settings in `rabbitmq-values.yaml`. StatefulSet `rabbitmq-0` with a 1Gi PVC.
- `orders.yaml`, `payments.yaml`, `notifications.yaml`: Deployment + Service each (Service port 80 → container 300x). Images `689330778407.dkr.ecr.us-east-1.amazonaws.com/food-delivery/<service>:186c341`.

## Run it
1. `kind create cluster --config ~/projects/devops-foundations/k8s/kind-lab.yaml` (Docker MTU must be 1480 on this laptop: `/etc/docker/daemon.json`).
2. Secrets (**not in Git**):
   - `PASS=$(openssl rand -hex 16)` then `kubectl create secret generic rabbitmq --from-literal=username=food --from-literal=password="$PASS" --from-literal=url="amqp://food:$PASS@rabbitmq:5672" --from-literal=erlang-cookie="$(openssl rand -hex 32)"`
   - `kubectl create secret docker-registry ecr-pull --docker-server=689330778407.dkr.ecr.us-east-1.amazonaws.com --docker-username=AWS --docker-password="$(aws ecr get-login-password --region us-east-1)"` (the token lasts 12 h)
3. `helm install rabbitmq oci://registry-1.docker.io/cloudpirates/rabbitmq --version 0.21.35 -f k8s/rabbitmq-values.yaml --wait`
4. `kubectl apply -f k8s/orders.yaml -f k8s/payments.yaml -f k8s/notifications.yaml`

Probes: readiness = `/health` (connected to RabbitMQ), liveness = TCP on the app's port. `replicas: 1`: state is in memory.
`helm uninstall rabbitmq` keeps the PVC (and its queues): `kubectl delete pvc data-rabbitmq-0` to really start over.
