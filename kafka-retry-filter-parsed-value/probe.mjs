import 'reflect-metadata';
import { createRequire } from 'node:module';
import { Catch, Controller, Inject, Injectable, Logger, Module, UseFilters } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { EventPattern, KafkaContext, ServerKafka } from '@nestjs/microservices';

// The record encoder that kafkajs runs on each message of producer.send(),
// before anything goes to the network, and its decoder for the consumer side.
const require = createRequire(import.meta.url);
const encodeRecord = require('kafkajs/src/protocol/recordBatch/record/v0/index.js');
const Decoder = require('kafkajs/src/protocol/decoder.js');
const decodeRecord = require('kafkajs/src/protocol/recordBatch/record/v0/decoder.js');

// The filter of the docs ("Custom exception handling"), as is, without the types.
class KafkaMaxRetryExceptionFilter {
  logger = new Logger(KafkaMaxRetryExceptionFilter.name);

  constructor(producer, maxRetries, skipHandler) {
    this.producer = producer;
    this.maxRetries = maxRetries;
    this.skipHandler = skipHandler;
  }

  async catch(exception, host) {
    const kafkaContext = host.switchToRpc().getContext();
    const message = kafkaContext.getMessage();
    const currentRetryCount = this.getRetryCountFromContext(kafkaContext);

    if (currentRetryCount >= this.maxRetries) {
      this.logger.warn(
        `Max retries (${this.maxRetries}) exceeded for message: ${JSON.stringify(message)}`,
      );

      if (this.skipHandler) {
        try {
          await this.skipHandler(message);
        } catch (err) {
          this.logger.error('Error in skipHandler:', err);
        }
      }

      try {
        await this.commitOffset(kafkaContext);
      } catch (commitError) {
        this.logger.error('Failed to commit offset:', commitError);
      }
      return; // Stop propagating the exception
    }

    // Republish the message to the same topic with incremented retry count
    try {
      await this.republishWithRetry(kafkaContext, currentRetryCount + 1);
      await this.commitOffset(kafkaContext);
    } catch (republishError) {
      this.logger.error('Failed to republish message for retry:', republishError);
      // Rethrow so that KafkaJS retries the message
      throw exception;
    }
  }

  getRetryCountFromContext(context) {
    const headers = context.getMessage().headers || {};
    const retryHeader = headers['retry-count'];
    if (!retryHeader) {
      return 0;
    }
    // Header values are Buffers, so convert to string first
    const value = Buffer.isBuffer(retryHeader) ? retryHeader.toString() : String(retryHeader);
    return parseInt(value, 10) || 0;
  }

  async republishWithRetry(context, retryCount) {
    const topic = context.getTopic();
    const message = context.getMessage();

    await this.producer.send({
      topic,
      messages: [
        {
          key: message.key,
          value: message.value,
          headers: {
            ...message.headers,
            'retry-count': retryCount.toString(),
          },
        },
      ],
    });
  }

  async commitOffset(context) {
    const consumer = context.getConsumer();
    if (!consumer) {
      throw new Error('Consumer instance is not available from KafkaContext.');
    }

    const topic = context.getTopic();
    const partition = context.getPartition();
    const message = context.getMessage();
    const offset = message.offset;

    if (!topic || partition === undefined || offset === undefined) {
      throw new Error('Incomplete Kafka message context for committing offset.');
    }

    await consumer.commitOffsets([
      {
        topic,
        partition,
        // When committing an offset, commit the next number (i.e., current offset + 1)
        offset: (Number(offset) + 1).toString(),
      },
    ]);
  }
}
Reflect.decorate([Catch()], KafkaMaxRetryExceptionFilter);

class AppKafkaRetryFilter extends KafkaMaxRetryExceptionFilter {
  constructor(producer) {
    super(producer, 5); // maxRetries = 5
  }
}
Reflect.decorate([Injectable()], AppKafkaRetryFilter);
Inject('KAFKA_PRODUCER')(AppKafkaRetryFilter, undefined, 0);

let handlerRuns = 0;
class MyEventHandler {
  async handleEvent() {
    handlerRuns++;
    throw new Error('processing failed');
  }
}
Reflect.decorate([EventPattern('orders')], MyEventHandler.prototype, 'handleEvent',
  Object.getOwnPropertyDescriptor(MyEventHandler.prototype, 'handleEvent'));
Reflect.decorate([Controller(), UseFilters(AppKafkaRetryFilter)], MyEventHandler);

// One partition of the topic "orders". The producer runs the kafkajs record
// encoder on each message, as producer.send() does, and appends it to the log.
const log = [];
const producer = {
  async send({ messages }) {
    for (const m of messages) {
      const record = encodeRecord({ offsetDelta: 0, timestampDelta: 0, ...m });
      const decoder = new Decoder(record.buffer);
      decoder.readVarInt();
      const decoded = decodeRecord(decoder, { firstOffset: String(log.length), firstTimestamp: '0', magicByte: 2 });
      log.push({ ...decoded, offset: String(log.length) });
    }
  },
};
let committed = 0;
const consumer = {
  async commitOffsets([{ offset }]) { committed = Number(offset); },
  async disconnect() {},
};

