import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from 'aws-cdk-lib';
import { AttributeType, BillingMode, Table } from 'aws-cdk-lib/aws-dynamodb';
import { Grant } from 'aws-cdk-lib/aws-iam';
import { WebFunction, WebFunctionAuthType, WebFunctionCode, WebFunctionRuntime } from 'aws-cdk-lib/aws-lambda';
import type { Construct } from 'constructs';
import { addEndpointAlarms } from './memory-service-stack';

interface UserServiceStackProps extends StackProps {
  readonly artifactPath: string;
  readonly firebaseProjectId: string;
  readonly alarmTopicArn?: string;
}

export class UserServiceStack extends Stack {
  readonly internalUrl: string;
  readonly internalEndpointArn: string;

  constructor(scope: Construct, id: string, props: UserServiceStackProps) {
    super(scope, id, props);
    const userData = new Table(this, 'UserData', {
      partitionKey: { name: 'pk', type: AttributeType.STRING },
      sortKey: { name: 'sk', type: AttributeType.STRING },
      billingMode: BillingMode.PAY_PER_REQUEST,
      removalPolicy: RemovalPolicy.RETAIN,
      pointInTimeRecoverySpecification: { pointInTimeRecoveryEnabled: true },
    });
    const functionName = 'second-memory-user-service';
    const endpointName = 'internal';
    const service = new WebFunction(this, 'UserService', {
      webFunctionName: functionName,
      runtime: WebFunctionRuntime.NODEJS_24_X,
      entryPoint: 'dist/main.js',
      code: WebFunctionCode.fromAssetToManagedBucket(props.artifactPath),
      timeout: Duration.seconds(30),
      maxConcurrencyPerEnvironment: 1,
      defaultEndpointAuth: WebFunctionAuthType.IAM_AUTH,
      defaultEndpoint: { endpointName, maxEnvironments: 5 },
      environment: {
        FIREBASE_PROJECT_ID: props.firebaseProjectId,
        USER_DATA_TABLE_NAME: userData.tableName,
      },
    });
    Grant.addToPrincipal({
      grantee: service,
      actions: ['dynamodb:GetItem'],
      resourceArns: [userData.tableArn],
    }).applyBefore(service.resourceRevision);
    Grant.addToPrincipal({
      grantee: service,
      actions: ['dynamodb:PutItem'],
      resourceArns: [userData.tableArn],
      conditions: { StringEquals: { 'dynamodb:EnclosingOperation': 'TransactWriteItems' } },
    }).applyBefore(service.resourceRevision);
    addEndpointAlarms(this, functionName, endpointName, props.alarmTopicArn);
    this.internalUrl = `https://${service.endpoint.domainName}`;
    this.internalEndpointArn = service.endpoint.endpointArn;
    new CfnOutput(this, 'UserServiceUrl', { value: this.internalUrl });
    new CfnOutput(this, 'UserServiceEndpointArn', { value: this.internalEndpointArn });
    new CfnOutput(this, 'UserServiceRevision', { value: service.revisionId });
    new CfnOutput(this, 'UserDataTableName', { value: userData.tableName });
  }
}
