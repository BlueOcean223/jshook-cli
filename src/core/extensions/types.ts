export const INSTALLED_EXTENSION_METADATA_FILENAME = '.jshook-install.json';

export interface InstalledExtensionMetadata {
  version: 1;
  kind: 'plugin' | 'workflow';
  slug: string;
  id: string;
  source: {
    type: string;
    repo: string;
    ref: string;
    commit: string;
    subpath: string;
    entry: string;
  };
}
