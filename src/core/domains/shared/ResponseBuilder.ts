import type { ToolContentItem, ToolResponse, ToolTextContent } from '@core/tools/types';
import { optionalDependencyFailurePayload } from '@core/optional-dependencies';

export type { ToolResponse };

export class ResponseBuilder {
  private payload: Record<string, unknown> = {};
  private hasCoreError = false;
  private additionalContent: ToolContentItem[] = [];
  private useStructuredContent = false;

  ok(): this {
    this.payload.success = true;
    return this;
  }

  fail(error: unknown): this {
    const optionalDependencyFailure = optionalDependencyFailurePayload(error);
    if (optionalDependencyFailure) {
      this.payload = optionalDependencyFailure;
      return this;
    }

    this.payload.success = false;
    const message = error instanceof Error ? error.message : String(error);
    this.payload.error = message;
    this.payload.message = message;
    return this;
  }

  set(key: string, value: unknown): this {
    this.payload[key] = value;
    return this;
  }

  merge(fields: Record<string, unknown>): this {
    Object.assign(this.payload, fields);
    return this;
  }

  toolError(): this {
    this.hasCoreError = true;
    return this;
  }

  image(base64: string, mimeType: string): this {
    this.additionalContent.push({
      type: 'image',
      data: base64,
      mimeType,
    });
    return this;
  }

  embeddedResource(uri: string, text: string, mimeType = 'text/plain'): this {
    this.additionalContent.push({
      type: 'resource',
      resource: {
        uri,
        text,
        mimeType,
      },
    });
    return this;
  }

  structured(): this {
    this.useStructuredContent = true;
    return this;
  }

  json(fields?: Record<string, unknown>): ToolResponse {
    if (fields) {
      this.merge(fields);
    }
    const textContent: ToolTextContent = {
      type: 'text',
      text: JSON.stringify(this.payload, null, 2),
    };

    return {
      content: [textContent, ...this.additionalContent],
      ...(this.hasCoreError ? { isError: true } : {}),
      ...(this.useStructuredContent ? { structuredContent: this.payload } : {}),
    };
  }

  build(fields?: Record<string, unknown>): ToolResponse {
    return this.json(fields);
  }

  static raw(data: unknown): ToolResponse {
    return {
      content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    };
  }

  static text(text: string, isError = false): ToolResponse {
    return {
      content: [{ type: 'text', text }],
      ...(isError ? { isError: true } : {}),
    };
  }

  static parse<T = unknown>(response: ToolResponse): T {
    if (!response.content || response.content.length === 0) {
      throw new Error('ToolResponse has no content');
    }
    const textBlock = response.content.find((item): item is ToolTextContent => {
      return item.type === 'text' && typeof (item as { text?: unknown }).text === 'string';
    });
    if (!textBlock) {
      throw new Error('ToolResponse has no text content block');
    }
    try {
      return JSON.parse(textBlock.text) as T;
    } catch (error) {
      throw new Error(
        `Failed to parse tool result as JSON: ${String(error)}\nRaw text: ${textBlock.text.substring(0, 500)}`,
        { cause: error },
      );
    }
  }
}

export function handleSafe(
  fn: () => Promise<Record<string, unknown>> | Promise<unknown>,
): Promise<ToolResponse> {
  return fn()
    .then((data) =>
      new ResponseBuilder()
        .ok()
        .merge(data as Record<string, unknown>)
        .json(),
    )
    .catch((error) => new ResponseBuilder().fail(error).json());
}

export const R = {
  ok: () => new ResponseBuilder().ok(),
  fail: (error: unknown) => new ResponseBuilder().fail(error),
  raw: (data: unknown) => ResponseBuilder.raw(data),
  text: (text: string, isError = false) => ResponseBuilder.text(text, isError),
  parse: <T = unknown>(response: ToolResponse) => ResponseBuilder.parse<T>(response),
};
