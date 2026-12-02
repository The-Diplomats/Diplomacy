import { Component, type ReactNode } from 'react';

type Props = { onError: () => void; children: ReactNode };

/** The 3D pieces are optional: if their chunk, models or renderer fail, the map falls back. */
export class SceneBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch() {
    this.props.onError();
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}
