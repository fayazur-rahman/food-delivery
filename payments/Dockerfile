# Dockerfile (payments): build stage compiles one static binary; final stage = that binary alone, run as a non-root user.
FROM golang:1.27.5-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/payments .

FROM scratch
COPY --from=build /out/payments /payments
USER 65532:65532
EXPOSE 3002
ENTRYPOINT ["/payments"]