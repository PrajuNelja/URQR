import { useState, type FormEvent } from "react";
import { ArrowRight, ChefHat, Eye, EyeOff, LockKeyhole, Utensils, UserRound } from "lucide-react";

interface Props {
  onSubmit: (username: string, password: string) => Promise<unknown>;
  isSubmitting: boolean;
  error: string;
}

export function KitchenLoginOverlay({ onSubmit, isSubmitting, error }: Props) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void onSubmit(username.trim(), password);
  };

  return (
    <main className="login-screen">
      <svg className="login-clip-defs" viewBox="0 0 1 1" width="1" height="1" aria-hidden="true" focusable="false">
        <defs>
          <clipPath id="login-visual-curve" clipPathUnits="objectBoundingBox">
            <path d="M0 0H.75C.79 .08 .79 .18 .77 .28C.75 .38 .70 .45 .69 .54C.68 .64 .71 .73 .77 .82C.83 .91 .92 .98 .94 1H0Z" />
          </clipPath>
        </defs>
      </svg>
      <section className="login-visual-panel" aria-label="Kitchen Staff Portal">
        <div className="login-visual-brand">
          <div className="login-visual-icons" aria-hidden="true">
            <ChefHat className="login-visual-chef" strokeWidth={1.45} />
            <Utensils className="login-visual-utensils" strokeWidth={1.8} />
          </div>
          <h2>Kitchen</h2>
          <div className="login-visual-caption"><span />Staff Portal<span /></div>
          <p>Cook <i>•</i> Create <i>•</i> Serve</p>
        </div>
      </section>

      <section className="login-panel" aria-labelledby="login-title">
        <svg className="login-botanical" viewBox="0 0 360 330" fill="none" aria-hidden="true">
          <g stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 303C111 251 137 153 337 24" />
            <path d="M95 251C75 212 82 181 111 167C135 199 128 226 95 251Z" />
            <path d="M132 210C119 169 133 139 169 130C185 168 170 195 132 210Z" />
            <path d="M172 169C166 128 185 102 222 100C231 139 209 163 172 169Z" />
            <path d="M213 128C215 88 239 65 275 70C277 109 251 130 213 128Z" />
            <path d="M254 91C261 53 288 35 323 46C319 83 290 100 254 91Z" />
            <path d="M75 260C115 267 139 289 134 321C96 323 74 299 75 260Z" />
            <path d="M128 217C169 227 190 253 181 285C144 282 124 255 128 217Z" />
            <path d="M180 178C221 188 241 215 230 247C194 241 176 214 180 178Z" />
            <path d="M232 139C270 154 285 182 270 212C236 202 221 173 232 139Z" />
          </g>
        </svg>

        <div className="login-panel-inner">
          <header className="login-panel-brand">
            <ChefHat className="login-panel-chef" strokeWidth={1.5} aria-hidden="true" />
            <h1 id="login-title">Kitchen</h1>
            <div className="login-panel-caption"><span />Staff Login<span /></div>
          </header>

          <form className="login-form" autoComplete="off" onSubmit={submit}>
            <div className="login-credential-field">
              <label className="login-credential-label" htmlFor="kds-username">Username</label>
              <div className="login-input-wrap">
                <UserRound size={43} strokeWidth={2.3} aria-hidden="true" />
                <input
                  id="kds-username"
                  name="kitchen-username-input"
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(event) => setUsername(event.target.value)}
                  placeholder="Username"
                  aria-label="Username"
                  required
                />
              </div>
            </div>
            <div className="login-credential-field">
              <label className="login-credential-label" htmlFor="kds-password">Password</label>
              <div className="login-input-wrap password-input-wrap">
                <LockKeyhole size={43} strokeWidth={2.3} aria-hidden="true" />
                <input
                  id="kds-password"
                  name="kitchen-password-input"
                  type={showPassword ? "text" : "password"}
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="Password"
                  aria-label="Password"
                  required
                />
                <button
                  className="password-toggle"
                  type="button"
                  onClick={() => setShowPassword((visible) => !visible)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                >
                  {showPassword ? <EyeOff size={22} /> : <Eye size={22} />}
                </button>
              </div>
            </div>
            {error && <div className="login-error" role="alert">{error}</div>}
            <button className="primary-button login-submit" type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Signing in…" : "Login"}
              {!isSubmitting && <ArrowRight size={37} strokeWidth={1.8} aria-hidden="true" />}
            </button>
          </form>

          <div className="login-bottom-ornament" aria-hidden="true">
            <span /><Utensils strokeWidth={1.8} /><span />
          </div>
        </div>
        <ChefHat className="login-corner-chef" strokeWidth={1.1} aria-hidden="true" />
      </section>
    </main>
  );
}
