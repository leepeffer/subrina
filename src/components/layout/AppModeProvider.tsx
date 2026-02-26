"use client";

import { createContext, useContext } from "react";

export interface AppModeFlags {
  demoReadOnly: boolean;
  disableAI: boolean;
  disableTelegram: boolean;
  disableTokenManagement: boolean;
}

const defaultFlags: AppModeFlags = {
  demoReadOnly: false,
  disableAI: false,
  disableTelegram: false,
  disableTokenManagement: false,
};

const AppModeContext = createContext<AppModeFlags>(defaultFlags);

export function AppModeProvider({
  flags,
  children,
}: {
  flags: AppModeFlags;
  children: React.ReactNode;
}) {
  return (
    <AppModeContext.Provider value={flags}>{children}</AppModeContext.Provider>
  );
}

export function useAppMode(): AppModeFlags {
  return useContext(AppModeContext);
}
