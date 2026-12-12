type SettingsChange = Record<string, {newValue?: unknown; oldValue?: unknown}>;
type StorageListener = (changes: SettingsChange, area: string) => void;

interface SettingsStorage {
  get?: (key: string) => Promise<Record<string, unknown>>;
  set?: (items: Record<string, unknown>) => Promise<void>;
}

interface ExtensionApi {
  runtime?: {
    getURL?: (path: string) => string;
    getManifest?: () => {version: string};
    sendMessage?: (message: unknown) => Promise<unknown>;
  };
  tabs?: {create?: (options: {url: string}) => Promise<unknown>};
  permissions?: {request?: (options: {origins?: string[]; permissions?: string[]}) => Promise<boolean>};
  storage?: {
    local?: SettingsStorage;
    session?: SettingsStorage;
    onChanged?: {addListener: (listener: StorageListener) => void; removeListener: (listener: StorageListener) => void};
  };
}

export function extensionApi(): ExtensionApi | undefined {
  return (globalThis as {chrome?: ExtensionApi}).chrome;
}

export type {StorageListener};
