import { CfnOutput, Duration, Stack, type StackProps } from 'aws-cdk-lib';
import { Grant } from 'aws-cdk-lib/aws-iam';
import { WebFunction, WebFunctionAuthType, WebFunctionCode, WebFunctionRuntime } from 'aws-cdk-lib/aws-lambda';
import type { Construct } from 'constructs';
import { addEndpointAlarms } from './constructs/endpoint-alarms';

export interface McpServiceStackProps extends StackProps {
  readonly artifactPath: string;
  readonly mcpResourceUrl: string;
  readonly issuerUrl: string;
  readonly internalOAuthServiceUrl: string;
  readonly internalOAuthServiceEndpointArn: string;
  readonly internalMemoryUrl: string;
  readonly internalMemoryEndpointArn: string;
  readonly alarmTopicArn?: string;
}

export class McpServiceStack extends Stack {
  readonly publicUrl: string;

  constructor(scope: Construct, id: string, props: McpServiceStackProps) {
    super(scope, id, props);

    const functionName = 'second-memory-mcp-service';
    const endpointName = 'external';
    const mcp = new WebFunction(this, 'McpService', {
      webFunctionName: functionName,
      runtime: WebFunctionRuntime.NODEJS_24_X,
      entryPoint: 'dist/main.js',
      code: WebFunctionCode.fromAssetToManagedBucket(props.artifactPath),
      timeout: Duration.seconds(30),
      maxConcurrencyPerEnvironment: 1,
      defaultEndpointAuth: WebFunctionAuthType.APPLICATION_MANAGED,
      defaultEndpoint: { endpointName, maxEnvironments: 5 },
      environment: {
        MCP_RESOURCE_URL: props.mcpResourceUrl,
        OAUTH_ISSUER_URL: props.issuerUrl,
        INTERNAL_OAUTH_SERVICE_URL: props.internalOAuthServiceUrl,
        INTERNAL_MEMORY_SERVICE_URL: props.internalMemoryUrl,
      },
    });
    Grant.addToPrincipal({
      grantee: mcp,
      actions: ['lambda:InvokeWebFunctionEndpoint'],
      resourceArns: [props.internalOAuthServiceEndpointArn, props.internalMemoryEndpointArn],
    }).applyBefore(mcp.resourceRevision);

    addEndpointAlarms(this, functionName, endpointName, props.alarmTopicArn);
    this.publicUrl = `https://${mcp.endpoint.domainName}`;
    new CfnOutput(this, 'McpServiceUrl', { value: this.publicUrl });
    new CfnOutput(this, 'McpServiceRevision', { value: mcp.revisionId });
  }
}
