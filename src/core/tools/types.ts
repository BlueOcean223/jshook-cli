export type ToolProfileId = 'search' | 'workflow' | 'full';

export type ToolArgs = Record<string, unknown>;

export interface ToolInputSchema {
  $schema?: string;
  type: 'object';
  properties?: Record<string, object>;
  required?: string[];
  [key: string]: unknown;
}

export interface ToolOutputSchema {
  $schema?: string;
  type: 'object';
  properties?: Record<string, object>;
  required?: string[];
  [key: string]: unknown;
}

export interface CoreTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema: ToolInputSchema;
  outputSchema?: ToolOutputSchema;
  annotations?: Record<string, unknown>;
  execution?: Record<string, unknown>;
  _meta?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ToolTextContent {
  type: 'text';
  text: string;
  [key: string]: unknown;
}

export interface ToolContentItem {
  type: string;
  [key: string]: unknown;
}

export interface ToolResponse {
  content?: Array<ToolTextContent | ToolContentItem>;
  structuredContent?: unknown;
  isError?: boolean;
  [key: string]: unknown;
}

export type ToolHandler = (args: ToolArgs) => Promise<ToolResponse>;
