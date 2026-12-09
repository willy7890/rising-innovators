"use client";
// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Mail,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  ShieldCheck,
  Clock,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { ThemeToggle } from "@/components/ThemeToggle";
import "./Login.css";

const FALLBACK_IMG =
  "https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=1800&q=80";

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

function passwordScore(pw) {
  if (!pw) return 0;
  let score = 0;
  if (pw.length >= 8) score += 1;
  if (pw.length >= 12) score += 1;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;
  return Math.min(score, 4);
}

const STRENGTH_LABELS = ["Too weak", "Weak", "Fair", "Good", "Strong"];
const STRENGTH_HINTS = [
  "Use at least 8 characters.",
  "Add a few more characters to strengthen your password.",
  "Mix uppercase letters, numbers, or a symbol.",
  "Good — one more variety would make it strong.",
  "Excellent password strength.",
];

function focusField(id) {
  try {
    document.getElementById(id)?.focus({ preventScroll: false });
  } catch {}
}

/* ------------------------------------------------------------------ */
/*  Brand pieces                                                       */
/* ------------------------------------------------------------------ */

function BrandMark({ className = "auth-brand-mark" }) {
  const [logoFailed, setLogoFailed] = useState(false);
  if (logoFailed) {
    return (
      <span className={className} aria-hidden="true">
        <span className="auth-brand-mark-ri">RI</span>
        <span className="auth-brand-mark-dot" />
      </span>
    );
  }
  return (
    <span className={className} aria-hidden="true">
      <img
        src="/images/rising-innovators-logo.png"
        alt=""
        draggable={false}
        className="auth-brand-logo-img"
        onError={() => setLogoFailed(true)}
      />
    </span>
  );
}

