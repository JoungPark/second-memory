import { parseInlineBold } from '@second-memory/ui';
import { Fragment } from 'react';

export function InlineBoldText({ text }: { text: string }) {
  return (
    <>
      {parseInlineBold(text).map((segment, index) =>
        segment.bold ? (
          <strong key={index} className="font-semibold">
            {segment.text}
          </strong>
        ) : (
          <Fragment key={index}>{segment.text}</Fragment>
        ),
      )}
    </>
  );
}
