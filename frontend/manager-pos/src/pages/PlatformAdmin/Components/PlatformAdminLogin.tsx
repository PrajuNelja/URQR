import { useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, Building2, LockKeyhole, ShieldCheck } from "lucide-react";
import { getPlatformApiError } from "../Services/platformAdminApi";

export function PlatformAdminLogin({ onLogin }: { onLogin: (username: string, password: string) => Promise<void> }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await onLogin(username.trim(), password);
    } catch (loginError) {
      setError(getPlatformApiError(loginError));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="pa-login-screen">
      <div className="pa-login-brand">
        <span className="pa-brand-mark"><Building2 size={23} /></span>
        <div><strong>URQR</strong><span>Platform operations</span></div>
      </div>
      <section className="pa-login-card">
        <div className="pa-login-icon"><ShieldCheck size={23} /></div>
        <div className="pa-eyebrow">SECURE WORKSPACE</div>
        <h1>Welcome back</h1>
        <p>Sign in to manage hotels, monitor operations, and review platform activity.</p>
        <form onSubmit={submit}>
          <label className="pa-field">
            <span>Platform admin username</span>
            <input autoComplete="username" value={username} onChange={(event) => setUsername(event.target.value)} required placeholder="admin@example.com" />
          </label>
          <label className="pa-field">
            <span>Password</span>
            <div className="pa-input-icon">
              <LockKeyhole size={17} />
              <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required placeholder="Enter your password" />
            </div>
          </label>
          {error && <div className="pa-form-error" role="alert">{error}</div>}
          <button className="pa-button pa-button--primary pa-login-submit" disabled={submitting}>
            {submitting ? "Signing in…" : "Sign in"}
            {!submitting && <ArrowRight size={17} />}
          </button>
        </form>
        <div className="pa-login-footnote"><ShieldCheck size={15} /> Protected with platform administrator access</div>
      </section>
      <div className="pa-login-footer">URQR · Platform administration</div>
    </main>
  );
}
