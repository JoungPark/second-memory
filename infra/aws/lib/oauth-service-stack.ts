import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Grant } from 'aws-cdk-lib/aws-iam';
import { WebFunction, WebFunctionAuthType, WebFunctionCode, WebFunctionRuntime } from 'aws-cdk-lib/aws-lambda';
import type { Construct } from 'constructs';
import { addEndpointAlarms } from './constructs/endpoint-alarms';

export interface OAuthServiceStackProps extends StackProps {
  readonly artifactPath: string;
  readonly corsOrigins: readonly string[];
  readonly issuerUrl: string;
  readonly mcpResourceUrl: string;
  readonly consentUrl: string;
  readonly internalUserServiceUrl: string;
  readonly internalUserServiceEndpointArn: string;
  readonly alarmTopicArn?: string;
}

export class OAuthServiceStack extends Stack {
  readonly publicUrl: string;
  readonly internalUrl: string;
  readonly internalEndpointArn: string;

  constructor(scope: Construct, id: string, props: OAuthServiceStackProps) {
    super(scope, id, props);

    const oauthData = new Table(this, 'OAuthData', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: RemovalPolicy.RETAIN,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
    });

    const sharedEnvironment = {
      OAUTH_DATA_TABLE_NAME: oauthData.tableName,
      OAUTH_ISSUER_URL: props.issuerUrl,
      MCP_RESOURCE_URL: props.mcpResourceUrl,
      OAUTH_CONSENT_URL: props.consentUrl,
      INTERNAL_USER_SERVICE_URL: props.internalUserServiceUrl,
    };
    const functionDefaults = {
      runtime: WebFunctionRuntime.NODEJS_24_X,
      entryPoint: 'dist/main.js',
      timeout: Duration.seconds(30),
      maxConcurrencyPerEnvironment: 1,
    };

    const publicFunctionName = 'second-memory-oauth-service';
    const publicService = new WebFunction(this, 'OAuthService', {
      ...functionDefaults,
      webFunctionName: publicFunctionName,
      code: WebFunctionCode.fromAssetToManagedBucket(props.artifactPath),
      defaultEndpointAuth: WebFunctionAuthType.APPLICATION_MANAGED,
      defaultEndpoint: { endpointName: 'public', maxEnvironments: 5 },
      environment: {
        ...sharedEnvironment,
        OAUTH_SERVICE_PROFILE: 'external',
        CORS_ORIGINS: props.corsOrigins.join(','),
      },
    });

    const internalFunctionName = 'second-memory-internal-oauth-service';
    const internalService = new WebFunction(this, 'InternalOAuthService', {
      ...functionDefaults,
      webFunctionName: internalFunctionName,
      code: WebFunctionCode.fromAssetToManagedBucket(props.artifactPath),
      defaultEndpointAuth: WebFunctionAuthType.IAM_AUTH,
      defaultEndpoint: { endpointName: 'internal', maxEnvironments: 5 },
      environment: {
        ...sharedEnvironment,
        OAUTH_SERVICE_PROFILE: 'internal',
      },
    });

    Grant.addToPrincipal({
      grantee: publicService,
      actions: [
        'dynamodb:GetItem',
        'dynamodb:Query',
        'dynamodb:PutItem',
        'dynamodb:UpdateItem',
        'dynamodb:DeleteItem',
        'dynamodb:TransactWriteItems',
      ],
      resourceArns: [oauthData.tableArn],
    }).applyBefore(publicService.resourceRevision);
    Grant.addToPrincipal({
      grantee: internalService,
      actions: ['dynamodb:GetItem'],
      resourceArns: [oauthData.tableArn],
    }).applyBefore(internalService.resourceRevision);
    Grant.addToPrincipal({
      grantee: publicService,
      actions: ['lambda:InvokeWebFunctionEndpoint'],
      resourceArns: [props.internalUserServiceEndpointArn],
    }).applyBefore(publicService.resourceRevision);

    addEndpointAlarms(this, publicFunctionName, 'public', props.alarmTopicArn);
    addEndpointAlarms(this, internalFunctionName, 'internal', props.alarmTopicArn, 'Internal');

    this.publicUrl = `https://${publicService.endpoint.domainName}`;
    this.internalUrl = `https://${internalService.endpoint.domainName}`;
    this.internalEndpointArn = internalService.endpoint.endpointArn;
    new CfnOutput(this, 'OAuthServiceUrl', { value: this.publicUrl });
    new CfnOutput(this, 'OAuthServiceRevision', { value: publicService.revisionId });
    new CfnOutput(this, 'OAuthInternalUrl', { value: this.internalUrl });
    new CfnOutput(this, 'OAuthInternalEndpointArn', { value: this.internalEndpointArn });
    new CfnOutput(this, 'OAuthInternalRevision', { value: internalService.revisionId });
    new CfnOutput(this, 'InternalOAuthServiceUrl', { value: this.internalUrl });
    new CfnOutput(this, 'InternalOAuthServiceEndpointArn', { value: this.internalEndpointArn });
    new CfnOutput(this, 'InternalOAuthServiceRevision', { value: internalService.revisionId });
    new CfnOutput(this, 'OAuthDataTableName', { value: oauthData.tableName });
  }
}
