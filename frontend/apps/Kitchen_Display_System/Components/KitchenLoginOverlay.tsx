import { useState, type FormEvent } from "react";
import { ArrowRight, ChefHat, Eye, EyeOff, Moon, Sun } from "lucide-react";

interface Props {
  onSubmit: (username: string, password: string) => Promise<unknown>;
  isSubmitting: boolean;
  error: string;
  theme: "dark" | "light";
  onToggleTheme: () => void;
}

export function KitchenLoginOverlay({ onSubmit, isSubmitting, error, theme, onToggleTheme }: Props) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void onSubmit(username.trim(), password);
  };

  return (
    <main className="login-screen">
      <section className="login-card" aria-labelledby="login-title">
        <button className="icon-button login-theme" type="button" onClick={onToggleTheme} title="Switch theme">
          {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
        </button>
        <div className="login-brand">
          <span className="login-mark"><ChefHat size={25} /></span>
          <div className="eyebrow">{/* hotel identity comes from the successful login session */}URQR KITCHEN</div>
          <h1 id="login-title">Kitchen Sign-In</h1>
          <p>Sign in with your kitchen staff username and password</p>
        </div>
        <form className="login-form" onSubmit={submit}>
          <label className="field-label" htmlFor="kds-username">Username</label>
          <input
            id="kds-username"
            autoComplete="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="Enter username"
            required
          />
          <label className="field-label password-label" htmlFor="kds-password">Password</label>
          <div className="password-field">
            <input
              id="kds-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="Enter password"
              required
            />
            <button
              className="password-toggle"
              type="button"
              onClick={() => setShowPassword((visible) => !visible)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
            </button>
          </div>
          {error && <div className="login-error" role="alert">{error}</div>}
          <button className="primary-button login-submit" type="submit" disabled={isSubmitting}>
            {isSubmitting ? "SIGNING IN…" : "SIGN IN"}
            {!isSubmitting && <ArrowRight size={19} />}
          </button>
        </form>
      </section>
    </main>
  );
}
