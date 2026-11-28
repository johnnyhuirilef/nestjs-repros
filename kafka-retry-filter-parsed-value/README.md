# The Kafka retry filter of the docs cannot republish a JSON message

The `KafkaMaxRetryExceptionFilter` example in the Kafka docs ("Custom exception handling") republishes `message.key`, `message.value` and `message.headers` from `KafkaContext.getMessage()`. That message is already parsed by Nest, so a value, a key or a header that reads as JSON is an object. kafkajs sends only strings and Buffers, so `producer.send()` throws `ERR_INVALID_ARG_TYPE`. The filter logs "Failed to republish message for retry" and rethrows, and kafkajs keeps redelivering the same message. `retry-count` is never set.

The script runs a Nest microservice with `ServerKafka` (12.6.3), an `@EventPattern()` handler that always throws, and the filter of the docs, copied as is without the types, with `maxRetries` 5. It does not need a broker:

- It calls `app.init()`, not `listen()`, and gives each message to `ServerKafka.handleMessage()`, as the kafkajs consumer does. When `handleMessage()` rejects, it delivers the same message again, as kafkajs does.
- The producer of the filter runs the kafkajs 2.2.4 record encoder on each message, which is what `producer.send()` does before it writes to the network. Then it appends the message to an in-memory topic.

A text message with a text key is the control.

## Run

```bash
npm install
npm run repro
```

## Output

On Node 26.13.1, macOS:

```
An @EventPattern() handler that always throws, with the KafkaMaxRetryExceptionFilter of the docs (maxRetries 5).
Each case stops after 8 deliveries.

Control, a text value, key order-7, value order 7:
  delivery 1: offset 0, retry-count -, committed
  delivery 2: offset 1, retry-count 1, committed
  delivery 3: offset 2, retry-count 2, committed
  delivery 4: offset 3, retry-count 3, committed
  delivery 5: offset 4, retry-count 4, committed
  KafkaMaxRetryExceptionFilter: Max retries (5) exceeded for message: {"key":"order-7","value":"order ...
  delivery 6: offset 5, retry-count 5, committed
  handler runs: 6, messages in the topic: 6

A JSON value, key order-7, value {"orderId":7}:
  delivery 1: offset 0, retry-count -, rejected (Failed to republish message for retry: ERR_INVALID_ARG_TYPE), kafkajs redelivers it
  deliveries 2 to 8: the same
  handler runs: 8, messages in the topic: 1

A text value with a JSON header, key order-7, value order 7 and header source {"app":"web"}:
  delivery 1: offset 0, retry-count -, rejected (Failed to republish message for retry: ERR_INVALID_ARG_TYPE), kafkajs redelivers it
  deliveries 2 to 8: the same
  handler runs: 8, messages in the topic: 1

A text value with a JSON key, key {"orderId":7}, value order 7:
  delivery 1: offset 0, retry-count -, rejected (Failed to republish message for retry: ERR_INVALID_ARG_TYPE), kafkajs redelivers it
  deliveries 2 to 8: the same
  handler runs: 8, messages in the topic: 1

RESULT: BUG: the filter cannot republish a message with a JSON value, header or key, so kafkajs keeps redelivering it and retry-count stays unset.
```

The exit code is 1. When the example is fixed, the JSON messages are republished 5 times and then skipped, like the control, and the script prints `RESULT: FIXED` and exits with 0.
