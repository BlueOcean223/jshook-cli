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

export interface ToolContentAnnotations {
  audience?: Array<'user' | 'assistant'>;
  priority?: number;
  lastModified?: string;
}

export interface ToolContentMetadata {
  [key: string]: unknown;
}

export interface ToolIcon {
  src: string;
  mimeType?: string;
  sizes?: string[];
  theme?: 'light' | 'dark';
}

export interface ToolTextContent {
  type: 'text';
  text: string;
  annotations?: ToolContentAnnotations;
  _meta?: ToolContentMetadata;
}

export interface ToolImageContent {
  type: 'image';
  data: string;
  mimeType: string;
  annotations?: ToolContentAnnotations;
  _meta?: ToolContentMetadata;
}

export interface ToolAudioContent {
  type: 'audio';
  data: string;
  mimeType: string;
  annotations?: ToolContentAnnotations;
  _meta?: ToolContentMetadata;
}

export interface ToolResourceLinkContent {
  type: 'resource_link';
  uri: string;
  name: string;
  title?: string;
  description?: string;
  mimeType?: string;
  size?: number;
  annotations?: ToolContentAnnotations;
  _meta?: ToolContentMetadata;
  icons?: ToolIcon[];
}

export interface ToolTextResourceContents {
  uri: string;
  mimeType?: string;
  _meta?: ToolContentMetadata;
  text: string;
}

export interface ToolBlobResourceContents {
  uri: string;
  mimeType?: string;
  _meta?: ToolContentMetadata;
  blob: string;
}

export interface ToolEmbeddedResourceContent {
  type: 'resource';
  resource: ToolTextResourceContents | ToolBlobResourceContents;
  annotations?: ToolContentAnnotations;
  _meta?: ToolContentMetadata;
}

export type ToolContentItem =
  | ToolImageContent
  | ToolAudioContent
  | ToolResourceLinkContent
  | ToolEmbeddedResourceContent;

export interface ToolResponse {
  content: Array<ToolTextContent | ToolContentItem>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
  [key: string]: unknown;
}

export type ToolHandler = (args: ToolArgs) => Promise<ToolResponse>;