class AppModule {}
Reflect.decorate([Module({
  controllers: [MyEventHandler],
  providers: [AppKafkaRetryFilter, { provide: 'KAFKA_PRODUCER', useValue: producer }],
})], AppModule);

const lines = [];
let filterError;
const logger = {
  log() {}, debug() {}, verbose() {}, fatal() {},
  warn: (msg, ctx) => lines.push(`  ${ctx}: ${String(msg).slice(0, 70)}...`),
  error: (msg, err) => { filterError = `${msg} ${err?.code ?? err}`; },
};
const server = new ServerKafka({ client: { brokers: ['localhost:9092'] } });
const app = await NestFactory.createMicroservice(AppModule, { strategy: server, logger });
await app.init();
server.consumer = consumer; // set by listen(), which this script does not call

// The consumer loop: kafkajs gives each message of the partition to
// handleMessage(), and redelivers the same message when it rejects.
async function consume(maxDeliveries) {
  let deliveries = 0;
  for (let offset = 0; offset < log.length && deliveries < maxDeliveries; ) {
    deliveries++;
    const { key, value, headers } = log[offset];
    const retry = headers['retry-count']?.toString() ?? '-';
    filterError = undefined;
    try {
      await server.handleMessage({
        topic: 'orders', partition: 0, heartbeat: async () => {},
        message: { key, value, headers, offset: String(offset), timestamp: '0' },
      });
      lines.push(`  delivery ${deliveries}: offset ${offset}, retry-count ${retry}, committed`);
      offset = committed;
    } catch {
      lines.push(`  delivery ${deliveries}: offset ${offset}, retry-count ${retry}, rejected (${filterError}), kafkajs redelivers it`);
    }
  }
}

async function run(label, value, headers = {}, key = 'order-7') {
  log.length = 0; lines.length = 0; committed = 0; handlerRuns = 0;
  await producer.send({ topic: 'orders', messages: [{ key, value, headers }] });
  await consume(8);
  const shown = Object.keys(headers).length ? ` and header source ${headers.source}` : '';
  console.log(`${label}, key ${key}, value ${value}${shown}:`);
  // Consecutive deliveries that are the same apart from their number are folded
  const folded = [];
  let first, last, same;
  for (const line of [...lines, '']) {
    const body = line.replace(/^  delivery \d+: /, '');
    if (same !== undefined && body === same) { last = line.match(/\d+/)[0]; continue; }
    if (last) folded.push(`  deliveries ${first + 1} to ${last}: the same`);
    if (line) folded.push(line);
    same = line.startsWith('  delivery ') && line.includes('rejected') ? body : undefined;
    first = same !== undefined ? Number(line.match(/\d+/)[0]) : undefined;
    last = undefined;
  }
  console.log(folded.join('\n'));
  console.log(`  handler runs: ${handlerRuns}, messages in the topic: ${log.length}\n`);
  return republishedAsIs(log, { key, value, headers });
}

// The filter worked when the topic holds the message and maxRetries copies of
// it, each with its key, value and headers as sent, and retry-count 1, 2, ...
function republishedAsIs(messages, original) {
  const { maxRetries } = app.get(AppKafkaRetryFilter);
  return (
    messages.length === maxRetries + 1 &&
    messages.every(
      (message, index) =>
        message.key?.toString() === original.key &&
        message.value?.toString() === original.value &&
        Object.entries(original.headers).every(([name, header]) => message.headers[name]?.toString() === header) &&
        message.headers['retry-count']?.toString() === (index === 0 ? undefined : String(index)),
    )
  );
}

console.log('An @EventPattern() handler that always throws, with the KafkaMaxRetryExceptionFilter of the docs (maxRetries 5).\nEach case stops after 8 deliveries.\n');
const controlRepublished = await run('Control, a text value', 'order 7');
const jsonMessages = await run('A JSON value', '{"orderId":7}');
const jsonHeaderMessages = await run('A text value with a JSON header', 'order 7', { source: '{"app":"web"}' });
const jsonKeyMessages = await run('A text value with a JSON key', 'order 7', {}, '{"orderId":7}');
await app.close();

if (!controlRepublished) throw new Error('The control was not republished as expected');
const fixed = jsonMessages && jsonHeaderMessages && jsonKeyMessages;
console.log(
  fixed
    ? 'RESULT: FIXED: the JSON messages are republished 5 times, then skipped.'
    : 'RESULT: BUG: the filter cannot republish a message with a JSON value, header or key, so kafkajs keeps redelivering it and retry-count stays unset.',
);
process.exit(fixed ? 0 : 1);
