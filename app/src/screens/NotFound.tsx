import { Link } from "../components/Link";
import { Logo } from "../components/Logo";

export function NotFound() {
  return (
    <div className="app">
      <header className="topbar">
        <Link className="wordmark" href="/"><Logo variant="lockup" /></Link>
      </header>
      <main id="main" className="phone-page phone-body">
        <h1 className="phone-title">This page doesn’t exist.</h1>
        <Link className="btn btn--primary" href="/">Home</Link>
      </main>
    </div>
  );
}
