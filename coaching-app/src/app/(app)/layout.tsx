import Link from "next/link";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getProfile } from "@/lib/profile";
import { logoutAction } from "../actions";
import { Logo } from "@/components/Logo";
import { APP_NAME } from "@/content/words";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const p = await getProfile(getDb());
  if (!p.agreedAt) redirect(`/onboarding?step=${p.onboardingStep}`);
  return (
    <>
      <header className="topbar">
        <Link href="/" className="brand">
          <Logo /> {APP_NAME}
        </Link>
        <span className="who">
          {user.name} · {user.role === "coach" ? "Coach" : "Client"}
        </span>
        <nav className="topnav">
          <Link href="/">Dashboard</Link>
          <Link href="/profile">{user.role === "coach" ? "Client profile" : "My profile"}</Link>
          <Link href="/settings">Settings</Link>
          <form action={logoutAction}>
            <button type="submit">Log out</button>
          </form>
        </nav>
      </header>
      {children}
    </>
  );
}
