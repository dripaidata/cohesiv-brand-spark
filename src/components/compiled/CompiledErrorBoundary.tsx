import { Component, type ReactNode } from "react";

interface State {
  failed: boolean;
}

/** Keeps a crash in Compiled from leaving a blank page: shows a plain message and a way to start again. */
class CompiledErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("Compiled crashed", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-background px-6 font-sans">
        <div className="max-w-xl text-center">
          <h1 className="display-serif text-5xl">That didn't work</h1>
          <p className="mt-4 text-muted-foreground">Something went wrong on our side. Please start again.</p>
          <a
            href="/compiled"
            className="mt-8 inline-block rounded bg-cyan px-6 py-3 font-medium text-navy-ink transition hover:bg-cyan-glow"
          >
            Start again
          </a>
        </div>
      </div>
    );
  }
}

export default CompiledErrorBoundary;
