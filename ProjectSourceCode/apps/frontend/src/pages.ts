import { type ComponentType, createElement, lazy, useState } from 'react';

// Pages live here rather than in App.tsx so editing App.tsx doesn't reset them under fast refresh.

export const AuthPanel = lazyPage(() =>
  import('./features/auth/AuthPanel.tsx').then((page) => page.AuthPanel),
);
export const LobbyPage = lazyPage(() =>
  import('./features/lobby/LobbyPage.tsx').then((page) => page.LobbyPage),
);
export const JoinLinkPage = lazyPage(() =>
  import('./features/lobby/JoinLinkPage.tsx').then((page) => page.JoinLinkPage),
);
export const GamePage = lazyPage(() =>
  import('./features/game/GamePage.tsx').then((page) => page.GamePage),
);
export const JoinGameLinkPage = lazyPage(() =>
  import('./features/game/JoinGameLinkPage.tsx').then((page) => page.JoinGameLinkPage),
);
export const GameRules = lazyPage(() =>
  import('./features/rules/GameRules.tsx').then((page) => page.default),
);

/** Fetches every page's chunk; a failure here is left for the page's own load to report. */
export function preloadPages(): void {
  for (const page of [AuthPanel, LobbyPage, JoinLinkPage, GamePage, JoinGameLinkPage, GameRules]) {
    void page.preload().catch(() => {});
  }
}

// Like `lazy`, except a page whose chunk is already in renders straight away. `lazy` suspends on
// every first render, and outside a navigation's transition that shows the loading screen.
function lazyPage<Props extends object>(load: () => Promise<ComponentType<Props>>) {
  let loaded: ComponentType<Props> | undefined;
  const preload = () =>
    load().then((component) => {
      loaded = component;
      return component;
    });
  const Lazy = lazy(() => preload().then((component) => ({ default: component })));
  function Page(props: Props) {
    // Chosen once: switching from `Lazy` to the loaded component would remount the page.
    const [Component] = useState<ComponentType<Props>>(() => loaded ?? Lazy);
    return createElement(Component, props);
  }
  return Object.assign(Page, { preload });
}
