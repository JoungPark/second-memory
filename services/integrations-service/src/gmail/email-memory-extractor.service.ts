import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { ExtractedEmailContent } from './email-content';
import { buildEmailMemoryMessages } from './memory-extraction.prompt';
import { OpenAiCompatibleService } from '../llm/openai-compatible.service';

@Injectable()
export class EmailMemoryExtractor {
  constructor(private readonly llm: OpenAiCompatibleService) {}

  async extract(email: ExtractedEmailContent): Promise<string> {
    const result = await this.llm.chat(buildEmailMemoryMessages(email));
    const content = result.content.trim();
    if (!content) {
      throw new ServiceUnavailableException('LLM returned an empty response');
    }
    return content;
  }
}
