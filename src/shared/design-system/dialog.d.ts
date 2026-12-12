export function confirmDialog(options: {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}): Promise<boolean>;

export function promptDialog(options: {
  title: string;
  label: string;
  value?: string;
  confirmLabel?: string;
}): Promise<string | null>;
