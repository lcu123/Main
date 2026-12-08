"use client";
import { useActionState } from "react";
import { loginAction, type Result } from "../actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<Result, FormData>(loginAction, {});
  return (
    <form action={action}>
      <label htmlFor="email">Email</label>
      <input id="email" name="email" type="email" autoComplete="username" required />
      <label htmlFor="password">Password</label>
      <input id="password" name="password" type="password" autoComplete="current-password" required />
      {state.error && <div className="error" role="alert">{state.error}</div>}
      <button className="btn block" style={{ marginTop: "1rem" }} disabled={pending}>
        {pending ? "Logging in..." : "Log in"}
      </button>
    </form>
  );
}
