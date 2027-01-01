import { Duration, Stack } from 'aws-cdk-lib';
import { Alarm, Metric, TreatMissingData } from 'aws-cdk-lib/aws-cloudwatch';
import { SnsAction } from 'aws-cdk-lib/aws-cloudwatch-actions';
import { Topic } from 'aws-cdk-lib/aws-sns';

export function addEndpointAlarms(
  stack: Stack,
  functionName: string,
  endpointName: string,
  topicArn?: string,
  idPrefix = '',
): void {
  const dimensions = {
    FunctionName: functionName,
    EndpointName: endpointName,
  };
  const alarmDefinitions = [
    ['ServerErrors', 'AWS/Lambda/Web', 'HTTPResponseStatusClass5XX', dimensions],
    [
      'EnvironmentThrottles',
      'AWS/Lambda/Web/Usage',
      'EndpointActiveEnvironmentThrottles',
      { ...dimensions, ExecutionRegion: stack.region },
    ],
  ] as const;
  const snsAction = topicArn ? new SnsAction(Topic.fromTopicArn(stack, `${idPrefix}AlarmTopic`, topicArn)) : undefined;
  for (const [alarmId, namespace, metricName, dimensionsMap] of alarmDefinitions) {
    const alarm = new Alarm(stack, `${idPrefix}${alarmId}`, {
      metric: new Metric({
        namespace,
        metricName,
        dimensionsMap,
        statistic: 'Sum',
        period: Duration.minutes(5),
      }),
      evaluationPeriods: 1,
      threshold: 1,
      treatMissingData: TreatMissingData.NOT_BREACHING,
    });
    if (snsAction) {
      alarm.addAlarmAction(snsAction);
    }
  }
}
