import { mskIamOptions } from './msk-iam';
import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  OnApplicationBootstrap,
} from '@nestjs/common';
import {
  Consumer,
  Producer,
  type Message,
  MessagesStream,
  type ConsumerOptions,
  type ProducerOptions,
  type SASLOptions as PlatformaticSASLOptions,
} from '@platformatic/kafka';
import { KafkaHandlerRegistry } from './kafka-handler.registry';
import { LoggerService } from '../global/logger.service';
import {
  KAFKA_CONSUMER_MAX_BYTES,
  KAFKA_TIMING_DEFAULTS,
} from './kafka.constants';

/**
 * Keeps a detached Kafka emitter from escalating a later `error` event into an
 * uncaught process exception after its asynchronous close has already failed.
 *
 * The close failure itself is logged before this listener is installed.
 *
 * @returns Nothing.
 */
const ignoreDetachedKafkaError = (): void => undefined;

export enum KafkaConnectionState {
  disabled = 'disabled',
  initializing = 'initializing',
  ready = 'ready',
  reconnecting = 'reconnecting',
  failed = 'failed',
}

export interface KafkaHealthStatus {
  state: KafkaConnectionState;
  reconnectAttempts: number;
  reason?: string;
}

export type KafkaSaslMechanism =
  | 'plain'
  | 'scram-sha-256'
  | 'scram-sha-512'
  | 'oauthbearer';

export interface KafkaSaslOptions {
  mechanism: KafkaSaslMechanism;
  username?: string;
  password?: string;
  token?: string;
}

export interface KafkaModuleOptions {
  brokers: string[];
  clientId: string;
  groupId: string;
  ssl?: boolean;
  sasl?: KafkaSaslOptions;
  connectionTimeout?: number;
  requestTimeout?: number;
  brokerTimeout?: number;
  sessionTimeout?: number;
  heartbeatInterval?: number;
  maxWaitTime?: number;
  retry?: {
    retries: number;
    initialRetryTime: number;
    maxRetryTime: number;
  };
  dlq?: {
    enabled: boolean;
    topicSuffix: string;
    maxRetries: number;
  };
  disabled?: boolean;
}

