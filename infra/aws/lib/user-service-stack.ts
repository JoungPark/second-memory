import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Grant } from 'aws-cdk-lib/aws-iam';
import { WebFunction, WebFunctionAuthType, WebFunctionCode, WebFunctionRuntime } from 'aws-cdk-lib/aws-lambda';
import type { Construct } from 'constructs';
import { addEndpointAlarms } from './constructs/endpoint-alarms';

export interface UserServiceStackProps extends StackProps {
  readonly artifactPath: string;
  readonly firebaseProjectId: string;
  readonly corsOrigins: readonly string[];
  readonly noteDailyCreditLimit: string;
  readonly askDailyCreditLimit: string;
  readonly alarmTopicArn?: string;
}

export class UserServiceStack extends Stack {
  readonly internalUrl: string;
  readonly internalEndpointArn: string;
  readonly legacyInternalUrl: string;
  readonly legacyInternalEndpointArn: string;

  constructor(scope: Construct, id: string, props: UserServiceStackProps) {
    super(scope, id, props);
    const userData = new Table(this, 'UserData', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
    });
    const environment = {
      FIREBASE_PROJECT_ID: props.firebaseProjectId,
      USER_DATA_TABLE_NAME: userData.tableName,
      NOTE_DAILY_CREDIT_LIMIT: props.noteDailyCreditLimit,
      ASK_DAILY_CREDIT_LIMIT: props.askDailyCreditLimit,
    };
    const functionName = 'second-memory-user-service';
    const endpointName = 'internal';
    const functionDefaults = {
      runtime: WebFunctionRuntime.NODEJS_24_X,
      entryPoint: 'dist/main.js',
      timeout: Duration.seconds(30),
      maxConcurrencyPerEnvironment: 1,
    };
    const service = new WebFunction(this, 'UserService', {
      ...functionDefaults,
      webFunctionName: functionName,
      code: WebFunctionCode.fromAssetToManagedBucket(props.artifactPath),
      defaultEndpointAuth: WebFunctionAuthType.IAM_AUTH,
      defaultEndpoint: { endpointName, maxEnvironments: 5 },
      environment: { ...environment, USER_SERVICE_PROFILE: 'internal' },
    });
    const publicFunctionName = 'second-memory-public-user-service';
    const publicEndpointName = 'public';
    const publicService = new WebFunction(this, 'PublicUserService', {
      ...functionDefaults,
      webFunctionName: publicFunctionName,
      code: WebFunctionCode.fromAssetToManagedBucket(props.artifactPath),
      defaultEndpointAuth: WebFunctionAuthType.APPLICATION_MANAGED,
      defaultEndpoint: { endpointName: publicEndpointName, maxEnvironments: 5 },
      environment: { ...environment, USER_SERVICE_PROFILE: 'external', CORS_ORIGINS: props.corsOrigins.join(',') },
    });
    const internalFunctionName = 'second-memory-internal-user-service';
    const internalEndpointName = 'internal';
    const internalService = new WebFunction(this, 'InternalUserService', {
      ...functionDefaults,
      webFunctionName: internalFunctionName,
      code: WebFunctionCode.fromAssetToManagedBucket(props.artifactPath),
      defaultEndpointAuth: WebFunctionAuthType.IAM_AUTH,
      defaultEndpoint: { endpointName: internalEndpointName, maxEnvironments: 5 },
      environment: { ...environment, USER_SERVICE_PROFILE: 'internal' },
    });
    for (const grantee of [service, publicService, internalService]) {
      Grant.addToPrincipal({
        grantee,
        actions: ['dynamodb:GetItem'],
        resourceArns: [userData.tableArn],
      }).applyBefore(grantee.resourceRevision);
    }
    Grant.addToPrincipal({
      grantee: service,
      actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
      resourceArns: [userData.tableArn],
      conditions: { StringEquals: { 'dynamodb:EnclosingOperation': 'TransactWriteItems' } },
    }).applyBefore(service.resourceRevision);
    Grant.addToPrincipal({
      grantee: publicService,
      actions: ['dynamodb:PutItem'],
      resourceArns: [userData.tableArn],
      conditions: { StringEquals: { 'dynamodb:EnclosingOperation': 'TransactWriteItems' } },
    }).applyBefore(publicService.resourceRevision);
    Grant.addToPrincipal({
      grantee: internalService,
      actions: ['dynamodb:PutItem', 'dynamodb:UpdateItem'],
      resourceArns: [userData.tableArn],
      conditions: { StringEquals: { 'dynamodb:EnclosingOperation': 'TransactWriteItems' } },
    }).applyBefore(internalService.resourceRevision);
    addEndpointAlarms(this, functionName, endpointName, props.alarmTopicArn);
    addEndpointAlarms(this, publicFunctionName, publicEndpointName, props.alarmTopicArn, 'Public');
    addEndpointAlarms(this, internalFunctionName, internalEndpointName, props.alarmTopicArn, 'Internal');
    this.legacyInternalUrl = `https://${service.endpoint.domainName}`;
    this.legacyInternalEndpointArn = service.endpoint.endpointArn;
    this.internalUrl = `https://${internalService.endpoint.domainName}`;
    this.internalEndpointArn = internalService.endpoint.endpointArn;
    new CfnOutput(this, 'UserServiceUrl', { value: this.legacyInternalUrl });
    new CfnOutput(this, 'UserServiceEndpointArn', { value: this.legacyInternalEndpointArn });
    new CfnOutput(this, 'UserServiceRevision', { value: service.revisionId });
    new CfnOutput(this, 'InternalUserServiceUrl', { value: this.internalUrl });
    new CfnOutput(this, 'InternalUserServiceEndpointArn', { value: this.internalEndpointArn });
    new CfnOutput(this, 'InternalUserServiceRevision', { value: internalService.revisionId });
    new CfnOutput(this, 'PublicUserServiceUrl', { value: `https://${publicService.endpoint.domainName}` });
    new CfnOutput(this, 'PublicUserServiceRevision', { value: publicService.revisionId });
    new CfnOutput(this, 'UserDataTableName', { value: userData.tableName });
  }
}
