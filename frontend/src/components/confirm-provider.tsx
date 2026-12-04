'use client';

import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';

type ConfirmOptions = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
};
type ConfirmContextValue = { confirmAction: (options: ConfirmOptions) => Promise<boolean> };

const ConfirmContext = createContext<ConfirmContextValue>({ confirmAction: async () => false });

/** App-wide promise-based confirmation so no screen needs a native browser dialog. */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [resolver, setResolver] = useState<((value: boolean) => void) | null>(null);

  const confirmAction = useCallback((next: ConfirmOptions) => {
    setOptions(next);
    return new Promise<boolean>((resolve) => setResolver(() => resolve));
  }, []);

  const finish = useCallback((value: boolean) => {
    resolver?.(value);
    setResolver(null);
    setOptions(null);
  }, [resolver]);

  const value = useMemo(() => ({ confirmAction }), [confirmAction]);
  return (
    <ConfirmContext.Provider value={value}>
      {children}
      <ConfirmDialog
        open={options !== null}
        title={options?.title ?? ''}
        message={options?.message ?? ''}
        confirmLabel={options?.confirmLabel}
        cancelLabel={options?.cancelLabel}
        destructive={options?.destructive}
        onCancel={() => finish(false)}
        onConfirm={() => finish(true)}
      />
    </ConfirmContext.Provider>
  );
}

export function useConfirm() {
  return useContext(ConfirmContext);
}