@Injectable()
export class KafkaConsumerService
  implements OnModuleInit, OnModuleDestroy, OnApplicationBootstrap
{
  private consumer?: Consumer<Buffer, Buffer, Buffer, Buffer>;
  private producer?: Producer<Buffer, Buffer, Buffer, Buffer>;
  private stream?: MessagesStream<Buffer, Buffer, Buffer, Buffer>;
  private consumerLoop?: Promise<void>;
  private logger: LoggerService;
  private messageRetryCount: Map<string, number> = new Map();
  private readonly isDisabled: boolean;
  private kafkaState: KafkaConnectionState;
  private kafkaFailureReason?: string;
  private reconnectionTask?: Promise<void>;
  private reconnectRequested = false;
  private queuedKafkaFailureReason?: string;
  private reconnectCandidateActive = false;
  private kafkaReconnectAttempts = 0;
  private isShuttingDown = false;

  /**
   * Handles terminal errors emitted by the Platformatic consumer client.
   *
   * Consumer-level errors are separate from MessagesStream errors. Routing
   * them through the service failure handler ensures a stale coordinator or
   * failed group rejoin rebuilds both Kafka clients.
   *
   * @param error The terminal consumer client error.
   * @returns Nothing; reconnection is scheduled asynchronously.
   */
  private readonly consumerErrorListener = (error: Error): void => {
    this.handleKafkaFailure('Kafka consumer client error', error);
  };

  /**
   * Handles terminal errors emitted by the Platformatic producer client.
   *
   * The producer and consumer share one lifecycle in this service, so a
   * terminal producer error also recreates both clients.
   *
   * @param error The terminal producer client error.
   * @returns Nothing; reconnection is scheduled asynchronously.
   */
  private readonly producerErrorListener = (error: Error): void => {
    this.handleKafkaFailure('Kafka producer client error', error);
  };

  constructor(
    private readonly options: KafkaModuleOptions,
    private readonly handlerRegistry: KafkaHandlerRegistry,
  ) {
    this.logger = LoggerService.forRoot('KafkaConsumerService');
    this.validateTimingOptions();
    this.isDisabled = options.disabled ?? false;
    this.kafkaState = this.isDisabled
      ? KafkaConnectionState.disabled
      : KafkaConnectionState.initializing;
  }

  onModuleInit() {
    if (this.isDisabled) {
      this.logger.warn(
        'Kafka consumer disabled via DISABLE_KAFKA environment variable.',
      );
      return;
    }
    this.connect();
  }

  async onApplicationBootstrap() {
    if (this.isDisabled) {
      return;
    }
    await this.startConsumer();
  }

  async onModuleDestroy() {
    if (this.isDisabled) {
      return;
    }
    this.isShuttingDown = true;

    if (this.reconnectionTask) {
      try {
        await this.reconnectionTask;
      } catch (error) {
        const trace =
          error instanceof Error
            ? (error.stack ?? error.message)
            : String(error);
        this.logger.error(
          'Kafka reconnection task failed during shutdown',
          trace,
        );
      }
    }

    await this.disconnect();
    this.kafkaState = KafkaConnectionState.disabled;
  }

  connect(): void {
    try {
      this.consumer = new Consumer(this.createConsumerOptions());
      this.producer = new Producer(this.createProducerOptions());

      this.consumer.on('error', this.consumerErrorListener);
      this.producer.on('error', this.producerErrorListener);

      this.logger.log('Kafka consumer and producer initialized successfully');
    } catch (error) {
      const trace =
        error instanceof Error ? (error.stack ?? error.message) : String(error);
      this.logger.error('Failed to initialize Kafka client', trace);
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    const stream = this.stream;
    this.stream = undefined;

    if (stream) {
      let streamClosed = false;

      try {
        await stream.close();
        streamClosed = true;
      } catch (error) {
        const trace =
          error instanceof Error
            ? (error.stack ?? error.message)
            : String(error);
        this.logger.error('Error during Kafka stream disconnect', trace);
      } finally {
        stream.removeAllListeners();

        if (!streamClosed) {
          stream.on('error', ignoreDetachedKafkaError);
        }
      }
    }

    const consumerLoop = this.consumerLoop;
    this.consumerLoop = undefined;

    if (consumerLoop) {
      try {
        await consumerLoop;
      } catch (error) {
        const trace =
          error instanceof Error
            ? (error.stack ?? error.message)
            : String(error);
        this.logger.error('Kafka consumer loop terminated with error', trace);
      }
    }

    const consumer = this.consumer;
    this.consumer = undefined;

    if (consumer) {
      let consumerClosed = false;

      try {
        await Promise.resolve(consumer.close(true));
        consumerClosed = true;
        this.logger.log('Kafka consumer disconnected successfully');
      } catch (error) {
        const trace =
          error instanceof Error
            ? (error.stack ?? error.message)
            : String(error);
        this.logger.error('Error during Kafka consumer disconnect', trace);
      } finally {
        if (!consumerClosed) {
          consumer.on('error', ignoreDetachedKafkaError);
        }

        consumer.removeListener('error', this.consumerErrorListener);
      }
    }

    const producer = this.producer;
    this.producer = undefined;

    if (producer) {
      let producerClosed = false;

      try {
        await Promise.resolve(producer.close());
        producerClosed = true;
        this.logger.log('Kafka producer disconnected successfully');
      } catch (error) {
        const trace =
          error instanceof Error
            ? (error.stack ?? error.message)
            : String(error);
        this.logger.error('Error during Kafka producer disconnect', trace);
      } finally {
        if (!producerClosed) {
          producer.on('error', ignoreDetachedKafkaError);
        }

        producer.removeListener('error', this.producerErrorListener);
      }
    }
  }

  subscribeToTopics(): void {
    const topics = this.handlerRegistry.getAllTopics();

    if (topics.length === 0) {
      this.logger.warn(
        'No topics registered for subscription. Skipping Kafka initialization.',
      );
      return;
    }

    this.logger.log({
      message: 'Kafka topics registered for consumption',
      topics,
    });
  }

  /**
   * Starts the registered topic stream for the current Kafka clients.
   *
   * Reconnect attempts defer the ready transition until the replacement client
   * has survived startup without emitting a terminal client error.
   * Committed mode resumes the consumer group's durable offsets after restart;
   * latest fallback prevents historical replay when a topic has no committed
   * offset yet, including the first deployment of a newly registered handler.
   *
   * @param updateHealth Whether this method should mark Kafka health as ready.
   * @returns A promise that resolves after the stream and processing loop start.
   */
  private async startConsumer(updateHealth = true): Promise<void> {
    if (!this.consumer || !this.producer) {
      throw new Error('Kafka consumer is not initialized');
    }

    const topics = this.handlerRegistry.getAllTopics();

    if (topics.length === 0) {
      this.logger.warn(
        'No topics registered for subscription. Skipping Kafka consumer start.',
      );
      return;
    }

    try {
      await this.producer.connectToBrokers(null);

      this.stream = await this.consumer.consume({
        topics,
        autocommit: false,
        mode: 'committed',
        fallbackMode: 'latest',
      });

      this.stream.on('error', (error) => {
        this.handleKafkaFailure('Kafka consumer stream error', error);
      });

      this.consumerLoop = this.consumeStream(this.stream);

      if (updateHealth) {
        this.kafkaState = KafkaConnectionState.ready;
        this.kafkaFailureReason = undefined;
        this.kafkaReconnectAttempts = 0;
      }

      this.logger.log('Kafka consumer started successfully');
    } catch (error) {
      const trace =
        error instanceof Error ? (error.stack ?? error.message) : String(error);
      this.logger.error('Failed to start Kafka consumer', trace);
      throw error;
    }
  }

  private async consumeStream(
    stream: MessagesStream<Buffer, Buffer, Buffer, Buffer>,
  ): Promise<void> {
    try {
      for await (const message of stream) {
        await this.processMessage(message.topic, message.partition, message);
      }
    } catch (error) {
      this.handleKafkaFailure('Kafka consumer stream processing failed', error);
    }
  }

  async processMessage(
    topic: string,
    partition: number,
    message: Message<Buffer, Buffer, Buffer, Buffer>,
  ): Promise<void> {
    const startTime = Date.now();
    const offsetString = message.offset.toString();
    const messageKey = `${topic}-${partition}-${offsetString}`;

    this.logger.log({
      message: 'Received Kafka message',
      topic,
      partition,
      offset: offsetString,
      timestamp: message.timestamp?.toString(),
    });

    const handler = this.handlerRegistry.getHandler(topic);

    if (!handler) {
      this.logger.warn(`No handler registered for topic: ${topic}`);
      await this.commitMessage(message);
      return;
    }

    let payload: any = null;

    if (message.value) {
      try {
        payload = JSON.parse(message.value.toString());
      } catch (parseError) {
        const trace =
          parseError instanceof Error
            ? (parseError.stack ?? parseError.message)
            : String(parseError);
        this.logger.error(
          `Failed to parse message payload for topic ${topic}`,
          trace,
        );
        await this.sendToDLQ(topic, message, 'Parse error');
        await this.commitMessage(message);
        return;
      }
    }

    this.logger.log({
      message: 'Processing message with handler',
      topic,
      handlerName: handler.constructor.name,
    });

    let attempt = this.messageRetryCount.get(messageKey) ?? 0;

    while (true) {
      try {
        await handler.handle(payload);
        this.messageRetryCount.delete(messageKey);

        const processingTime = Date.now() - startTime;
        this.logger.log({
          message: 'Message processed successfully',
          topic,
          processingTime: `${processingTime}ms`,
        });

        await this.commitMessage(message);
        return;
      } catch (error) {
        const processingTime = Date.now() - startTime;
        this.logger.error({
          message: 'Failed to process message',
          topic,
          error: (error as Error).message,
          attempt: attempt + 1,
          processingTime: `${processingTime}ms`,
        });

        const shouldRetry = await this.handleFailedMessage(
          topic,
          message,
          error as Error,
          messageKey,
          attempt,
        );

        if (!shouldRetry) {
          this.messageRetryCount.delete(messageKey);
          await this.commitMessage(message);
          return;
        }

        attempt += 1;
        this.messageRetryCount.set(messageKey, attempt);

        await this.wait(this.getRetryDelay(attempt));
      }
    }
  }

  private async handleFailedMessage(
    topic: string,
    message: Message<Buffer, Buffer, Buffer, Buffer>,
    error: Error,
    messageKey: string,
    currentRetryCount: number,
  ): Promise<boolean> {
    const maxRetries = this.options.dlq?.maxRetries || 3;

    if (currentRetryCount < maxRetries) {
      this.logger.warn({
        message: `Message processing failed, retry ${currentRetryCount + 1}/${maxRetries}`,
        topic,
        messageKey,
        error: error.message,
      });

      return true;
    }

    if (this.options.dlq?.enabled) {
      this.logger.error({
        message: `Message processing failed after ${maxRetries} retries, sending to DLQ`,
        topic,
        messageKey,
        error: error.message,
      });
      await this.sendToDLQ(topic, message, error.message);
    } else {
      this.logger.error({
        message: `Message processing failed after ${maxRetries} retries; DLQ is disabled`,
        topic,
        messageKey,
        error: error.message,
      });
    }
    return false;
  }

  private async sendToDLQ(
    originalTopic: string,
    message: Message<Buffer, Buffer, Buffer, Buffer>,
    errorReason: string,
  ): Promise<void> {
    if (!this.options.dlq?.enabled || !this.producer) {
      return;
    }

    try {
      const dlqTopic = `${originalTopic}${this.options.dlq.topicSuffix}`;

      const dlqMessage = {
        originalTopic,
        originalPartition: message.partition,
        originalOffset: message.offset.toString(),
        originalTimestamp: message.timestamp?.toString(),
        originalKey: message.key?.toString(),
        originalValue: message.value?.toString(),
        errorReason,
        failedAt: new Date().toISOString(),
        headers: this.extractHeaders(message),
      };

      await this.producer.send({
        messages: [
          {
            topic: dlqTopic,
            key: message.key,
            value: Buffer.from(JSON.stringify(dlqMessage)),
            headers: this.buildProducerHeaders(message, {
              originator: 'review-api-v6',
              'dlq-original-topic': originalTopic,
              'dlq-error-reason': errorReason,
              'dlq-failed-at': new Date().toISOString(),
            }),
          },
        ],
      });

      this.logger.log({
        message: 'Message sent to DLQ',
        originalTopic,
        dlqTopic,
        errorReason,
      });
    } catch (dlqError) {
      this.logger.error({
        message: 'Failed to send message to DLQ',
        originalTopic,
        errorReason,
        dlqError:
          dlqError instanceof Error ? dlqError.message : String(dlqError),
      });
    }
  }

  private extractHeaders(
    message: Message<Buffer, Buffer, Buffer, Buffer>,
  ): Record<string, string> {
    const headers: Record<string, string> = {};

    for (const [headerKey, headerValue] of message.headers.entries()) {
      headers[headerKey.toString()] = headerValue.toString();
    }

    return headers;
  }

  private buildProducerHeaders(
    message: Message<Buffer, Buffer, Buffer, Buffer>,
    extras: Record<string, string>,
  ): Record<string, Buffer> {
    const headers: Record<string, Buffer> = {};

    for (const [headerKey, headerValue] of message.headers.entries()) {
      headers[headerKey.toString()] = headerValue;
    }

    for (const [key, value] of Object.entries(extras)) {
      headers[key] = Buffer.from(value);
    }

    return headers;
  }

  private async commitMessage(
    message: Message<Buffer, Buffer, Buffer, Buffer>,
  ): Promise<void> {
    try {
      await message.commit();
    } catch (commitError) {
      const error =
        commitError instanceof Error
          ? commitError
          : new Error(String(commitError));
      this.handleKafkaFailure('Failed to commit message offset', error);
    }
  }

  getKafkaStatus(): KafkaHealthStatus {
    return {
      state: this.kafkaState,
      reconnectAttempts: this.kafkaReconnectAttempts,
      reason: this.kafkaFailureReason,
    };
  }

  private handleKafkaFailure(context: string, error: unknown): void {
    if (this.isDisabled || this.isShuttingDown) {
      return;
    }

    const queueAfterCurrentReconnect =
      this.reconnectionTask !== undefined &&
      (this.reconnectCandidateActive ||
        this.kafkaState === KafkaConnectionState.ready);
    const trace =
      error instanceof Error ? (error.stack ?? error.message) : String(error);

    this.logger.error(context, trace);
    this.kafkaFailureReason = trace;

    if (this.kafkaState !== KafkaConnectionState.reconnecting) {
      this.kafkaState = KafkaConnectionState.reconnecting;
    }

    void this.scheduleReconnect(queueAfterCurrentReconnect);
  }

  /**
   * Starts or reuses the shared Kafka reconnect task.
   *
   * Failures from the replacement clients are remembered while the current
   * task settles so they cannot be lost in the ready-to-finally transition.
   *
   * @param queueAfterCurrentReconnect Whether a replacement-client failure
   * requires another reconnect after the active task.
   * @returns The active reconnect task.
   */
  private scheduleReconnect(queueAfterCurrentReconnect = false): Promise<void> {
    if (this.reconnectionTask) {
      if (queueAfterCurrentReconnect) {
        this.reconnectRequested = true;
        this.queuedKafkaFailureReason = this.kafkaFailureReason;
      }

      return this.reconnectionTask;
    }

    this.reconnectionTask = this.performReconnect().finally(() => {
      this.reconnectionTask = undefined;

      const reconnectRequested = this.reconnectRequested;
      const queuedFailureReason = this.queuedKafkaFailureReason;
      this.reconnectRequested = false;
      this.queuedKafkaFailureReason = undefined;

      if (reconnectRequested && !this.isDisabled && !this.isShuttingDown) {
        this.kafkaState = KafkaConnectionState.reconnecting;
        this.kafkaFailureReason = queuedFailureReason;
        void this.scheduleReconnect();
      }
    });

    return this.reconnectionTask;
  }

  private async performReconnect(): Promise<void> {
    if (this.isDisabled || this.isShuttingDown) {
      return;
    }

    const maxAttempts = Math.max(this.options.retry?.retries ?? 5, 1);

    for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
      if (this.isShuttingDown) {
        return;
      }

      this.kafkaReconnectAttempts = attempt;
      await this.wait(this.getReconnectDelay(attempt));

      if (this.isShuttingDown) {
        return;
      }

      try {
        await this.disconnect();

        if (this.isShuttingDown) {
          return;
        }

        this.connect();
        this.reconnectCandidateActive = true;
        await this.startConsumer(false);
        this.reconnectCandidateActive = false;

        if (this.reconnectRequested) {
          const failureReason =
            this.queuedKafkaFailureReason ??
            'Replacement Kafka client failed during startup';
          this.reconnectRequested = false;
          this.queuedKafkaFailureReason = undefined;
          throw new Error(failureReason);
        }

        this.kafkaState = KafkaConnectionState.ready;
        this.kafkaFailureReason = undefined;
        this.kafkaReconnectAttempts = 0;

        this.logger.log({
          message: 'Kafka consumer reconnected successfully',
          attempt,
        });

        return;
      } catch (error) {
        this.reconnectCandidateActive = false;
        this.reconnectRequested = false;
        this.queuedKafkaFailureReason = undefined;

        const trace =
          error instanceof Error
            ? (error.stack ?? error.message)
            : String(error);

        this.kafkaFailureReason = trace;

        this.logger.error(
          {
            message: 'Kafka reconnection attempt failed',
            attempt,
            maxAttempts,
          },
          trace,
        );
      }
    }

    if (!this.isShuttingDown) {
      this.kafkaState = KafkaConnectionState.failed;
      this.logger.error(
        'Kafka reconnection attempts exhausted',
        this.kafkaFailureReason ?? 'Kafka reconnection attempts exhausted',
      );
    }
  }

  private async wait(delayMs: number): Promise<void> {
    if (delayMs <= 0) {
      return;
    }

    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }

  private getRetryDelay(attempt: number): number {
    const baseDelay = this.options.retry?.initialRetryTime ?? 100;
    const maxDelay = this.options.retry?.maxRetryTime ?? 30000;
    const exponent = Math.max(attempt - 1, 0);
    const calculatedDelay = baseDelay * Math.pow(2, exponent);

    return Math.min(calculatedDelay, maxDelay);
  }

  /**
   * Calculates an equal-jitter delay for a Kafka reconnection attempt.
   *
   * The reconnect loop uses this delay before every attempt so ECS tasks that
   * observe the same broker interruption do not all reconnect simultaneously.
   *
   * @param attempt The one-based reconnection attempt number.
   * @returns A delay between half and all of the exponential retry delay, in
   * milliseconds.
   */
  private getReconnectDelay(attempt: number): number {
    const retryDelay = this.getRetryDelay(attempt);
    const minimumDelay = Math.floor(retryDelay / 2);
    const jitterRange = retryDelay - minimumDelay;

    return minimumDelay + Math.floor(Math.random() * (jitterRange + 1));
  }

  /**
   * Validates Kafka timing options before clients are created.
   *
   * This is called by the constructor so both environment-backed and directly
   * registered module options keep broker waits below the client-side request
   * deadline and consumer heartbeats below the session timeout.
   *
   * @returns Nothing when all configured timing options are valid.
   * @throws {Error} If a timing value is not a positive integer or if related
   * timeout values would race each other.
   */
  private validateTimingOptions(): void {
    const timingOptions = [
      ['connectionTimeout', this.options.connectionTimeout],
      ['requestTimeout', this.options.requestTimeout],
      ['brokerTimeout', this.options.brokerTimeout],
      ['sessionTimeout', this.options.sessionTimeout],
      ['heartbeatInterval', this.options.heartbeatInterval],
      ['maxWaitTime', this.options.maxWaitTime],
    ] as const;

    for (const [name, value] of timingOptions) {
      if (value !== undefined && (!Number.isSafeInteger(value) || value <= 0)) {
        throw new Error(`Kafka ${name} must be a positive integer`);
      }
    }

    const requestTimeout =
      this.options.requestTimeout ?? KAFKA_TIMING_DEFAULTS.requestTimeout;
    const brokerTimeout =
      this.options.brokerTimeout ?? KAFKA_TIMING_DEFAULTS.brokerTimeout;
    const maxWaitTime =
      this.options.maxWaitTime ?? KAFKA_TIMING_DEFAULTS.maxWaitTime;
    const sessionTimeout =
      this.options.sessionTimeout ?? KAFKA_TIMING_DEFAULTS.sessionTimeout;
    const heartbeatInterval =
      this.options.heartbeatInterval ?? KAFKA_TIMING_DEFAULTS.heartbeatInterval;

    if (maxWaitTime >= requestTimeout) {
      throw new Error('Kafka maxWaitTime must be less than requestTimeout');
    }

    if (brokerTimeout >= requestTimeout) {
      throw new Error('Kafka brokerTimeout must be less than requestTimeout');
    }

    if (heartbeatInterval + requestTimeout >= sessionTimeout) {
      throw new Error(
        'Kafka heartbeatInterval plus requestTimeout must be less than sessionTimeout',
      );
    }
  }

  private createConsumerOptions(): ConsumerOptions<
    Buffer,
    Buffer,
    Buffer,
    Buffer
  > {
    const consumerOptions: ConsumerOptions<Buffer, Buffer, Buffer, Buffer> = {
      clientId: this.options.clientId,
      bootstrapBrokers: this.options.brokers,
      groupId: this.options.groupId,
      autocommit: false,
      maxBytes: KAFKA_CONSUMER_MAX_BYTES,
    };

    if (this.options.connectionTimeout !== undefined) {
      consumerOptions.connectTimeout = this.options.connectionTimeout;
    }

    if (this.options.requestTimeout !== undefined) {
      consumerOptions.requestTimeout = this.options.requestTimeout;
    }

    if (this.options.brokerTimeout !== undefined) {
      consumerOptions.timeout = this.options.brokerTimeout;
    }

    if (this.options.sessionTimeout !== undefined) {
      consumerOptions.sessionTimeout = this.options.sessionTimeout;
      consumerOptions.rebalanceTimeout = Math.max(
        KAFKA_TIMING_DEFAULTS.rebalanceTimeout,
        this.options.sessionTimeout,
      );
    }

    if (this.options.heartbeatInterval !== undefined) {
      consumerOptions.heartbeatInterval = this.options.heartbeatInterval;
    }

    if (this.options.maxWaitTime !== undefined) {
      consumerOptions.maxWaitTime = this.options.maxWaitTime;
    }

    if (this.options.retry?.retries !== undefined) {
      consumerOptions.retries = this.options.retry.retries;
    }

    if (this.options.retry?.initialRetryTime !== undefined) {
      consumerOptions.retryDelay = this.options.retry.initialRetryTime;
    }

    const iam = mskIamOptions(this.options.brokers);
    if (iam) return { ...consumerOptions, ...iam };

    const sasl = this.mapSaslOptions(this.options.sasl);
    if (sasl) {
      consumerOptions.sasl = sasl;
    }

    if (this.options.ssl) {
      consumerOptions.tls = {};
    }

    return consumerOptions;
  }

  private createProducerOptions(): ProducerOptions<
    Buffer,
    Buffer,
    Buffer,
    Buffer
  > {
    const producerOptions: ProducerOptions<Buffer, Buffer, Buffer, Buffer> = {
      clientId: this.options.clientId,
      bootstrapBrokers: this.options.brokers,
    };

    if (this.options.connectionTimeout !== undefined) {
      producerOptions.connectTimeout = this.options.connectionTimeout;
    }

    if (this.options.requestTimeout !== undefined) {
      producerOptions.requestTimeout = this.options.requestTimeout;
    }

    if (this.options.brokerTimeout !== undefined) {
      producerOptions.timeout = this.options.brokerTimeout;
    }

    if (this.options.retry?.retries !== undefined) {
      producerOptions.retries = this.options.retry.retries;
    }

    if (this.options.retry?.initialRetryTime !== undefined) {
      producerOptions.retryDelay = this.options.retry.initialRetryTime;
    }

    const iam = mskIamOptions(this.options.brokers);
    if (iam) return { ...producerOptions, ...iam };

    const sasl = this.mapSaslOptions(this.options.sasl);
    if (sasl) {
      producerOptions.sasl = sasl;
    }

    if (this.options.ssl) {
      producerOptions.tls = {};
    }

    return producerOptions;
  }

  private mapSaslOptions(
    sasl?: KafkaSaslOptions,
  ): PlatformaticSASLOptions | undefined {
    if (!sasl) {
      return undefined;
    }

    const mechanismMap: Record<
      KafkaSaslMechanism,
      PlatformaticSASLOptions['mechanism']
    > = {
      plain: 'PLAIN',
      'scram-sha-256': 'SCRAM-SHA-256',
      'scram-sha-512': 'SCRAM-SHA-512',
      oauthbearer: 'OAUTHBEARER',
    };

    const mechanism = mechanismMap[sasl.mechanism];

    if (!mechanism) {
      this.logger.warn(`Unsupported SASL mechanism: ${sasl.mechanism}`);
      return undefined;
    }

    return {
      mechanism,
      username: sasl.username,
      password: sasl.password,
      token: sasl.token,
    };
  }
}
