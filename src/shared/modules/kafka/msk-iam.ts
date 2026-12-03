import { fromContainerMetadata } from '@aws-sdk/credential-providers';
import { generateAuthTokenFromCredentialsProvider } from 'aws-msk-iam-sasl-signer-js';

/** Select the private MSK IAM listener and sign each handshake with the ECS task role. */
export function mskIamOptions(
  legacyBrokers: readonly string[],
  env = process.env,
) {
  const configured = env.MSK_IAM_BROKERS;
  if (configured === undefined) {
    if (
      env.ECS_CONTAINER_METADATA_URI_V4 ||
      env.ECS_CONTAINER_METADATA_URI ||
      env.AWS_EXECUTION_ENV?.startsWith('AWS_ECS_') ||
      legacyBrokers.some((broker) =>
        /\.kafka\.[\w-]+\.amazonaws\.com/i.test(broker),
      )
    ) {
      throw new Error('MSK_IAM_BROKERS is required for ECS and Amazon MSK');
    }
    return undefined;
  }

  const region = env.AWS_REGION || env.AWS_DEFAULT_REGION;
  if (!region)
    throw new Error('AWS_REGION is required for MSK IAM authentication');
  const brokers = configured.split(',').map((address) => address.trim());
  const suffix = '.kafka.' + region + '.amazonaws.com:9098';
  if (
    brokers.some(
      (address) =>
        !/^[a-z0-9.-]+:9098$/i.test(address) || !address.endsWith(suffix),
    )
  ) {
    throw new Error(
      'MSK_IAM_BROKERS must contain private IAM broker addresses in AWS_REGION',
    );
  }

  const awsCredentialsProvider = fromContainerMetadata();
  const token = async () =>
    (
      await generateAuthTokenFromCredentialsProvider({
        region,
        awsCredentialsProvider,
      })
    ).token;
  return {
    bootstrapBrokers: brokers,
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2' as const },
    tlsServerName: true,
    sasl: { mechanism: 'OAUTHBEARER' as const, token },
  };
}
