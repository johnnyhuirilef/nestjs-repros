# A Mongoose document is sent over Kafka as its `toString()` text

In `@nestjs/microservices` 12.6.3, `KafkaRequestSerializer` sends an object that has its own `toString()` as that text, even when the object also has a `toJSON()`. A Mongoose document has both, so a `@MessagePattern()` handler that returns one over Kafka sends `{ name: 'Ada', ... new ObjectId(...) }`, which is not JSON. The client gets a string. MQTT, TCP, Redis and NATS send `JSON.stringify` of the packet, so they send the JSON of the document.

The script builds a Mongoose document without a database. It serializes the document with `KafkaRequestSerializer` and parses the bytes with `KafkaParser`, as `ServerKafka` and `ClientKafka` do. MQTT is the control.

## Run

```bash
npm install
npm run repro
```

## Output

On Node 26.13.1, macOS:

```
A Mongoose document returned from a @MessagePattern() handler.

MQTT (control) receives: object {"name":"Ada","roles":["admin"],"_id":"6b0acf6c7374c81c895c4675"}
Kafka receives:          string "{\n  name: 'Ada',\n  roles: [ 'admin' ],\n  _id: new ObjectId('6b0acf6c7374c81c895c4675')\n}"

RESULT: BUG: Kafka sends the toString() text of the document, not its JSON.
```

The exit code is 1. When the bug is fixed, Kafka receives the same object as MQTT, the script prints `RESULT: FIXED` and exits with 0.
