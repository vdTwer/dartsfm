import { Document, Logo } from "./layout.tsx";

/** The password screen. */
export function LoginPage(props: { error?: string }) {
  return (
    <Document title="Entsperren">
      <div class="login">
        <section class="login-art">
          <span class="brand">
            <Logo color="#f2efe8" />
            Familien-Darts
          </span>
          <svg class="art" viewBox="0 0 400 400" aria-hidden="true">
            <circle cx="200" cy="200" r="196" fill="#24231f" />
            <circle cx="200" cy="200" r="160" fill="none" stroke="#3a3832" stroke-width="18" />
            <circle cx="200" cy="200" r="98" fill="none" stroke="#3a3832" stroke-width="18" />
            <circle cx="200" cy="200" r="26" fill="#1e7a4c" />
            <circle cx="200" cy="200" r="11" fill="#e0493e" />
          </svg>
        </section>
        <section class="login-form">
          <form method="post" action="/login">
            <h1 class="sr-only">Entsperren</h1>
            {props.error && <p class="notice bad" role="alert">{props.error}</p>}
            <div class="field">
              <label for="password">Passwort</label>
              <input
                id="password"
                name="password"
                type="password"
                autocomplete="current-password"
                required
                autofocus
              />
            </div>
            <button class="button primary" type="submit">Entsperren</button>
          </form>
        </section>
      </div>
    </Document>
  );
}
