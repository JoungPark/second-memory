import { ArnFormat, CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Grant, PolicyStatement } from 'aws-cdk-lib/aws-iam';
import { Key } from 'aws-cdk-lib/aws-kms';
import { WebFunction, WebFunctionAuthType, WebFunctionCode, WebFunctionRuntime } from 'aws-cdk-lib/aws-lambda';
import type { Construct } from 'constructs';
import { addEndpointAlarms } from './constructs/endpoint-alarms';

export interface IntegrationsServiceStackProps extends StackProps {
  readonly artifactPath: string;
  readonly corsOrigins: readonly string[];
  readonly firebaseProjectId: string;
  readonly googleClientId: string;
  readonly googleClientSecretParameterName: string;
  readonly googleClientSecretKmsKeyArn?: string;
  readonly googleRedirectUri: string;
  readonly llmBaseUrl: string;
  readonly llmModel: string;
  readonly llmTimeoutMs: string;
  readonly llmApiKeyParameterName: string;
  readonly llmApiKeyKmsKeyArn?: string;
  readonly calendarSyncPastDays: string;
  readonly calendarSyncFutureDays: string;
  readonly calendarSyncBatchLimit: string;
  readonly webConnectionsReturnUrl: string;
  readonly internalUserServiceUrl: string;
  readonly internalUserServiceEndpointArn: string;
  readonly internalMemoryUrl: string;
  readonly internalMemoryEndpointArn: string;
  readonly alarmTopicArn?: string;
}

export class IntegrationsServiceStack extends Stack {
  constructor(scope: Construct, id: string, props: IntegrationsServiceStackProps) {
    super(scope, id, props);

    const integrationData = new Table(this, 'IntegrationData', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: RemovalPolicy.RETAIN,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
    });
    const googleTokenKey = new Key(this, 'GoogleTokenKey', {
      description: 'Encrypts stored Google OAuth refresh tokens for Second Memory integrations',
      enableKeyRotation: true,
      removalPolicy: RemovalPolicy.RETAIN,
    });

    const functionName = 'second-memory-integrations-service';
    const endpointName = 'external';
    const integrations = new WebFunction(this, 'IntegrationsService', {
      webFunctionName: functionName,
      runtime: WebFunctionRuntime.NODEJS_24_X,
      entryPoint: 'dist/main.js',
      code: WebFunctionCode.fromAssetToManagedBucket(props.artifactPath),
      timeout: Duration.seconds(70),
      maxConcurrencyPerEnvironment: 1,
      defaultEndpointAuth: WebFunctionAuthType.APPLICATION_MANAGED,
      defaultEndpoint: { endpointName, maxEnvironments: 5 },
      environment: {
        INTEGRATION_DATA_TABLE_NAME: integrationData.tableName,
        GOOGLE_TOKEN_KMS_KEY_ARN: googleTokenKey.keyArn,
        GOOGLE_OAUTH_CLIENT_ID: props.googleClientId,
        GOOGLE_OAUTH_CLIENT_SECRET_PARAMETER_NAME: props.googleClientSecretParameterName,
        GOOGLE_OAUTH_REDIRECT_URI: props.googleRedirectUri,
        WEB_CONNECTIONS_RETURN_URL: props.webConnectionsReturnUrl,
        INTEGRATION_LLM_BASE_URL: props.llmBaseUrl,
        INTEGRATION_LLM_MODEL: props.llmModel,
        INTEGRATION_LLM_TIMEOUT_MS: props.llmTimeoutMs,
        INTEGRATION_LLM_API_KEY_PARAMETER_NAME: props.llmApiKeyParameterName,
        CALENDAR_SYNC_PAST_DAYS: props.calendarSyncPastDays,
        CALENDAR_SYNC_FUTURE_DAYS: props.calendarSyncFutureDays,
        CALENDAR_SYNC_BATCH_LIMIT: props.calendarSyncBatchLimit,
        INTERNAL_USER_SERVICE_URL: props.internalUserServiceUrl,
        INTERNAL_MEMORY_SERVICE_URL: props.internalMemoryUrl,
        FIREBASE_PROJECT_ID: props.firebaseProjectId,
        CORS_ORIGINS: props.corsOrigins.join(','),
      },
    });

    Grant.addToPrincipal({
      grantee: integrations,
      actions: [
        'dynamodb:GetItem',
        'dynamodb:Query',
        'dynamodb:PutItem',
        'dynamodb:UpdateItem',
        'dynamodb:DeleteItem',
        'dynamodb:TransactWriteItems',
      ],
      resourceArns: [integrationData.tableArn],
    }).applyBefore(integrations.resourceRevision);
    googleTokenKey.grantEncryptDecrypt(integrations);
    Grant.addToPrincipal({
      grantee: integrations,
      actions: ['lambda:InvokeWebFunctionEndpoint'],
      resourceArns: [props.internalUserServiceEndpointArn, props.internalMemoryEndpointArn],
    }).applyBefore(integrations.resourceRevision);
    integrations.addToRolePolicy(
      new PolicyStatement({
        actions: ['ssm:GetParameters'],
        resources: [props.googleClientSecretParameterName, props.llmApiKeyParameterName].map((name) =>
          this.formatArn({
            service: 'ssm',
            resource: 'parameter',
            arnFormat: ArnFormat.SLASH_RESOURCE_NAME,
            resourceName: name.slice(1),
          }),
        ),
      }),
    );
    if (props.googleClientSecretKmsKeyArn) {
      Key.fromKeyArn(this, 'GoogleClientSecretKey', props.googleClientSecretKmsKeyArn).grantDecrypt(integrations);
    }
    if (props.llmApiKeyKmsKeyArn) {
      Key.fromKeyArn(this, 'LlmApiKey', props.llmApiKeyKmsKeyArn).grantDecrypt(integrations);
    }

    addEndpointAlarms(this, functionName, endpointName, props.alarmTopicArn);
    new CfnOutput(this, 'IntegrationsServiceUrl', {
      value: `https://${integrations.endpoint.domainName}`,
    });
    new CfnOutput(this, 'IntegrationsServiceRevision', { value: integrations.revisionId });
    new CfnOutput(this, 'IntegrationDataTableName', { value: integrationData.tableName });
  }
}
