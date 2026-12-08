"use client";
import { useActionState } from "react";
import { loginStepAction, type LoginState } from "../actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginStepAction, { step: "who" });

  if (state.step === "code") {
    return (
      <form action={action}>
        <p style={{ marginTop: 0 }}>
          If that matches a login, we just texted a 6-digit code to its mobile. It works for 10 minutes, on this device.
        </p>
        <p className="muted">Asked more than once? Use the newest text you asked for here.</p>
        {state.note && <p className="muted">{state.note}</p>}
        <label htmlFor="code">Code</label>
        <input
          id="code"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          required
          autoFocus
        />
        {state.error && <div className="error" role="alert">{state.error}</div>}
        <button className="btn block" style={{ marginTop: "1rem" }} name="go" value="check" disabled={pending}>
          {pending ? "Checking..." : "Log in"}
        </button>
        <button className="linkbtn" style={{ marginTop: "0.75rem" }} name="go" value="back" formNoValidate disabled={pending}>
          Start again
        </button>
      </form>
    );
  }

  return (
    <form action={action}>
      <label htmlFor="who">Email or mobile number</label>
      <input id="who" name="who" type="text" inputMode="email" autoComplete="username" required autoFocus />
      <small className="muted">We'll text a login code to the mobile number on file.</small>
      {state.error && <div className="error" role="alert">{state.error}</div>}
      <button className="btn block" style={{ marginTop: "1rem" }} name="go" value="send" disabled={pending}>
        {pending ? "Sending..." : "Text me a code"}
      </button>
    </form>
  );
}
