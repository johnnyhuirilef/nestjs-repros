import 'reflect-metadata';
import mongoose from 'mongoose';
import { KafkaRequestSerializer } from '@nestjs/microservices/serializers/kafka-request.serializer.js';
import { MqttRecordSerializer } from '@nestjs/microservices/serializers/mqtt-record.serializer.js';
import { KafkaParser } from '@nestjs/microservices/helpers/kafka-parser.js';

// A Mongoose document, as a @MessagePattern() handler returns it after findById().
// No database connection is needed to build one.
const User = mongoose.model('User', new mongoose.Schema({ name: String, roles: [String] }));
const user = new User({ _id: '6b0acf6c7374c81c895c4675', name: 'Ada', roles: ['admin'] });

// Kafka: ServerKafka and ClientKafka serialize with KafkaRequestSerializer. Kafka carries
// the value as bytes, and the receiving side parses them with KafkaParser.
const record = new KafkaRequestSerializer().serialize(user);
const kafka = new KafkaParser().parse({ value: Buffer.from(record.value), headers: {} }).value;

// Control: MQTT (like TCP, Redis and NATS) sends JSON.stringify of the packet.
const mqtt = JSON.parse(new MqttRecordSerializer().serialize({ id: '1', response: user })).response;

console.log('A Mongoose document returned from a @MessagePattern() handler.\n');
console.log('MQTT (control) receives:', typeof mqtt, JSON.stringify(mqtt));
console.log('Kafka receives:         ', typeof kafka, JSON.stringify(kafka));

const fixed = typeof kafka === 'object' && kafka?.name === 'Ada';
console.log(
  fixed
    ? '\nRESULT: FIXED: Kafka sends the document as JSON, like MQTT.'
    : '\nRESULT: BUG: Kafka sends the toString() text of the document, not its JSON.',
);
process.exit(fixed ? 0 : 1);
