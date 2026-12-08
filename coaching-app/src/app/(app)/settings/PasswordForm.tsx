"use client";
import { useActionState } from "react";
import { changePasswordAction, type Result } from "@/app/actions";

export function PasswordForm() {
  const [state, action, pending] = useActionState<Result, FormData>(changePasswordAction, {});
  return (
    <form action={action}>
      <label htmlFor="current">Current password</label>
      <input id="current" name="current" type="password" autoComplete="current-password" required />
      <label htmlFor="next">New password (10 or more characters)</label>
      <input id="next" name="next" type="password" autoComplete="new-password" minLength={10} required />
      <label htmlFor="again">New password again</label>
      <input id="again" name="again" type="password" autoComplete="new-password" minLength={10} required />
      {state.error && <div className="error" role="alert">{state.error}</div>}
      {state.ok && <div className="ok" role="status">{state.ok}</div>}
      <button className="btn" style={{ marginTop: "1rem" }} disabled={pending}>
        Change password
      </button>
    </form>
  );
}
