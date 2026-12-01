import { strict as assert } from 'node:assert';
import { mskIamOptions } from './msk-iam';

const broker = 'b-1.cluster.abc.c1.kafka.us-east-1.amazonaws.com:9098';

test('ECS requires the private IAM listener even when legacy brokers are configured', () => {
  assert.throws(
    () =>
      mskIamOptions(['localhost:9092'], {
        AWS_EXECUTION_ENV: 'AWS_ECS_FARGATE',
      }),
    /MSK_IAM_BROKERS/,
  );
  assert.throws(
    () => mskIamOptions([broker.replace(':9098', ':9092')], {}),
    /MSK_IAM_BROKERS/,
  );
  assert.throws(
    () =>
      mskIamOptions([], {
        MSK_IAM_BROKERS: broker.replace(':9098', ':9092'),
        AWS_REGION: 'us-east-1',
      }),
    /MSK_IAM_BROKERS/,
  );
  assert.equal(mskIamOptions(['localhost:9092'], {}), undefined);
});

test('IAM selects verified TLS and supplies an OAuth token provider', () => {
  const options = mskIamOptions(['localhost:9092'], {
    MSK_IAM_BROKERS: broker,
    AWS_REGION: 'us-east-1',
  });
  assert.ok(options);
  assert.deepEqual(options.bootstrapBrokers, [broker]);
  assert.equal(options.tls.rejectUnauthorized, true);
  assert.equal(options.tlsServerName, true);
  assert.equal(options.sasl.mechanism, 'OAUTHBEARER');
  assert.equal(typeof options.sasl.token, 'function');
});