function BrandLockup() {
  return (
    <div className="auth-lockup">
      <BrandMark className="auth-brand-mark auth-brand-mark--lg" />
      <span className="auth-lockup-text">
        <span className="auth-lockup-name">Rising Innovators</span>
        <span className="auth-lockup-sub">Hub</span>
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Fields                                                             */
/* ------------------------------------------------------------------ */

function Field({ id, label, icon: Icon, error, children, hint }) {
  const errorId = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div className="auth-field">
      <label className="auth-label" htmlFor={id}>
        {label}
      </label>
      <div className={`auth-input-wrap${error ? " has-error" : ""}`}>
        <span className="auth-input-icon" aria-hidden="true">
          <Icon size={17} strokeWidth={2} />
        </span>
        {children}
      </div>
      {/* Reserved message slot: keeps the layout rock-stable so showing or
          clearing a message never shifts the submit button under the cursor. */}
      <div className="auth-field-msg">
        {error ? (
          <p className="auth-field-error" id={errorId} aria-live="polite">
            <AlertCircle size={13} aria-hidden="true" /> {error}
          </p>
        ) : hint ? (
          <p className="auth-field-hint" id={errorId}>
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function PasswordField({ id, label, autoComplete, placeholder, value, onChange, onBlur, error }) {
  const [show, setShow] = useState(false);
  return (
    <Field id={id} label={label} icon={Lock} error={error}>
      <input
        id={id}
        className="auth-input auth-input--password"
        type={show ? "text" : "password"}
        autoComplete={autoComplete}
        placeholder={placeholder}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <button
        type="button"
        className="auth-eye-btn"
        onClick={() => setShow((s) => !s)}
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
        title={show ? "Hide password" : "Show password"}
      >
        <span key={show ? "show" : "hide"} className="auth-eye-icon">
          {show ? <EyeOff size={18} /> : <Eye size={18} />}
        </span>
      </button>
    </Field>
  );
}

function StrengthMeter({ password }) {
  if (!password) return null;
  const score = passwordScore(password);
  return (
    <div className="auth-strength" aria-live="polite">
      <div className="auth-strength-row">
        <span className="auth-strength-label">Password strength</span>
        <span className={`auth-strength-text auth-strength-text--${score}`}>
          {STRENGTH_LABELS[score]}
        </span>
      </div>
      <div className="auth-strength-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((i) => (
          <span key={i} className={`auth-strength-bar${i <= score ? ` is-on level-${score}` : ""}`} />
        ))}
      </div>
      <p className="auth-strength-hint">{STRENGTH_HINTS[score]}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Login form                                                         */
/* ------------------------------------------------------------------ */

function LoginForm({ active, onSwitchRegister, prefilledEmail }) {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (prefilledEmail) setEmail(prefilledEmail);
  }, [prefilledEmail]);

  const showError = (field) => (touched[field] ? errors[field] : undefined);

  // Clear a field's error as soon as the user edits it (no layout shift —
  // the message slot below each field always reserves its height).
  const clearErrors = (fields) =>
    setErrors((prev) => {
      if (!fields.some((f) => prev[f])) return prev;
      const next = { ...prev };
      fields.forEach((f) => delete next[f]);
      return next;
    });

  const onEmailChange = (e) => {
    setEmail(e.target.value);
    clearErrors(["email"]);
  };
  const onPasswordChange = (e) => {
    setPassword(e.target.value);
    clearErrors(["password"]);
  };

  const validate = () => {
    const next = {};
    if (!email.trim()) next.email = "Please enter your email address.";
    else if (!isEmail(email)) next.email = "Please enter a valid email address.";
    if (!password) next.password = "Please enter your password.";
    setErrors(next);
    return next;
  };

  const blur =
    (field) =>
    () => {
      setTouched((t) => ({ ...t, [field]: true }));
      validate();
    };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setTouched({ email: true, password: true });
    const next = validate();
    if (Object.keys(next).length) {
      focusField(next.email ? "auth-login-email" : "auth-login-password");
      return;
    }
    setLoading(true);
    try {
      await login(email.trim(), password, remember);
      router.push("/dashboard");
    } catch (err) {
      setError(err.message || "Login failed. Please check your email and password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`auth-form${active ? " is-active" : " is-inactive"}`}
      aria-hidden={!active}
      hidden={!active}
    >
      <div className="auth-form-head auth-rise auth-d1">
        <h1 className="auth-form-title">Welcome back</h1>
        <p className="auth-form-sub">Log in to continue building, learning, and collaborating.</p>
      </div>

      {error && /pending admin approval/i.test(error) ? (
        <div className="auth-alert auth-alert--error auth-rise auth-d2" role="alert">
          <Clock size={17} aria-hidden="true" />
          <div>
            <strong>Your account is waiting for admin approval</strong>
            <ul className="auth-alert-list">
              <li>Your registration was received successfully — nothing is wrong with your password.</li>
              <li>An administrator reviews new accounts before first sign-in. Once approved, you can log in with this same email and password.</li>
              <li>Make sure this is the exact email you signed up with. If you registered recently, please wait for the review, or contact the Rising Innovators Hub team/admins if it takes long.</li>
              <li>Already approved? Try clearing the password field and logging in again.</li>
            </ul>
          </div>
        </div>
      ) : (
        error && (
          <div className="auth-alert auth-alert--error auth-rise auth-d2" role="alert">
            <AlertCircle size={17} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )
      )}

      <form onSubmit={submit} noValidate>
        <div className="auth-rise auth-d2">
          <Field id="auth-login-email" label="Email address" icon={Mail} error={showError("email")}>
            <input
              id="auth-login-email"
              className="auth-input"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={onEmailChange}
              onBlur={blur("email")}
              aria-invalid={!!showError("email")}
              aria-describedby={showError("email") ? "auth-login-email-error" : undefined}
            />
          </Field>
        </div>

        <div className="auth-rise auth-d3">
          <PasswordField
            id="auth-login-password"
            label="Password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={password}
            onChange={onPasswordChange}
            onBlur={blur("password")}
            error={showError("password")}
          />
        </div>

        <div className="auth-form-row auth-rise auth-d4">
          <label className="auth-remember" htmlFor="auth-remember">
            <input
              id="auth-remember"
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
            />
            <span>Remember me</span>
          </label>
          <a className="auth-forgot" href="/forgot-password">
            Forgot password?
          </a>
        </div>

        <button
          type="submit"
          className="auth-submit auth-rise auth-d5"
          disabled={loading}
          aria-busy={loading}
        >
          {loading ? (
            <>
              <Loader2 size={18} className="auth-spinner" aria-hidden="true" />
              Signing in…
            </>
          ) : (
            <>
              Log in
              <ArrowRight size={18} className="auth-submit-arrow" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <p className="auth-switch-line auth-rise auth-d6">
        Don&apos;t have an account?{" "}
        <button type="button" className="auth-switch-btn" onClick={() => onSwitchRegister(true)}>
          Sign up
        </button>
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Register form                                                      */
/* ------------------------------------------------------------------ */

function RegisterForm({ active, onSwitchLogin, onRegistered }) {
  const { register } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  const showError = (field) => (touched[field] ? errors[field] : undefined);

  // Clear a field's error as soon as the user edits it (no layout shift —
  // the message slot below each field always reserves its height).
  const clearErrors = (fields) =>
    setErrors((prev) => {
      if (!fields.some((f) => prev[f])) return prev;
      const next = { ...prev };
      fields.forEach((f) => delete next[f]);
      return next;
    });

  const onNameChange = (e) => {
    setFullName(e.target.value);
    clearErrors(["fullName"]);
  };
  const onEmailChange = (e) => {
    setEmail(e.target.value);
    clearErrors(["email"]);
  };
  const onPasswordChange = (e) => {
    setPassword(e.target.value);
    // Editing the password also invalidates any "passwords do not match" note.
    clearErrors(["password", "confirm"]);
  };
  const onConfirmChange = (e) => {
    setConfirm(e.target.value);
    clearErrors(["confirm"]);
  };

  const validate = () => {
    const next = {};
    if (!fullName.trim()) next.fullName = "Please enter your full name.";
    else if (fullName.trim().length < 2) next.fullName = "Please use at least 2 characters.";
    if (!email.trim()) next.email = "Please enter your email address.";
    else if (!isEmail(email)) next.email = "Please enter a valid email address.";
    if (!password) next.password = "Please create a password.";
    else if (password.length < 8) next.password = "Password must be at least 8 characters.";
    if (!confirm) next.confirm = "Please confirm your password.";
    else if (confirm !== password) next.confirm = "Passwords do not match.";
    setErrors(next);
    return next;
  };

  const blur =
    (field) =>
    () => {
      setTouched((t) => ({ ...t, [field]: true }));
      validate();
    };

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    setTouched({ fullName: true, email: true, password: true, confirm: true });
    const next = validate();
    if (Object.keys(next).length) {
      const first = ["fullName", "email", "password", "confirm"].find((f) => next[f]);
      const ids = {
        fullName: "auth-register-name",
        email: "auth-register-email",
        password: "auth-register-password",
        confirm: "auth-register-confirm",
      };
      focusField(ids[first]);
      return;
    }
    setLoading(true);
    try {
      await register(fullName.trim(), email.trim(), password);
      setSuccess(
        "Account created successfully! If approval is required, an admin will review it — then you can sign in."
      );
      onRegistered(email.trim());
    } catch (err) {
      setError(err.message || "Registration failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className={`auth-form${active ? " is-active" : " is-inactive"}`}
      aria-hidden={!active}
      hidden={!active}
    >
      <div className="auth-form-head auth-rise auth-d1">
        <h1 className="auth-form-title">Create your account</h1>
        <p className="auth-form-sub">Join the Rising Innovators community and start building.</p>
      </div>

      {error && (
        <div className="auth-alert auth-alert--error auth-rise auth-d2" role="alert">
          <AlertCircle size={17} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="auth-alert auth-alert--success auth-rise auth-d2" role="status">
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      <form onSubmit={submit} noValidate>
        <div className="auth-rise auth-d2">
          <Field id="auth-register-name" label="Full name" icon={User} error={showError("fullName")}>
            <input
              id="auth-register-name"
              className="auth-input"
              type="text"
              autoComplete="name"
              placeholder="Your full name"
              value={fullName}
              onChange={onNameChange}
              onBlur={blur("fullName")}
              aria-invalid={!!showError("fullName")}
              aria-describedby={showError("fullName") ? "auth-register-name-error" : undefined}
            />
          </Field>
        </div>

        <div className="auth-rise auth-d3">
          <Field id="auth-register-email" label="Email address" icon={Mail} error={showError("email")}>
            <input
              id="auth-register-email"
              className="auth-input"
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={onEmailChange}
              onBlur={blur("email")}
              aria-invalid={!!showError("email")}
              aria-describedby={showError("email") ? "auth-register-email-error" : undefined}
            />
          </Field>
        </div>

        <div className="auth-rise auth-d4">
          <PasswordField
            id="auth-register-password"
            label="Password"
            autoComplete="new-password"
            placeholder="At least 8 characters"
            value={password}
            onChange={onPasswordChange}
            onBlur={blur("password")}
            error={showError("password")}
          />
          <StrengthMeter password={password} />
        </div>

        <div className="auth-rise auth-d5">
          <PasswordField
            id="auth-register-confirm"
            label="Confirm password"
            autoComplete="new-password"
            placeholder="Re-enter your password"
            value={confirm}
            onChange={onConfirmChange}
            onBlur={blur("confirm")}
            error={showError("confirm")}
          />
        </div>

        <button
          type="submit"
          className="auth-submit auth-rise auth-d6"
          disabled={loading}
          aria-busy={loading}
        >
          {loading ? (
            <>
              <Loader2 size={18} className="auth-spinner" aria-hidden="true" />
              Creating account…
            </>
          ) : (
            <>
              Create account
              <ArrowRight size={18} className="auth-submit-arrow" aria-hidden="true" />
            </>
          )}
        </button>
      </form>

      <p className="auth-approval-note auth-rise auth-d7">
        <ShieldCheck size={14} aria-hidden="true" />
        New accounts may require admin approval before the first sign-in.
      </p>

      <p className="auth-switch-line auth-rise auth-d7">
        Already have an account?{" "}
        <button type="button" className="auth-switch-btn" onClick={() => onSwitchLogin(false)}>
          Log in
        </button>
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Page                                                               */
/* ------------------------------------------------------------------ */

export default function Login({ initialMode = "login" }) {
  const [isRegister, setIsRegister] = useState(initialMode === "register");
  const [prefilledEmail, setPrefilledEmail] = useState("");
  const switchTimer = useRef(null);

  useEffect(() => () => {
    if (switchTimer.current) window.clearTimeout(switchTimer.current);
  }, []);

  const toggle = (registerMode) => {
    setIsRegister(registerMode);
    try {
      window.history.replaceState(null, "", registerMode ? "/register" : "/login");
    } catch {}
  };

  const handleRegistered = (email) => {
    setPrefilledEmail(email);
    switchTimer.current = window.setTimeout(() => toggle(false), 1700);
  };

  return (
    <main className="auth-page">
      <div className="auth-theme-float">
        <ThemeToggle />
      </div>

      {/* ---------- LEFT: clean themed panel with the auth card ---------- */}
      <section className="auth-form-panel" aria-label="Sign in or create an account">
        <span className="auth-panel-decor auth-panel-decor--grid" aria-hidden="true" />
        <span className="auth-panel-decor auth-panel-decor--glow-a" aria-hidden="true" />
        <span className="auth-panel-decor auth-panel-decor--glow-b" aria-hidden="true" />
        <span className="auth-panel-decor auth-panel-decor--ring" aria-hidden="true" />
        <span className="auth-panel-decor auth-panel-decor--dot" aria-hidden="true" />

        <div className="auth-form-column">
          <div className="auth-left-head auth-fade-up auth-d1">
            <BrandLockup />
            <span className="auth-brand-pill">
              <Sparkles size={13} aria-hidden="true" /> Innovation · Technology · Community
            </span>
          </div>

          <div className="auth-glass-card auth-fade-up auth-d2">
            <div className="auth-segmented" role="group" aria-label="Authentication mode">
              <span className={`auth-segmented-thumb${isRegister ? " is-register" : ""}`} aria-hidden="true" />
              <button
                type="button"
                className={`auth-segmented-btn${!isRegister ? " is-active" : ""}`}
                aria-pressed={!isRegister}
                onClick={() => toggle(false)}
              >
                Log in
              </button>
              <button
                type="button"
                className={`auth-segmented-btn${isRegister ? " is-active" : ""}`}
                aria-pressed={isRegister}
                onClick={() => toggle(true)}
              >
                Sign up
              </button>
            </div>

            <LoginForm
              active={!isRegister}
              onSwitchRegister={toggle}
              prefilledEmail={prefilledEmail}
            />
            <RegisterForm
              active={isRegister}
              onSwitchLogin={toggle}
              onRegistered={handleRegistered}
            />
          </div>

          <p className="auth-left-tagline auth-fade-up auth-d3">Learn. Build. Grow — together.</p>
        </div>
      </section>

      {/* ---------- RIGHT: the photograph as its own full-height section ---------- */}
      <aside className="auth-photo-panel">
        <span className="auth-photo-decor auth-photo-decor--glow-a" aria-hidden="true" />
        <span className="auth-photo-decor auth-photo-decor--glow-b" aria-hidden="true" />
        <span className="auth-photo-decor auth-photo-decor--ring" aria-hidden="true" />
        <span className="auth-photo-decor auth-photo-decor--dot" aria-hidden="true" />

        <img
          className="auth-photo-img"
          src="/images/login-background.jpg"
          alt="A laptop displaying code in a bright developer workspace"
          onError={(e) => {
            if (!e.currentTarget.src.includes("unsplash")) e.currentTarget.src = FALLBACK_IMG;
          }}
        />

        <div className="auth-photo-badge auth-fade-up auth-d3">
          <BrandMark className="auth-brand-mark auth-brand-mark--sm" />
          <span>Rising Innovators Hub</span>
        </div>
      </aside>
    </main>
  );
}
