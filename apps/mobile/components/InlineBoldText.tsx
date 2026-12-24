import { parseInlineBold } from '@second-memory/ui';
import { Text } from 'react-native';

export function InlineBoldText({ text }: { text: string }) {
  return (
    <>
      {parseInlineBold(text).map((segment, index) =>
        segment.bold ? (
          <Text key={index} style={{ fontWeight: '600' }}>
            {segment.text}
          </Text>
        ) : (
          segment.text
        ),
      )}
    </>
  );
}
